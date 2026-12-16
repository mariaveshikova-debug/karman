begin;

create table public.savings_pockets (
  id uuid primary key,
  user_id uuid not null references auth.users (id),
  account_id uuid not null,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  goal_kopecks bigint not null check (goal_kopecks between 1 and 99999999999),
  saved_kopecks bigint not null default 0 check (saved_kopecks between 0 and 99999999999),
  unique (user_id, account_id, id),
  foreign key (user_id, account_id) references public.accounts (user_id, id)
);

create table public.budget_plans (
  id uuid primary key,
  user_id uuid not null references auth.users (id),
  account_id uuid not null,
  pocket_id uuid,
  category_id uuid references public.categories (id),
  kind text not null check (kind in ('income', 'expense', 'savings')),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  amount_kopecks bigint not null check (amount_kopecks between 1 and 99999999999),
  due_on date not null check (due_on >= date '0001-01-01'),
  reserve_now boolean not null default false check (not reserve_now or kind = 'expense'),
  status text not null default 'pending' check (status in ('pending', 'completed', 'cancelled')),
  completed_on date,
  check ((kind = 'savings') = (pocket_id is not null)),
  check ((kind = 'expense') = (category_id is not null)),
  check ((status = 'completed') = (completed_on is not null)),
  unique (user_id, id),
  foreign key (user_id, account_id) references public.accounts (user_id, id),
  foreign key (user_id, account_id, pocket_id) references public.savings_pockets (user_id, account_id, id)
);

create index savings_pockets_account_idx on public.savings_pockets (user_id, account_id);
create index budget_plans_owner_date_idx on public.budget_plans (user_id, due_on, id);
create index budget_plans_reserve_idx on public.budget_plans (user_id, account_id)
  where status = 'pending' and reserve_now;

create table private.savings_adjustments (
  user_id uuid not null references auth.users (id),
  request_id uuid not null,
  pocket_id uuid not null references public.savings_pockets (id),
  delta_kopecks bigint not null,
  primary key (user_id, request_id)
);
revoke all on private.savings_adjustments from public, anon, authenticated;

create table private.budget_write_requests (
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null,
  request_id uuid not null,
  payload jsonb not null,
  result_id uuid not null,
  primary key (user_id, action, request_id)
);
revoke all on private.budget_write_requests from public, anon, authenticated;

alter table public.operations
  drop constraint operations_kind_check,
  alter column category_id drop not null,
  add constraint operations_kind_check check (kind in ('expense', 'income')),
  add constraint operations_expense_category check ((kind = 'expense') = (category_id is not null)),
  add column plan_id uuid unique,
  add foreign key (user_id, plan_id) references public.budget_plans (user_id, id),
  add constraint operations_income_plan check (kind = 'expense' or plan_id is not null);

alter table public.savings_pockets enable row level security;
alter table public.budget_plans enable row level security;
revoke all on public.savings_pockets, public.budget_plans from public, anon, authenticated;
grant select on public.savings_pockets, public.budget_plans to authenticated;

create policy read_own_pockets on public.savings_pockets for select to authenticated
  using (user_id = (select auth.uid()) and not (select private.is_app_admin()));
create policy read_own_budget_plans on public.budget_plans for select to authenticated
  using (user_id = (select auth.uid()) and not (select private.is_app_admin()));
-- Linked facts can be reversed only together with their plan.
create policy protect_linked_operation_update on public.operations as restrictive for update to authenticated
  using (plan_id is null) with check (plan_id is null);
create policy protect_linked_operation_delete on public.operations as restrictive for delete to authenticated
  using (plan_id is null);

create view public.budget_accounts with (security_invoker = true) as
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
  from public.savings_pockets group by user_id, account_id
) s on (s.user_id, s.account_id) = (a.user_id, a.id)
left join (
  select user_id, account_id, sum(amount_kopecks) as reserved
  from public.budget_plans where status = 'pending' and reserve_now group by user_id, account_id
) p on (p.user_id, p.account_id) = (a.user_id, a.id);

revoke all on public.budget_accounts from public, anon, authenticated;
grant select on public.budget_accounts to authenticated;

