begin;

alter table public.budget_plans add column actual_kopecks bigint
  check (actual_kopecks is null or (kind = 'income' and status = 'completed' and actual_kopecks between 1 and 99999999999));
update public.budget_plans p set actual_kopecks = o.amount_kopecks
  from public.operations o where o.plan_id = p.id and o.user_id = p.user_id and p.kind = 'income' and p.status = 'completed';

alter table public.budget_schedules add column kind text;
update public.budget_schedules set kind = case when pocket_id is null then 'income' else 'savings' end;
alter table public.budget_schedules
  alter column kind set not null,
  drop constraint budget_schedules_user_id_pocket_id_key,
  add constraint budget_schedule_type check (
    (kind = 'savings' and pocket_id is not null)
    or (kind = 'income' and pocket_id is null and cadence = 'monthly')
    or (kind = 'expense' and pocket_id is null and cadence = 'monthly' and second_day is null)
  );
create unique index savings_and_income_schedule_key on public.budget_schedules (user_id, pocket_id)
  nulls not distinct where kind <> 'expense';

create or replace function private.fill_budget_schedule(item public.budget_schedules, today date)
returns void language sql set search_path = pg_catalog as $$
  insert into public.budget_plans (id, user_id, pocket_id, kind, title, amount_kopecks, due_on, schedule_id, schedule_slot)
  select gen_random_uuid(), item.user_id, item.pocket_id, item.kind,
    item.title, item.amount_kopecks, due_on, item.id, slot
  from (
    select day::date as due_on, 1 as slot
    from generate_series((item.starts_on + greatest(0, (today - item.starts_on) / 7) * 7)::timestamp,
      today + interval '12 months', interval '7 days') day
    where item.cadence = 'weekly'
    union all
    select least((month + interval '1 month - 1 day')::date, month::date + (month_day - 1)), position::integer
    from generate_series(date_trunc('month', greatest(item.starts_on, today)::timestamp),
      date_trunc('month', (today + interval '12 months')::timestamp), interval '1 month') month
    cross join unnest(array[extract(day from item.starts_on)::integer, item.second_day]) with ordinality as dates(month_day, position)
    where item.cadence = 'monthly' and month_day is not null
  ) dates
  where item.active and due_on between greatest(today, item.starts_on) and (today + interval '12 months')::date
  on conflict (schedule_id, due_on, schedule_slot) do nothing;
$$;

create or replace function private.configure_budget_schedule(owner_id uuid, pocket uuid, schedule_title text,
  amount bigint, cadence_value text, first_date date, second integer)
returns void language plpgsql set search_path = pg_catalog as $$
declare item public.budget_schedules%rowtype;
declare today date := (statement_timestamp() at time zone 'Europe/Moscow')::date;
begin
  if amount is null then
    update public.budget_schedules set active = false where user_id = owner_id and kind <> 'expense' and pocket_id is not distinct from pocket
      returning * into item;
    delete from public.budget_plans where user_id = owner_id and schedule_id = item.id and status = 'pending';
    return;
  end if;
  if first_date is null or first_date > (today + interval '12 months')::date
      or (first_date < today and not exists (select 1 from public.budget_schedules s
        where s.user_id = owner_id and s.kind <> 'expense' and s.pocket_id is not distinct from pocket and s.starts_on = first_date)) then
    raise exception using errcode = '23514', message = 'invalid_schedule_date';
  end if;
  select * into item from public.budget_schedules s where s.user_id = owner_id and s.kind <> 'expense' and s.pocket_id is not distinct from pocket;
  if found and (item.title, item.amount_kopecks, item.cadence, item.starts_on, item.second_day, item.active)
    is not distinct from (schedule_title, amount, cadence_value, first_date, second, true) then
    perform private.fill_budget_schedule(item, today);
    return;
  end if;
  insert into public.budget_schedules (user_id, pocket_id, title, amount_kopecks, cadence, starts_on, second_day, kind)
    values (owner_id, pocket, schedule_title, amount, cadence_value, first_date, second,
      case when pocket is null then 'income' else 'savings' end)
  on conflict (user_id, pocket_id) where kind <> 'expense' do update set title = excluded.title, amount_kopecks = excluded.amount_kopecks,
    cadence = excluded.cadence, starts_on = excluded.starts_on, second_day = excluded.second_day, active = true
  returning * into item;
  delete from public.budget_plans where user_id = owner_id and schedule_id = item.id and status = 'pending' and due_on >= today;
  perform private.fill_budget_schedule(item, today);
end;
$$;

create function public.save_expense_schedule(request_id uuid, target_schedule uuid, target_plan uuid,
  schedule_title text, schedule_amount bigint, starts_on date)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare owner_id uuid := private.require_budget_owner();
