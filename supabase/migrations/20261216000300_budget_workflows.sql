begin;

alter table public.savings_pockets add unique (user_id, id);
create table public.savings_allocations (
  user_id uuid not null,
  pocket_id uuid not null,
  account_id uuid not null,
  saved_kopecks bigint not null check (saved_kopecks between 0 and 99999999999),
  primary key (user_id, pocket_id, account_id),
  foreign key (user_id, pocket_id) references public.savings_pockets (user_id, id),
  foreign key (user_id, account_id) references public.accounts (user_id, id)
);
insert into public.savings_allocations
  select user_id, id, account_id, saved_kopecks from public.savings_pockets where saved_kopecks > 0;
alter table public.savings_allocations enable row level security;
revoke all on public.savings_allocations from public, anon, authenticated;
grant select on public.savings_allocations to authenticated;
create policy read_own_allocations on public.savings_allocations for select to authenticated
  using (user_id = (select auth.uid()) and not (select private.is_app_admin()));

create or replace view public.budget_accounts with (security_invoker = true) as
select a.id, a.user_id, a.name,
  a.opening_balance_kopecks + coalesce(o.delta, 0)::bigint as balance_kopecks,
  coalesce(s.saved, 0)::bigint as saved_kopecks,
  coalesce(p.reserved, 0)::bigint as reserved_kopecks
from public.accounts a
left join (
  select user_id, account_id, sum(case kind when 'income' then amount_kopecks else -amount_kopecks end) as delta
  from public.operations group by user_id, account_id
) o on (o.user_id, o.account_id) = (a.user_id, a.id)
left join (
  select user_id, account_id, sum(saved_kopecks) as saved
  from public.savings_allocations group by user_id, account_id
) s on (s.user_id, s.account_id) = (a.user_id, a.id)
left join (
  select user_id, account_id, sum(amount_kopecks) as reserved
  from public.budget_plans where status = 'pending' and reserve_now group by user_id, account_id
) p on (p.user_id, p.account_id) = (a.user_id, a.id);

alter table public.budget_plans
  alter column account_id drop not null,
  add column account_selected_at_execution boolean not null default false,
  add column category_selected_at_execution boolean not null default false,
  drop constraint budget_plans_user_id_account_id_pocket_id_fkey,
  drop constraint budget_plans_check2,
  add foreign key (user_id, pocket_id) references public.savings_pockets (user_id, id),
  add check (category_id is null or kind = 'expense'),
  add check (not reserve_now or account_id is not null),
  add check (status <> 'completed' or account_id is not null);

create function private.apply_allocation(owner_id uuid, pocket uuid, account uuid, delta bigint)
returns void language plpgsql set search_path = pg_catalog as $$
begin
  if not exists (select 1 from public.savings_pockets where user_id = owner_id and id = pocket)
      or not exists (select 1 from public.accounts where user_id = owner_id and id = account) then
    raise exception using errcode = 'P0001', message = 'budget_item_missing';
  end if;
  if delta > 0 then
    insert into public.savings_allocations values (owner_id, pocket, account, delta)
    on conflict (user_id, pocket_id, account_id) do update
      set saved_kopecks = savings_allocations.saved_kopecks + excluded.saved_kopecks;
  else
    update public.savings_allocations set saved_kopecks = saved_kopecks + delta
      where (user_id, pocket_id, account_id) = (owner_id, pocket, account) and saved_kopecks >= -delta;
    if not found then raise exception using errcode = 'P0001', message = 'insufficient_pocket_balance'; end if;
  end if;
  update public.savings_pockets set saved_kopecks = saved_kopecks + delta where user_id = owner_id and id = pocket;
end;
$$;