create or replace function public.expense_budget()
returns table (has_accounts boolean, total_kopecks bigint)
language sql stable security invoker set search_path = pg_catalog
as $$
  select count(*) > 0, coalesce(sum(balance_kopecks), 0)::bigint
  from public.budget_accounts;
$$;

create function public.budget_snapshot()
returns jsonb
language sql stable security invoker set search_path = pg_catalog
as $$
  select jsonb_build_object(
    'today', (statement_timestamp() at time zone 'Europe/Moscow')::date,
    'accounts', (select coalesce(jsonb_agg(to_jsonb(row_data) - 'user_id' order by name, id), '[]')
      from public.budget_accounts row_data),
    'pockets', (select coalesce(jsonb_agg(to_jsonb(row_data) - 'user_id' order by title, id), '[]')
      from public.savings_pockets row_data),
    'plans', (select coalesce(jsonb_agg(to_jsonb(row_data) - 'user_id' order by due_on, id), '[]')
      from public.budget_plans row_data)
  );
$$;

create function private.lock_budget(owner_id uuid)
returns void
language sql volatile set search_path = pg_catalog
as $$
  insert into private.expense_write_guard (user_id) values (owner_id)
    on conflict (user_id) do update set user_id = excluded.user_id;
$$;

create function private.assert_budget_available(owner_id uuid)
returns void
language plpgsql volatile set search_path = pg_catalog
as $$
begin
  if (select coalesce(sum(balance_kopecks - saved_kopecks - reserved_kopecks), 0)
      from public.budget_accounts where user_id = owner_id) < 0 then
    raise exception using errcode = 'P0001', message = 'insufficient_budget_balance';
  end if;
  if exists (select 1 from public.budget_accounts where user_id = owner_id
      and balance_kopecks < saved_kopecks + reserved_kopecks) then
    raise exception using errcode = 'P0001', message = 'insufficient_account_balance';
  end if;
end;
$$;

create or replace function private.check_expense_balances()
returns trigger
language plpgsql volatile security definer set search_path = pg_catalog
as $$
declare owner_id uuid;
begin
  owner_id := case when tg_op = 'DELETE' then old.user_id else new.user_id end;
  if tg_op = 'UPDATE' and old.user_id is distinct from new.user_id then
    raise exception using errcode = '23514', message = 'financial_owner_is_immutable';
  end if;
  perform private.lock_budget(owner_id);
  perform private.assert_budget_available(owner_id);
  return null;
end;
$$;

create or replace function private.validate_operation()
returns trigger
language plpgsql set search_path = pg_catalog
as $$
begin
  if new.occurred_on > (statement_timestamp() at time zone 'Europe/Moscow')::date then
    raise exception using errcode = '23514', message = 'Operation date cannot be in the future';
  end if;
  if new.kind = 'expense'
      and (tg_op = 'INSERT' or new.category_id is distinct from old.category_id)
      and not exists (select 1 from public.categories where id = new.category_id and is_active) then
    raise exception using errcode = '23514', message = 'Operation category must be active';
  end if;
  if tg_op = 'UPDATE' then new.updated_at := statement_timestamp(); end if;
  return new;
end;
$$;

create function private.require_budget_owner()
returns uuid
language plpgsql stable set search_path = pg_catalog
as $$
declare owner_id uuid := auth.uid();
begin
  if owner_id is null or private.is_app_admin() then
    raise exception using errcode = '42501', message = 'budget_owner_required';
  end if;
  return owner_id;
end;
$$;

-- Reserve a result before mutation, in the same transaction and under the owner's write lock.
create function private.begin_budget_write(
  owner_id uuid, request_action text, request_key uuid, request_payload jsonb, target_id uuid
)
returns table (record_id uuid, replayed boolean)
language plpgsql volatile set search_path = pg_catalog
as $$
declare recorded private.budget_write_requests%rowtype;
begin
  perform private.lock_budget(owner_id);
  select * into recorded from private.budget_write_requests r
    where r.user_id = owner_id and r.action = request_action and r.request_id = request_key;
  if found then
    if recorded.payload is distinct from request_payload then
      raise exception using errcode = 'P0001', message = 'budget_request_conflict';
    end if;
    return query select recorded.result_id, true;
    return;
  end if;

  record_id := coalesce(target_id, gen_random_uuid());
  insert into private.budget_write_requests (user_id, action, request_id, payload, result_id)
    values (owner_id, request_action, request_key, request_payload, record_id);
  replayed := false;
  return next;