declare attempt record;
declare item public.budget_schedules%rowtype;
declare today date := (statement_timestamp() at time zone 'Europe/Moscow')::date;
begin
  select * into attempt from private.begin_budget_write(owner_id, 'expense_schedule', request_id,
    jsonb_build_array(target_schedule, target_plan, btrim(schedule_title), schedule_amount, starts_on), target_schedule);
  if attempt.replayed then return; end if;
  if target_schedule is not null then
    select * into item from public.budget_schedules where id = target_schedule and user_id = owner_id and kind = 'expense' and active;
    if not found then raise exception using errcode = 'P0001', message = 'budget_item_missing'; end if;
  end if;
  if schedule_amount is null then
    if item.id is null then raise exception using errcode = 'P0001', message = 'budget_item_missing'; end if;
    update public.budget_schedules set active = false where id = item.id;
    delete from public.budget_plans where user_id = owner_id and schedule_id = item.id and status = 'pending';
    return;
  end if;
  if starts_on is null or starts_on > (today + interval '12 months')::date
      or (starts_on < today and starts_on is distinct from item.starts_on) then
    raise exception using errcode = '23514', message = 'invalid_schedule_date';
  end if;
  if item.id is null then
    insert into public.budget_schedules (id, user_id, title, amount_kopecks, cadence, starts_on, kind)
      values (attempt.record_id, owner_id, btrim(schedule_title), schedule_amount, 'monthly', starts_on, 'expense')
      returning * into item;
    if target_plan is not null then
      update public.budget_plans set schedule_id = item.id, schedule_slot = 1, title = item.title,
        amount_kopecks = item.amount_kopecks, due_on = item.starts_on
        where id = target_plan and user_id = owner_id and kind = 'expense' and status = 'pending'
          and not reserve_now and schedule_id is null;
      if not found then raise exception using errcode = 'P0001', message = 'budget_item_missing'; end if;
    end if;
  elsif (item.title, item.amount_kopecks, item.starts_on)
      is distinct from (btrim(schedule_title), schedule_amount, starts_on) then
    update public.budget_schedules set title = btrim(schedule_title), amount_kopecks = schedule_amount,
      starts_on = $6 where id = item.id returning * into item;
    delete from public.budget_plans where user_id = owner_id and schedule_id = item.id and status = 'pending' and due_on >= today;
  end if;
  perform private.fill_budget_schedule(item, today);
end;
$$;

create function public.confirm_budget_plan(plan_id uuid, plan_action text, chosen_account uuid, chosen_category uuid, actual_amount bigint)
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
  if actual_amount is not null and (plan_action <> 'complete' or item.kind <> 'income'
      or actual_amount not between 1 and 99999999999) then
    raise exception using errcode = '23514', message = 'invalid_actual_income';
  end if;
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
        actual_kopecks = case when item.kind = 'income' then coalesce(actual_amount, item.amount_kopecks) end,
        category_selected_at_execution = item.category_id is null and item.kind = 'expense' where id = item.id;
      if item.kind = 'savings' then
        perform private.apply_allocation(owner_id, item.pocket_id, account, item.amount_kopecks);
      else
        insert into public.operations (user_id, account_id, category_id, kind, title, amount_kopecks, occurred_on, plan_id)
          values (owner_id, account, category, item.kind, item.title, coalesce(actual_amount, item.amount_kopecks), today, item.id);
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
      update public.budget_plans set status = 'pending', completed_on = null, actual_kopecks = null,
        account_id = case when item.account_selected_at_execution then null else item.account_id end,
        category_id = case when item.category_selected_at_execution then null else item.category_id end,
        account_selected_at_execution = false, category_selected_at_execution = false where id = item.id;
    else
      raise exception using errcode = '23514', message = 'invalid_plan_action';
  end case;
  perform private.assert_budget_available(owner_id);
end;
$$;

create or replace function public.execute_budget_plan(plan_id uuid, plan_action text, chosen_account uuid, chosen_category uuid)
returns void language sql security definer set search_path = pg_catalog as $$
  select public.confirm_budget_plan(plan_id, plan_action, chosen_account, chosen_category, null);
$$;

revoke execute on function public.confirm_budget_plan(uuid, text, uuid, uuid, bigint),
  public.save_expense_schedule(uuid, uuid, uuid, text, bigint, date) from public, anon, authenticated;
grant execute on function public.confirm_budget_plan(uuid, text, uuid, uuid, bigint),
  public.save_expense_schedule(uuid, uuid, uuid, text, bigint, date) to authenticated;

commit;
