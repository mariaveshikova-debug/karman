import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { PocketNavigation, type PocketSection } from "@/components/pocket-navigation";
import { PocketIcon } from "@/components/pocket-icon";

interface PocketShellProps {
  title: string;
  children: ReactNode;
  currentSection?: PocketSection;
  showNavigation?: boolean;
  showProfile?: boolean;
  backHref?: string;
  budgetPlanning?: boolean;
  showWordmark?: boolean;
  headerAction?: ReactNode;
}

export function PocketShell({
  title, children, currentSection = "home", showNavigation = true, showProfile = false, backHref, budgetPlanning,
  showWordmark = true, headerAction,
}: PocketShellProps) {
  return (
    <div className="pocket-shell">
      <main className="pocket-main">
        <header className="pocket-header">
          {backHref && (
            <a className="pocket-icon-action self-start" href={backHref} aria-label="Назад">
              <span className="flex rotate-180"><PocketIcon name="chevron" /></span>
            </a>
          )}
          {showProfile && <Image src="/assets/brand/karman.svg" width={48} height={48} alt="" />}
          <div className={showWordmark ? undefined : "min-w-0 flex-1 break-words"}>
            {showWordmark && <p className="pocket-wordmark">Карман</p>}
            <h1>{title}</h1>
          </div>
          {headerAction ?? (showProfile
            ? <Link className="pocket-icon-action pocket-profile-action" href="/profile" aria-label="Мой профиль"><PocketIcon name="gear" /></Link>
            : showWordmark && <Image src="/assets/brand/karman.svg" width={48} height={48} alt="" />)}
        </header>
        {children}
      </main>
      {showNavigation && <PocketNavigation currentSection={currentSection} budgetPlanning={budgetPlanning} />}
    </div>
  );
}
