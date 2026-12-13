begin;

create schema private;

create table private.user_roles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role = 'admin')
);

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id),
  name text not null check (char_length(name) <= 80 and name ~ '[^[:space:]]'),
  opening_balance_kopecks bigint not null
    check (opening_balance_kopecks between 0 and 99999999999),
  created_at timestamptz not null default now(),
  unique (user_id, id)
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z][a-z0-9_-]{0,39}$'),
  name text not null check (char_length(name) <= 80 and name ~ '[^[:space:]]'),
  is_active boolean not null default true
);

create table public.operations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  account_id uuid not null,
  category_id uuid not null references public.categories (id),
  kind text not null default 'expense' check (kind = 'expense'),
  currency text not null default 'RUB' check (currency = 'RUB'),
  amount_kopecks bigint not null check (amount_kopecks between 1 and 99999999999),
  title text not null check (char_length(title) <= 80 and title ~ '[^[:space:]]'),
  occurred_on date not null check (occurred_on >= date '0001-01-01'),
  comment text not null default '' check (char_length(comment) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (user_id, account_id) references public.accounts (user_id, id)
);

create index operations_history_idx
  on public.operations (user_id, occurred_on desc, created_at desc, id desc);
create index operations_account_idx on public.operations (user_id, account_id);
create index operations_category_idx on public.operations (category_id);

create function private.validate_operation()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if new.occurred_on > (statement_timestamp() at time zone 'Europe/Moscow')::date then
    raise exception using
      errcode = '23514',
      message = 'Operation date cannot be in the future';
  end if;

  if tg_op = 'INSERT' or new.category_id is distinct from old.category_id then
    if not exists (
      select 1 from public.categories where id = new.category_id and is_active
    ) then
      raise exception using
        errcode = '23514',
        message = 'Operation category must be active';
    end if;
  end if;

  if tg_op = 'UPDATE' then
    new.updated_at := statement_timestamp();
  end if;
  return new;
end;
$$;

create trigger validate_operation
before insert or update on public.operations
for each row execute function private.validate_operation();

insert into public.categories (code, name) values
  ('groceries', 'Продукты'),
  ('transport', 'Транспорт'),
  ('home', 'Дом'),
  ('leisure', 'Досуг'),
  ('other', 'Другое');

revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

alter table private.user_roles enable row level security;
revoke all on private.user_roles from public, anon, authenticated;

create function private.is_app_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select exists (
    select 1
    from private.user_roles
    where user_id = (select auth.uid()) and role = 'admin'
  );
$$;

revoke execute on function private.is_app_admin() from public, anon, authenticated;
grant execute on function private.is_app_admin() to authenticated;

revoke all on public.accounts, public.categories, public.operations
  from public, anon, authenticated;

alter table public.accounts enable row level security;
alter table public.categories enable row level security;
alter table public.operations enable row level security;

grant select on public.accounts, public.categories, public.operations to authenticated;
grant insert (code, name), update (name, is_active)
  on public.categories to authenticated;
grant insert (id, account_id, category_id, amount_kopecks, title, occurred_on, comment),
      update (account_id, category_id, amount_kopecks, title, occurred_on, comment),
      delete on public.operations to authenticated;

create policy read_own_accounts on public.accounts
  for select to authenticated
  using (user_id = (select auth.uid()) and not (select private.is_app_admin()));

create policy read_shared_categories on public.categories
  for select to authenticated using (true);

create policy insert_categories_as_admin on public.categories
  for insert to authenticated with check ((select private.is_app_admin()));

create policy update_categories_as_admin on public.categories
  for update to authenticated
  using ((select private.is_app_admin()))
  with check ((select private.is_app_admin()));

create policy read_own_operations on public.operations
  for select to authenticated
  using (user_id = (select auth.uid()) and not (select private.is_app_admin()));

create policy insert_own_operations on public.operations
  for insert to authenticated
  with check (user_id = (select auth.uid()) and not (select private.is_app_admin()));

create policy update_own_operations on public.operations
  for update to authenticated
  using (user_id = (select auth.uid()) and not (select private.is_app_admin()))
  with check (user_id = (select auth.uid()) and not (select private.is_app_admin()));

create policy delete_own_operations on public.operations
  for delete to authenticated
  using (user_id = (select auth.uid()) and not (select private.is_app_admin()));

create function public.is_app_admin()
returns boolean
language sql
stable
security invoker
set search_path = pg_catalog
as $$ select private.is_app_admin(); $$;

create function public.expense_budget()
returns table (has_accounts boolean, total_kopecks bigint)
language sql
stable
security invoker
set search_path = pg_catalog
as $$
  select exists (select 1 from public.accounts),
    coalesce((select sum(opening_balance_kopecks) from public.accounts), 0)::bigint
      - coalesce((select sum(amount_kopecks) from public.operations), 0)::bigint;
$$;

revoke execute on function public.is_app_admin(), public.expense_budget()
  from public, anon, authenticated;
grant execute on function public.is_app_admin(), public.expense_budget() to authenticated;

commit;
