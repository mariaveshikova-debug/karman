begin;

-- Serialize balance-changing writes for each owner, without storing duplicate balances.
lock table public.accounts, public.operations in share row exclusive mode;
do $$
begin
  if exists (
    select 1 from public.accounts as a
    left join public.operations as o on (o.user_id, o.account_id) = (a.user_id, a.id)
    group by a.id having a.opening_balance_kopecks < coalesce(sum(o.amount_kopecks), 0)
  ) then
    raise exception 'Existing accounts have a negative balance';
  end if;
end;
$$;

create table private.expense_write_guard (
  user_id uuid primary key references auth.users (id) on delete cascade
);
revoke all on private.expense_write_guard from public, anon, authenticated;

create function private.check_expense_balances()
returns trigger
language plpgsql
volatile
security definer
set search_path = pg_catalog
as $$
declare
  owner_id uuid;
  selected_account uuid;
begin
  if tg_op = 'DELETE' then
    owner_id := old.user_id;
  else
    owner_id := new.user_id;
    if tg_op = 'UPDATE' and old.user_id is distinct from new.user_id then
      raise exception using errcode = '23514', message = 'financial_owner_is_immutable';
    end if;
    if tg_table_name = 'accounts' then
      selected_account := new.id;
    else
      selected_account := new.account_id;
    end if;
  end if;

  -- The no-op UPDATE creates a row version. A parallel writer either sees fresh
  -- committed data after acquiring it, or receives a serialization failure.
  insert into private.expense_write_guard (user_id) values (owner_id)
    on conflict (user_id) do update set user_id = excluded.user_id;

  if tg_table_name = 'operations' and tg_op = 'DELETE' then
    return null; -- Removing a positive expense only increases balances.
  end if;

  if coalesce((select sum(a.opening_balance_kopecks) from public.accounts a where a.user_id = owner_id), 0)
      < coalesce((select sum(o.amount_kopecks) from public.operations o where o.user_id = owner_id), 0) then
    raise exception using errcode = 'P0001', message = 'insufficient_budget_balance';
  end if;
  if exists (
    select 1 from public.accounts a
    where a.user_id = owner_id and a.id = selected_account
      and a.opening_balance_kopecks < coalesce((
        select sum(o.amount_kopecks) from public.operations o
        where o.user_id = owner_id and o.account_id = selected_account
      ), 0)
  ) then
    raise exception using errcode = 'P0001', message = 'insufficient_account_balance';
  end if;
  return null;
end;
$$;
revoke execute on function private.check_expense_balances() from public, anon, authenticated;

create trigger check_operation_balances
after insert or update of amount_kopecks, account_id, user_id or delete on public.operations
for each row execute function private.check_expense_balances();

create trigger check_account_balances
after insert or update of opening_balance_kopecks, user_id or delete on public.accounts
for each row execute function private.check_expense_balances();

commit;
