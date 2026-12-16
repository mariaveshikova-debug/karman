begin;

create table public.budget_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id),
  pocket_id uuid,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  amount_kopecks bigint not null check (amount_kopecks between 1 and 99999999999),
  cadence text not null check (cadence in ('weekly', 'monthly')),
  starts_on date not null,
  second_day integer check (second_day between 1 and 31),
  active boolean not null default true,
  unique (user_id, id),
  unique nulls not distinct (user_id, pocket_id),
  foreign key (user_id, pocket_id) references public.savings_pockets (user_id, id),
  check (pocket_id is not null or cadence = 'monthly'),
  check (second_day is null or (pocket_id is null and second_day <> extract(day from starts_on)))
);
alter table public.budget_plans add column schedule_id uuid, add column schedule_slot integer,
  add foreign key (user_id, schedule_id) references public.budget_schedules (user_id, id),
  add check ((schedule_id is null and schedule_slot is null)
    or (schedule_id is not null and schedule_slot is not null and schedule_slot in (1, 2))),
  add unique (schedule_id, due_on, schedule_slot);

alter table public.budget_schedules enable row level security;
revoke all on public.budget_schedules from public, anon, authenticated;
grant select on public.budget_schedules to authenticated;
create policy read_own_schedules on public.budget_schedules for select to authenticated
  using (user_id = (select auth.uid()) and not (select private.is_app_admin()));

create function private.fill_budget_schedule(item public.budget_schedules, today date)
returns void language sql set search_path = pg_catalog as $$
  insert into public.budget_plans (id, user_id, pocket_id, kind, title, amount_kopecks, due_on, schedule_id, schedule_slot)
  select gen_random_uuid(), item.user_id, item.pocket_id, case when item.pocket_id is null then 'income' else 'savings' end,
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

create function private.protect_budget_schedule_event()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if (new.kind, new.title, new.amount_kopecks, new.due_on, new.pocket_id, new.reserve_now)
      is distinct from (old.kind, old.title, old.amount_kopecks, old.due_on, old.pocket_id, old.reserve_now) then
    raise exception using errcode = 'P0001', message = 'budget_item_missing';
  end if;
  return new;
end;
$$;
create trigger protect_budget_schedule_event before update on public.budget_plans
  for each row when (old.schedule_id is not null) execute function private.protect_budget_schedule_event();

create function private.refresh_completed_schedule()
returns trigger language plpgsql set search_path = pg_catalog as $$
declare item public.budget_schedules%rowtype;
begin
  select * into item from public.budget_schedules where id = new.schedule_id and user_id = new.user_id;
  if found then
    perform private.fill_budget_schedule(item, (statement_timestamp() at time zone 'Europe/Moscow')::date);
  end if;
  return null;
end;
$$;
create trigger refresh_completed_schedule after update of status on public.budget_plans
  for each row when (new.schedule_id is not null and old.status = 'pending' and new.status <> 'pending')
  execute function private.refresh_completed_schedule();

create function private.configure_budget_schedule(owner_id uuid, pocket uuid, schedule_title text,
  amount bigint, cadence_value text, first_date date, second integer)
returns void language plpgsql set search_path = pg_catalog as $$
declare item public.budget_schedules%rowtype;
declare today date := (statement_timestamp() at time zone 'Europe/Moscow')::date;
begin
  if amount is null then
    update public.budget_schedules set active = false where user_id = owner_id and pocket_id is not distinct from pocket
      returning * into item;
    delete from public.budget_plans where user_id = owner_id and schedule_id = item.id and status = 'pending';
    return;
  end if;
  if first_date is null or first_date > (today + interval '12 months')::date
      or (first_date < today and not exists (select 1 from public.budget_schedules s
        where s.user_id = owner_id and s.pocket_id is not distinct from pocket and s.starts_on = first_date)) then
    raise exception using errcode = '23514', message = 'invalid_schedule_date';
  end if;
  select * into item from public.budget_schedules s where s.user_id = owner_id and s.pocket_id is not distinct from pocket;
  if found and (item.title, item.amount_kopecks, item.cadence, item.starts_on, item.second_day, item.active)
    is not distinct from (schedule_title, amount, cadence_value, first_date, second, true) then
    perform private.fill_budget_schedule(item, today);
    return;
  end if;
  insert into public.budget_schedules (user_id, pocket_id, title, amount_kopecks, cadence, starts_on, second_day)
    values (owner_id, pocket, schedule_title, amount, cadence_value, first_date, second)
  on conflict (user_id, pocket_id) do update set title = excluded.title, amount_kopecks = excluded.amount_kopecks,
    cadence = excluded.cadence, starts_on = excluded.starts_on, second_day = excluded.second_day, active = true
  returning * into item;
  delete from public.budget_plans where user_id = owner_id and schedule_id = item.id and status = 'pending' and due_on >= today;
  perform private.fill_budget_schedule(item, today);
end;
$$;

create function public.save_pocket_with_schedule(request_id uuid, account_id uuid, pocket_title text, goal_kopecks bigint,
  target_pocket_id uuid, schedule_amount bigint, cadence text, starts_on date)
returns uuid language plpgsql security definer set search_path = pg_catalog as $$
declare owner_id uuid := private.require_budget_owner();
declare attempt record;
declare pocket uuid;
begin
  select * into attempt from private.begin_budget_write(owner_id, 'pocket_schedule', request_id,
    jsonb_build_array(account_id, btrim(pocket_title), goal_kopecks, target_pocket_id, schedule_amount, cadence, starts_on),
    target_pocket_id);
  if attempt.replayed then return attempt.record_id; end if;
  pocket := public.save_savings_pocket(request_id, account_id, pocket_title, goal_kopecks, target_pocket_id);
  update private.budget_write_requests set result_id = pocket
    where user_id = owner_id and action = 'pocket_schedule' and private.budget_write_requests.request_id = $1;
  perform private.configure_budget_schedule(owner_id, pocket, 'Пополнение: ' || left(btrim(pocket_title), 68), schedule_amount, cadence, starts_on, null);
  return pocket;
end;
$$;

create function public.save_income_schedule(request_id uuid, schedule_title text, schedule_amount bigint, starts_on date, second_day integer)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare owner_id uuid := private.require_budget_owner();
declare attempt record;
begin
  select * into attempt from private.begin_budget_write(owner_id, 'income_schedule', request_id,
    jsonb_build_array(btrim(schedule_title), schedule_amount, starts_on, second_day), null);
  if attempt.replayed then return; end if;
  perform private.configure_budget_schedule(owner_id, null, btrim(schedule_title), schedule_amount, 'monthly', starts_on, second_day);
end;
$$;

revoke execute on function private.fill_budget_schedule(public.budget_schedules, date), private.refresh_completed_schedule(),
  private.protect_budget_schedule_event(),
  private.configure_budget_schedule(uuid, uuid, text, bigint, text, date, integer),
  public.save_pocket_with_schedule(uuid, uuid, text, bigint, uuid, bigint, text, date),
  public.save_income_schedule(uuid, text, bigint, date, integer) from public, anon, authenticated;
grant execute on function public.save_pocket_with_schedule(uuid, uuid, text, bigint, uuid, bigint, text, date),
  public.save_income_schedule(uuid, text, bigint, date, integer) to authenticated;

commit;
