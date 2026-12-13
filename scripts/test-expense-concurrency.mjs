import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout } from "node:timers/promises";

const psql = process.env.KARMAN_TEST_PSQL;
const port = process.env.KARMAN_TEST_PGPORT;
assert.ok(psql && /^\d{2,5}$/.test(port ?? ""), "Set KARMAN_TEST_PSQL and KARMAN_TEST_PGPORT for an isolated local cluster.");
const database = `karman_race_${randomUUID().replaceAll("-", "")}`;
const psqlArgs = ["-X", "-w", "-qAt", "-h", "127.0.0.1", "-p", port, "-U", "postgres", "-v", "ON_ERROR_STOP=1"];
const env = { ...process.env, PGOPTIONS: "", PGCLIENTENCODING: "UTF8" };

function query(input, name = database) {
  return execFileSync(psql, [...psqlArgs, "-d", name], { env, input, encoding: "utf8" }).trim();
}

const owner = "10000000-0000-4000-8000-000000000001";
const account = "10000000-0000-4000-8000-000000000010";
const fixture = `
  do $$
  begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  end;
  $$;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant usage on schema auth to authenticated;
  insert into auth.users values ('${owner}');
`;
const insert = (title) => `
  set role authenticated;
  set request.jwt.claim.sub = '${owner}';
  insert into public.operations (account_id, category_id, amount_kopecks, title, occurred_on)
  select '${account}', id, 60000, '${title}', date '2026-01-01' from public.categories where code = 'other';
`;

function session(name) {
  const child = spawn(psql, [...psqlArgs, "-d", database], {
    env: { ...env, PGAPPNAME: name }, stdio: ["pipe", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const done = new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stderr }));
  });
  return { child, done, output: () => stdout };
}

async function waitFor(check) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (check()) return;
    await setTimeout(100);
  }
  throw new Error("Timed out waiting for the PostgreSQL concurrency checkpoint.");
}

query(`create database ${database};`, "postgres");
let first;
let second;
try {
  query(fixture);
  for (const migration of ["20261213000100_expenses_and_access.sql", "20261213000200_guard_expense_balances.sql"]) {
    query(readFileSync(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"));
  }
  query(`insert into public.accounts (id,user_id,name,opening_balance_kopecks) values ('${account}','${owner}','Test',100000);`);
  first = session("karman-race-first");
  first.child.stdin.write(`begin; ${insert("First")} select 'first-ready';\n`);
  await waitFor(() => first.output().includes("first-ready"));
  second = session("karman-race-second");
  second.child.stdin.end(insert("Second"));
  await waitFor(() => query("select exists(select 1 from pg_stat_activity where application_name='karman-race-second' and wait_event_type='Lock');") === "t");
  first.child.stdin.end("commit;\n");
  assert.equal((await first.done).code, 0);
  const rejected = await second.done;
  assert.notEqual(rejected.code, 0);
  assert.match(rejected.stderr, /insufficient_budget_balance/);
  assert.equal(query("select count(*), coalesce(sum(amount_kopecks),0) from public.operations;"), "1|60000");
  console.log("PostgreSQL: second session waited for the first, then rejected overspending. One expense, balance 40000.");
} finally {
  first?.child.kill();
  second?.child.kill();
  await Promise.allSettled([first?.done, second?.done]);
  // The generated name belongs only to this run.
  query(`drop database ${database};`, "postgres");
}
