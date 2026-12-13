import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { signOut } from "@/app/login/actions";
import { PocketShell } from "@/components/pocket-shell";
import { Button } from "@/components/ui/button";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { requireSupabaseUser } from "@/lib/supabase/server";

export default async function ProfilePage() {
  await connection();
  if (!getSupabaseConfig()) notFound();
  const { email, isAdmin } = await requireSupabaseUser();
  return (
    <PocketShell title="Мой профиль" showNavigation={false}>
      <dl className="pocket-panel pocket-profile-details">
        <div><dt>Электронная почта</dt><dd>{email ?? "Не указана"}</dd></div>
        {isAdmin && <div className="pocket-profile-role"><dt>Роль:</dt><dd>Администратор</dd></div>}
      </dl>
      <form action={signOut}>
        <Button type="submit" size="lg" className="w-full">Выйти из аккаунта</Button>
      </form>
      <Button asChild size="lg" variant="secondary">
        <Link href={isAdmin ? "/admin/categories" : "/"}>Назад</Link>
      </Button>
    </PocketShell>
  );
}
