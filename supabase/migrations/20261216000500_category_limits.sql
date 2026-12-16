begin;

create table public.category_limits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id),
  category_id uuid not null references public.categories (id),
  limit_kopecks bigint not null check (limit_kopecks between 1 and 99999999999),
  unique (user_id, category_id)
);
alter table public.category_limits enable row level security;
revoke all on public.category_limits from public, anon, authenticated;
grant select on public.category_limits to authenticated;
create policy read_own_limits on public.category_limits for select to authenticated
  using (user_id = (select auth.uid()) and not (select private.is_app_admin()));

create function public.save_category_limit(request_id uuid, target_id uuid, category uuid, amount bigint)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare owner_id uuid := private.require_budget_owner();
declare attempt record;
begin
  select * into attempt from private.begin_budget_write(owner_id, 'category_limit', request_id,
    jsonb_build_array(target_id, category, amount), target_id);
  if attempt.replayed then return; end if;
  if amount is null then
    delete from public.category_limits where id = target_id and user_id = owner_id;
  elsif not exists (select 1 from public.categories where id = category and is_active) then
    raise exception using errcode = '23514', message = 'invalid_plan_category';
  elsif target_id is null then
    insert into public.category_limits (id, user_id, category_id, limit_kopecks)
      values (attempt.record_id, owner_id, category, amount);
  else
    update public.category_limits set category_id = category, limit_kopecks = amount where id = target_id and user_id = owner_id;
  end if;
  if not found then raise exception using errcode = 'P0001', message = 'budget_item_missing'; end if;
end;
$$;
revoke execute on function public.save_category_limit(uuid, uuid, uuid, bigint) from public, anon, authenticated;
grant execute on function public.save_category_limit(uuid, uuid, uuid, bigint) to authenticated;

create or replace function public.budget_snapshot()
returns jsonb language sql stable security invoker set search_path = pg_catalog as $$
  with clock as (select (statement_timestamp() at time zone 'Europe/Moscow')::date as today)
  select jsonb_build_object(
    'today', clock.today,
    'accounts', (select coalesce(jsonb_agg(to_jsonb(a) - 'user_id' order by name, id), '[]') from public.budget_accounts a),
    'pockets', (select coalesce(jsonb_agg(to_jsonb(p) - 'user_id' order by title, id), '[]') from public.savings_pockets p),
    'plans', (select coalesce(jsonb_agg(to_jsonb(p) - 'user_id' order by due_on, id), '[]') from public.budget_plans p),
    'allocations', (select coalesce(jsonb_agg(to_jsonb(a) - 'user_id' order by pocket_id, account_id), '[]')
      from public.savings_allocations a where saved_kopecks > 0),
    'schedules', (select coalesce(jsonb_agg(to_jsonb(s) - 'user_id' order by id), '[]') from public.budget_schedules s where active),
    'limits', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', l.id, 'category_id', l.category_id, 'category', c.name, 'limit_kopecks', l.limit_kopecks,
        'spent_kopecks', coalesce(o.spent, 0)
      ) order by c.name, l.id), '[]')
      from public.category_limits l join public.categories c on c.id = l.category_id
      left join lateral (
        select sum(amount_kopecks) as spent from public.operations
        where user_id = l.user_id and kind = 'expense' and category_id = l.category_id
          and occurred_on >= date_trunc('month', clock.today::timestamp)::date and occurred_on <= clock.today
      ) o on true)
  ) from clock;
$$;

commit;
