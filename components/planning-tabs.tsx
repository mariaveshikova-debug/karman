import Link from "next/link";
import { Button } from "@/components/ui/button";

export function PlanningTabs({ active }: { active: "plans" | "budgets" }) {
  return (
    <nav className="grid grid-cols-2 gap-ui-6 rounded-control bg-ui-secondary p-ui-6" aria-label="Разделы планирования">
      <Button asChild variant="ghost" className={active === "plans" ? "bg-background" : "font-normal"}>
        <Link href="/plans" aria-current={active === "plans" ? "page" : undefined}>Планы</Link>
      </Button>
      <Button asChild variant="ghost" className={active === "budgets" ? "bg-background" : "font-normal"}>
        <Link href="/plans/budgets" aria-current={active === "budgets" ? "page" : undefined}>Бюджеты</Link>
      </Button>
    </nav>
  );
}