end;
$$;

create function public.create_budget_account(request_id uuid, account_name text, opening_kopecks bigint)
returns uuid
language plpgsql security definer set search_path = pg_catalog
as $$
declare
  owner_id uuid := private.require_budget_owner();
  attempt record;
begin
  select * into attempt from private.begin_budget_write(owner_id, 'account', request_id,
    jsonb_build_array(btrim(account_name), opening_kopecks), null);
  if not attempt.replayed then
    insert into public.accounts (id, user_id, name, opening_balance_kopecks)
      values (attempt.record_id, owner_id, btrim(account_name), opening_kopecks);
  end if;
  return attempt.record_id;
end;
$$;

create function public.save_savings_pocket(
  request_id uuid, account_id uuid, pocket_title text, goal_kopecks bigint, target_pocket_id uuid default null
)
returns uuid
language plpgsql security definer set search_path = pg_catalog
as $$
declare
  owner_id uuid := private.require_budget_owner();
  attempt record;
begin
  select * into attempt from private.begin_budget_write(owner_id, 'pocket', request_id,
    jsonb_build_array(account_id, btrim(pocket_title), goal_kopecks, target_pocket_id), target_pocket_id);
  if attempt.replayed then return attempt.record_id; end if;

  if target_pocket_id is null then
    insert into public.savings_pockets (id, user_id, account_id, title, goal_kopecks)
      values (attempt.record_id, owner_id, account_id, btrim(pocket_title), goal_kopecks);
  else
    update public.savings_pockets p
      set title = btrim(pocket_title), goal_kopecks = $4
      where p.user_id = owner_id and p.id = target_pocket_id and p.account_id = $2;
    if not found then raise exception using errcode = 'P0001', message = 'budget_item_missing'; end if;
  end if;
  return attempt.record_id;
end;
$$;

create function public.adjust_savings_pocket(pocket_id uuid, delta_kopecks bigint, request_id uuid)
returns void
language plpgsql security definer set search_path = pg_catalog
as $$
declare owner_id uuid := private.require_budget_owner();
begin
  if delta_kopecks is null or delta_kopecks = 0 or delta_kopecks not between -99999999999 and 99999999999 then
    raise exception using errcode = '23514', message = 'invalid_pocket_amount';
  end if;
  perform private.lock_budget(owner_id);
  if exists (select 1 from private.savings_adjustments a where a.user_id = owner_id and a.request_id = $3) then
    if exists (select 1 from private.savings_adjustments a
        where a.user_id = owner_id and a.request_id = $3 and a.pocket_id = $1 and a.delta_kopecks = $2) then return; end if;
    raise exception using errcode = 'P0001', message = 'budget_item_missing';
  end if;
  update public.savings_pockets set saved_kopecks = saved_kopecks + delta_kopecks
    where id = pocket_id and user_id = owner_id and saved_kopecks + delta_kopecks >= 0;
  if not found then raise exception using errcode = 'P0001', message = 'insufficient_pocket_balance'; end if;
  perform private.assert_budget_available(owner_id);
  insert into private.savings_adjustments values (owner_id, request_id, pocket_id, delta_kopecks);
end;
$$;

create function public.save_budget_plan(
  request_id uuid, plan_kind text, plan_title text, plan_amount bigint, plan_date date, plan_account uuid,
  plan_pocket uuid, plan_category uuid, plan_reserve boolean, target_plan_id uuid default null
)
returns uuid
language plpgsql security definer set search_path = pg_catalog
as $$
declare
  owner_id uuid := private.require_budget_owner();
  attempt record;
