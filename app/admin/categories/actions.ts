"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSupabaseUser } from "@/lib/supabase/server";

export async function saveCategory(id: string | null, formData: FormData) {
  const { client, isAdmin } = await requireSupabaseUser();
  if (!isAdmin) redirect("/");
  const name = String(formData.get("name") ?? "").trim();
  const code = String(formData.get("code") ?? "").trim();
  if (!name || name.length > 80 || (!id && !/^[a-z][a-z0-9_-]{0,39}$/.test(code))) {
    redirect("/admin/categories?status=error");
  }

  const result = id
    ? await client.from("categories").update({ name, is_active: formData.has("active") }).eq("id", id).select("id").maybeSingle()
    : await client.from("categories").insert({ code, name }).select("id").single();
  if (result.error || !result.data) redirect("/admin/categories?status=error");
  revalidatePath("/history");
  revalidatePath("/expenses/new");
  revalidatePath("/admin/categories");
  redirect("/admin/categories?status=success");
}

export async function removeCategory(id: string) {
  const { client, isAdmin } = await requireSupabaseUser();
  if (!isAdmin) redirect("/");
  const { data, error } = await client.rpc("delete_unused_category", { category_id: id });
  if (error?.code === "PGRST202") redirect("/admin/categories?status=delete-unavailable");
  if (error || data === "missing") redirect("/admin/categories?status=delete-error");
  if (data === "in_use") redirect("/admin/categories?status=in-use");
  revalidatePath("/admin/categories");
  revalidatePath("/expenses/new");
  redirect("/admin/categories?status=deleted");
}
