begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_catalog;

select plan(6);
select has_table('public', 'operations', 'operations exists');
select ok(
  (select relrowsecurity from pg_class where oid = 'public.operations'::regclass),
  'operations has RLS'
);
select ok(not has_table_privilege('anon', 'public.operations', 'SELECT'), 'guest cannot select operations');
select ok(
  not has_column_privilege('authenticated', 'public.operations', 'user_id', 'UPDATE'),
  'authenticated cannot change the operation owner'
);
select ok(
  not has_table_privilege('authenticated', 'private.user_roles', 'INSERT'),
  'authenticated cannot assign a role'
);
select ok(
  has_function_privilege('authenticated', 'public.expense_budget()', 'EXECUTE'),
  'authenticated can call the budget function'
);
select * from finish();
rollback;
