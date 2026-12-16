import Link from "next/link";
import { PocketIcon, type PocketIconName } from "@/components/pocket-icon";
import { Button } from "@/components/ui/button";

export type PocketSection = "home" | "expense" | "history" | "plans" | "accounts";

const sections: { label: string; icon: PocketIconName; href?: string; section?: PocketSection }[] = [
  { label: "Мой карман", icon: "home", href: "/", section: "home" },
  { label: "Планы", icon: "calendar" },
  { label: "Записать", icon: "plus", href: "/expenses/new", section: "expense" },
  { label: "История", icon: "clock", href: "/history", section: "history" },
  { label: "Счета", icon: "wallet" },
];

export function PocketNavigation({ currentSection, budgetPlanning }: { currentSection: PocketSection; budgetPlanning?: boolean }) {
  return (
    <nav className="pocket-nav" aria-label="Нижняя навигация">
      {sections.map(({ label, icon, href, section }) => {
        if (budgetPlanning && icon === "calendar") { href = "/plans"; section = "plans"; }
        if (budgetPlanning && icon === "wallet") { href = "/accounts"; section = "accounts"; }
        const contents = (
          <>
            <span className="pocket-nav-symbol"><PocketIcon name={icon} /></span>
            {label}
          </>
        );
        const className = icon === "plus" ? "pocket-nav-item pocket-nav-record" : "pocket-nav-item";

        return href ? (
          <Link key={icon} href={href} className={className} aria-current={section === currentSection ? "page" : undefined}>
            {contents}
          </Link>
        ) : (
          <Button key={icon} type="button" variant="preview" className={className} disabled>
            {contents}
          </Button>
        );
      })}
    </nav>
  );
}