begin
  select * into attempt from private.begin_budget_write(owner_id, 'plan', request_id,
    jsonb_build_array(plan_kind, btrim(plan_title), plan_amount, plan_date, plan_account, plan_pocket,
      plan_category, plan_reserve, target_plan_id), target_plan_id);
  if attempt.replayed then return attempt.record_id; end if;

  if plan_date < (statement_timestamp() at time zone 'Europe/Moscow')::date then
    raise exception using errcode = '23514', message = 'invalid_plan_date';
  end if;
  if plan_kind = 'expense' and not exists (
    select 1 from public.categories where id = plan_category and is_active
  ) then
    raise exception using errcode = '23514', message = 'invalid_plan_category';
  end if;
  if target_plan_id is null then
    insert into public.budget_plans (id, user_id, account_id, pocket_id, category_id, kind, title, amount_kopecks, due_on, reserve_now)
      values (attempt.record_id, owner_id, plan_account, plan_pocket, plan_category, plan_kind, btrim(plan_title),
        plan_amount, plan_date, plan_reserve);
  else
    update public.budget_plans p
      set account_id = plan_account, pocket_id = plan_pocket, category_id = plan_category,
        kind = plan_kind, title = btrim(plan_title), amount_kopecks = plan_amount, due_on = plan_date, reserve_now = plan_reserve
      where p.user_id = owner_id and p.id = target_plan_id and p.status = 'pending';
    if not found then raise exception using errcode = 'P0001', message = 'budget_item_missing'; end if;
  end if;
  perform private.assert_budget_available(owner_id);
  return attempt.record_id;
end;
$$;

create function public.change_budget_plan(plan_id uuid, plan_action text)
returns void
language plpgsql security definer set search_path = pg_catalog
as $$
declare
  owner_id uuid := private.require_budget_owner();
  item public.budget_plans%rowtype;
  today date := (statement_timestamp() at time zone 'Europe/Moscow')::date;
begin
  perform private.lock_budget(owner_id);
  select * into item from public.budget_plans where id = plan_id and user_id = owner_id;
  if not found then raise exception using errcode = 'P0001', message = 'budget_item_missing'; end if;

  case plan_action
    when 'complete' then
      if item.status = 'completed' then return; end if;
      if item.status <> 'pending' then raise exception using errcode = 'P0001', message = 'budget_plan_status'; end if;
      update public.budget_plans set status = 'completed', completed_on = today where id = item.id;
      if item.kind = 'savings' then
        update public.savings_pockets set saved_kopecks = saved_kopecks + item.amount_kopecks where id = item.pocket_id;
      else
        insert into public.operations (user_id, account_id, category_id, kind, title, amount_kopecks, occurred_on, plan_id)
          values (owner_id, item.account_id, item.category_id, item.kind, item.title, item.amount_kopecks, today, item.id);
      end if;
    when 'cancel' then
      if item.status = 'cancelled' then return; end if;
      if item.status <> 'pending' then raise exception using errcode = 'P0001', message = 'budget_plan_status'; end if;
      update public.budget_plans set status = 'cancelled' where id = item.id;
    when 'undo' then
      if item.status = 'pending' then return; end if;
      if item.status <> 'completed' then raise exception using errcode = 'P0001', message = 'budget_plan_status'; end if;
      if item.kind = 'savings' then
        update public.savings_pockets set saved_kopecks = saved_kopecks - item.amount_kopecks
          where id = item.pocket_id and saved_kopecks >= item.amount_kopecks;
        if not found then raise exception using errcode = 'P0001', message = 'insufficient_pocket_balance'; end if;
      else
        delete from public.operations o where o.plan_id = item.id and o.user_id = owner_id;
      end if;
      update public.budget_plans set status = 'pending', completed_on = null where id = item.id;
    else
      raise exception using errcode = '23514', message = 'invalid_plan_action';
  end case;
  perform private.assert_budget_available(owner_id);
end;
$$;

revoke execute on function private.lock_budget(uuid), private.assert_budget_available(uuid), private.require_budget_owner(),
  private.begin_budget_write(uuid, text, uuid, jsonb, uuid)
  from public, anon, authenticated;
revoke execute on function public.budget_snapshot(), public.create_budget_account(uuid, text, bigint),
  public.save_savings_pocket(uuid, uuid, text, bigint, uuid), public.adjust_savings_pocket(uuid, bigint, uuid),
  public.save_budget_plan(uuid, text, text, bigint, date, uuid, uuid, uuid, boolean, uuid), public.change_budget_plan(uuid, text)
  from public, anon, authenticated;
grant execute on function public.budget_snapshot() to authenticated;

commit;
