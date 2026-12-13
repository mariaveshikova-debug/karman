begin;

create function public.delete_unused_category(category_id uuid)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if not private.is_app_admin() then
    raise exception using errcode = '42501', message = 'category_admin_required';
  end if;
  -- The existing FK also covers the race with a concurrently inserted expense.
  delete from public.categories where id = category_id;
  if found then return 'deleted'; end if;
  return 'missing';
exception when foreign_key_violation then
  return 'in_use';
end;
$$;
revoke execute on function public.delete_unused_category(uuid) from public, anon, authenticated;
grant execute on function public.delete_unused_category(uuid) to authenticated;

commit;
