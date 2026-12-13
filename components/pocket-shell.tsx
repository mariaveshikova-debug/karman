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
}

export function PocketShell({
  title, children, currentSection = "home", showNavigation = true, showProfile = false,
}: PocketShellProps) {
  return (
    <div className="pocket-shell">
      <main className="pocket-main">
        <header className="pocket-header">
          {showProfile && <Image src="/assets/brand/karman.svg" width={48} height={48} alt="" />}
          <div>
            <p className="pocket-wordmark">Карман</p>
            <h1>{title}</h1>
          </div>
          {showProfile
            ? <Link className="pocket-icon-action pocket-profile-action" href="/profile" aria-label="Мой профиль"><PocketIcon name="gear" /></Link>
            : <Image src="/assets/brand/karman.svg" width={48} height={48} alt="" />}
        </header>
        {children}
      </main>
      {showNavigation && <PocketNavigation currentSection={currentSection} />}
    </div>
  );
}
