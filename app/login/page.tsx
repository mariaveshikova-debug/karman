import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import styles from "@/app/expenses/new/expense-form.module.css";
import { PocketShell } from "@/components/pocket-shell";
import { Button } from "@/components/ui/button";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { signIn } from "./actions";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  await connection();
  if (!getSupabaseConfig()) notFound();
  const { data } = await (await createSupabaseServerClient()).auth.getUser();
  if (data.user) redirect("/");
  const { status } = await searchParams;

  return (
    <PocketShell title="Войти в Карман" showNavigation={false}>
      <form className={styles.form} action={signIn}>
        <div className={styles.field}>
          <label htmlFor="login-email">Почта</label>
          <input id="login-email" name="email" type="email" autoComplete="email" required />
        </div>
        <div className={styles.field}>
          <label htmlFor="login-password">Пароль</label>
          <input id="login-password" name="password" type="password" autoComplete="current-password" required />
        </div>
        {status === "error" && <p className={styles.submitError} role="alert">Не удалось войти. Проверьте почту и пароль</p>}
        <Button size="lg" type="submit">Войти</Button>
      </form>
    </PocketShell>
  );
}
