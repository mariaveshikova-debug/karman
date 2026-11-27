import Link from "next/link";
import { PocketIcon, type PocketIconName } from "@/components/pocket-icon";
import { Button } from "@/components/ui/button";

const futureSections: { label: string; icon: PocketIconName }[] = [
  { label: "Планы", icon: "calendar" },
  { label: "Записать", icon: "plus" },
  { label: "История", icon: "clock" },
  { label: "Счета", icon: "wallet" },
];

export function PocketNavigation() {
  return (
    <nav className="pocket-nav" aria-label="Нижняя навигация">
      <Link href="/" className="pocket-nav-item" aria-current="page">
        <span className="pocket-nav-symbol"><PocketIcon name="home" /></span>
        Мой карман
      </Link>
      {futureSections.map(({ label, icon }) => (
        <Button
          key={icon}
          type="button"
          variant="preview"
          className={icon === "plus" ? "pocket-nav-item pocket-nav-record" : "pocket-nav-item"}
          disabled
        >
          <span className="pocket-nav-symbol"><PocketIcon name={icon} /></span>
          {label}
        </Button>
      ))}
    </nav>
  );
}
