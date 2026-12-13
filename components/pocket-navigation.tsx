import Link from "next/link";
import { PocketIcon, type PocketIconName } from "@/components/pocket-icon";
import { Button } from "@/components/ui/button";

const sections: { label: string; icon: PocketIconName; href?: string; section?: "home" | "expense" }[] = [
  { label: "Мой карман", icon: "home", href: "/", section: "home" },
  { label: "Планы", icon: "calendar" },
  { label: "Записать", icon: "plus", href: "/expenses/new", section: "expense" },
  { label: "История", icon: "clock" },
  { label: "Счета", icon: "wallet" },
];

export function PocketNavigation({ currentSection }: { currentSection: "home" | "expense" }) {
  return (
    <nav className="pocket-nav" aria-label="Нижняя навигация">
      {sections.map(({ label, icon, href, section }) => {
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
