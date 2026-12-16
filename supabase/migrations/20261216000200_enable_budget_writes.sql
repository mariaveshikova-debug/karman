begin;

-- Deploy the reader that understands linked expenses and income before enabling these writes.
grant execute on function public.create_budget_account(uuid, text, bigint),
  public.save_savings_pocket(uuid, uuid, text, bigint, uuid), public.adjust_savings_pocket(uuid, bigint, uuid),
  public.save_budget_plan(uuid, text, text, bigint, date, uuid, uuid, uuid, boolean, uuid), public.change_budget_plan(uuid, text)
  to authenticated;

commit;
