import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import styles from "@/app/expenses/new/expense-form.module.css";
import { PocketShell } from "@/components/pocket-shell";
import { ConfirmDeletion } from "@/components/confirm-deletion";
import { Button } from "@/components/ui/button";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { requireSupabaseUser } from "@/lib/supabase/server";
import { removeCategory, saveCategory } from "./actions";

export default async function CategoryAdminPage({ searchParams }: PageProps<"/admin/categories">) {
  await connection();
  if (!getSupabaseConfig()) notFound();
  const { client, isAdmin } = await requireSupabaseUser();
  if (!isAdmin) redirect("/");
  const { status } = await searchParams;
  const { data, error } = await client.from("categories").select("id, code, name, is_active").order("name");
  return (
    <PocketShell title="Категории" showNavigation={false} showProfile>
      {status === "success" && <p role="status">Категория сохранена.</p>}
      {status === "error" && <p role="alert">Не удалось сохранить категорию.</p>}
      {error && <p role="alert">Не удалось загрузить категории.</p>}
      {status === "deleted" && <p role="status">Категория удалена.</p>}
      {status === "in-use" && <p role="alert">Категория используется в операциях. Снимите отметку «Активна», чтобы скрыть её при записи новых расходов.</p>}
      {status === "delete-error" && <p role="alert">Не удалось удалить категорию. Попробуйте ещё раз.</p>}
      {status === "delete-unavailable" && <p role="alert">Удаление категорий будет доступно после обновления базы.</p>}
      {data && (
        <>
          <form action={saveCategory.bind(null, null)} className={styles.form}>
            <div className={styles.field}>
              <label htmlFor="category-code">Код новой категории</label>
              <input id="category-code" name="code" maxLength={40} required />
            </div>
            <div className={styles.field}>
              <label htmlFor="category-name">Название</label>
              <input id="category-name" name="name" maxLength={80} required />
            </div>
            <Button type="submit">Добавить категорию</Button>
          </form>
          {data.map((category) => (
            <section key={category.id} className={styles.form}>
              <form action={saveCategory.bind(null, category.id)} className={styles.form}>
              <div className={styles.field}>
                <label htmlFor={category.id}>{category.code}</label>
                <input id={category.id} name="name" maxLength={80} defaultValue={category.name} required />
              </div>
              <label className="pocket-checkbox-label">
                <input type="checkbox" name="active" defaultChecked={category.is_active} /> Активна
              </label>
              <Button type="submit" variant="secondary">Сохранить</Button>
              </form>
              <ConfirmDeletion triggerText="Удалить" label={`Удалить категорию «${category.name}»`} title="Удалить категорию?"
                name={category.name} description="Удалить можно только категорию, которая не используется в операциях."
                confirm="Удалить категорию" action={removeCategory.bind(null, category.id)} />
            </section>
          ))}
        </>
      )}
    </PocketShell>
  );
}
