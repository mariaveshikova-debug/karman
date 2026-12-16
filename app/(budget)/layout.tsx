import type { ReactNode } from "react";
import { connection } from "next/server";
import { requirePlanningRepository } from "@/lib/supabase/server";
import "../my-pocket.css";

export default async function BudgetLayout({ children }: { children: ReactNode }) {
  await connection();
  await requirePlanningRepository();
  return children;
}
