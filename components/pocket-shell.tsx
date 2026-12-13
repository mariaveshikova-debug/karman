import type { ReactNode } from "react";
import Image from "next/image";
import { PocketNavigation, type PocketSection } from "@/components/pocket-navigation";

interface PocketShellProps {
  title: string;
  children: ReactNode;
  currentSection?: PocketSection;
}

export function PocketShell({ title, children, currentSection = "home" }: PocketShellProps) {
  return (
    <div className="pocket-shell">
      <main className="pocket-main">
        <header className="pocket-header">
          <div>
            <p className="pocket-wordmark">Карман</p>
            <h1>{title}</h1>
          </div>
          <Image src="/assets/brand/karman.svg" width={48} height={48} alt="" />
        </header>
        {children}
      </main>
      <PocketNavigation currentSection={currentSection} />
    </div>
  );
}