create function public.adjust_pocket_account(pocket_id uuid, account_id uuid, delta_kopecks bigint, request_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare owner_id uuid := private.require_budget_owner();
declare attempt record;
begin
  if delta_kopecks is null or delta_kopecks = 0 or delta_kopecks not between -99999999999 and 99999999999 then
    raise exception using errcode = '23514', message = 'invalid_pocket_amount';
  end if;
  select * into attempt from private.begin_budget_write(owner_id, 'allocation', request_id,
    jsonb_build_array(pocket_id, account_id, delta_kopecks), pocket_id);
  if attempt.replayed then return; end if;
  perform private.apply_allocation(owner_id, pocket_id, account_id, delta_kopecks);
  perform private.assert_budget_available(owner_id);
end;
$$;

create or replace function public.adjust_savings_pocket(pocket_id uuid, delta_kopecks bigint, request_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare owner_id uuid := private.require_budget_owner();
declare account uuid;
begin
  perform private.lock_budget(owner_id);
  if exists (select 1 from private.savings_adjustments a where a.user_id = owner_id and a.request_id = $3) then
    if exists (select 1 from private.savings_adjustments a where a.user_id = owner_id
      and (a.request_id, a.pocket_id, a.delta_kopecks) = ($3, $1, $2)) then return; end if;
    raise exception using errcode = 'P0001', message = 'budget_request_conflict';
  end if;
  select p.account_id into account from public.savings_pockets p where p.id = $1 and p.user_id = owner_id;
  perform public.adjust_pocket_account($1, account, $2, $3);
end;
$$;

create function public.save_flexible_plan(
  request_id uuid, target_id uuid, plan_kind text, plan_title text, plan_amount bigint, plan_date date, plan_pocket uuid
) returns uuid language plpgsql security definer set search_path = pg_catalog as $$
declare owner_id uuid := private.require_budget_owner();
declare attempt record;
begin
  select * into attempt from private.begin_budget_write(owner_id, 'flexible_plan', request_id,
    jsonb_build_array(target_id, plan_kind, btrim(plan_title), plan_amount, plan_date, plan_pocket), target_id);
  if attempt.replayed then return attempt.record_id; end if;
  if plan_date < (statement_timestamp() at time zone 'Europe/Moscow')::date then
    raise exception using errcode = '23514', message = 'invalid_plan_date';
  end if;
  if target_id is null then
    insert into public.budget_plans (id, user_id, kind, title, amount_kopecks, due_on, pocket_id)
    values (attempt.record_id, owner_id, plan_kind, btrim(plan_title), plan_amount, plan_date, plan_pocket);
  else
    update public.budget_plans
      set kind = plan_kind, title = btrim(plan_title), amount_kopecks = plan_amount, due_on = plan_date,
        pocket_id = plan_pocket, account_id = case when reserve_now then account_id end,
        category_id = case when kind = plan_kind then category_id end
      where id = target_id and user_id = owner_id and status = 'pending'
        and (not reserve_now or plan_kind = 'expense');
    if not found then raise exception using errcode = 'P0001', message = 'budget_item_missing'; end if;
  end if;
  perform private.assert_budget_available(owner_id);
  return attempt.record_id;
end;
$$;

create function public.execute_budget_plan(plan_id uuid, plan_action text, chosen_account uuid, chosen_category uuid)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare owner_id uuid := private.require_budget_owner();
declare item public.budget_plans%rowtype;
declare today date := (statement_timestamp() at time zone 'Europe/Moscow')::date;
declare account uuid;
declare category uuid;
begin
  perform private.lock_budget(owner_id);
  select * into item from public.budget_plans where id = plan_id and user_id = owner_id;
  if not found then raise exception using errcode = 'P0001', message = 'budget_item_missing'; end if;
  case plan_action
    when 'complete' then
      if item.status = 'completed' then return; end if;
      if item.status <> 'pending' then raise exception using errcode = 'P0001', message = 'budget_plan_status'; end if;
      account := case when item.reserve_now then item.account_id else coalesce(chosen_account, item.account_id) end;
      category := case when item.kind = 'expense' then coalesce(chosen_category, item.category_id) end;
      if not exists (select 1 from public.accounts where id = account and user_id = owner_id) then
        raise exception using errcode = '23514', message = 'invalid_plan_account';
      end if;
      if item.kind = 'expense' and not exists (select 1 from public.categories where id = category and is_active) then
        raise exception using errcode = '23514', message = 'invalid_plan_category';
      end if;
      update public.budget_plans set status = 'completed', completed_on = today, account_id = account,
        category_id = category, account_selected_at_execution = item.account_id is null,
        category_selected_at_execution = item.category_id is null and item.kind = 'expense' where id = item.id;
      if item.kind = 'savings' then
        perform private.apply_allocation(owner_id, item.pocket_id, account, item.amount_kopecks);
      else
        insert into public.operations (user_id, account_id, category_id, kind, title, amount_kopecks, occurred_on, plan_id)
          values (owner_id, account, category, item.kind, item.title, item.amount_kopecks, today, item.id);
      end if;
    when 'cancel' then
      if item.status = 'cancelled' then return; end if;
      if item.status <> 'pending' then raise exception using errcode = 'P0001', message = 'budget_plan_status'; end if;
      update public.budget_plans set status = 'cancelled' where id = item.id;
    when 'undo' then
      if item.status = 'pending' then return; end if;
      if item.status <> 'completed' then raise exception using errcode = 'P0001', message = 'budget_plan_status'; end if;
      if item.kind = 'savings' then
        perform private.apply_allocation(owner_id, item.pocket_id, item.account_id, -item.amount_kopecks);
      else
        delete from public.operations where public.operations.plan_id = item.id and user_id = owner_id;
      end if;
      update public.budget_plans set status = 'pending', completed_on = null,
        account_id = case when item.account_selected_at_execution then null else item.account_id end,
        category_id = case when item.category_selected_at_execution then null else item.category_id end,
        account_selected_at_execution = false, category_selected_at_execution = false where id = item.id;
    else
      raise exception using errcode = '23514', message = 'invalid_plan_action';
  end case;
  perform private.assert_budget_available(owner_id);
end;
$$;

create or replace function public.change_budget_plan(plan_id uuid, plan_action text)
returns void language sql security definer set search_path = pg_catalog as $$
  select public.execute_budget_plan(plan_id, plan_action, null, null);
$$;

create or replace function public.budget_snapshot()
returns jsonb language sql stable security invoker set search_path = pg_catalog as $$
  select jsonb_build_object(
    'today', (statement_timestamp() at time zone 'Europe/Moscow')::date,
    'accounts', (select coalesce(jsonb_agg(to_jsonb(a) - 'user_id' order by name, id), '[]') from public.budget_accounts a),
    'pockets', (select coalesce(jsonb_agg(to_jsonb(p) - 'user_id' order by title, id), '[]') from public.savings_pockets p),
    'plans', (select coalesce(jsonb_agg(to_jsonb(p) - 'user_id' order by due_on, id), '[]') from public.budget_plans p),
    'allocations', (select coalesce(jsonb_agg(to_jsonb(a) - 'user_id' order by pocket_id, account_id), '[]')
      from public.savings_allocations a where saved_kopecks > 0)
  );
$$;

revoke execute on function private.apply_allocation(uuid, uuid, uuid, bigint),
  public.adjust_pocket_account(uuid, uuid, bigint, uuid), public.save_flexible_plan(uuid, uuid, text, text, bigint, date, uuid),
  public.execute_budget_plan(uuid, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.adjust_pocket_account(uuid, uuid, bigint, uuid),
  public.save_flexible_plan(uuid, uuid, text, text, bigint, date, uuid),
  public.execute_budget_plan(uuid, text, uuid, uuid) to authenticated;

commit;
