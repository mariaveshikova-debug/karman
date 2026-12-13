import type { CSSProperties } from "react";

export type PocketIconName =
  | "bulb"
  | "calendar"
  | "cart"
  | "check"
  | "chevron"
  | "clock"
  | "gift"
  | "home"
  | "piggy"
  | "plane"
  | "plus"
  | "wallet";

export function PocketIcon({ name }: { name: PocketIconName }) {
  const style = { "--pocket-icon": `url(/assets/icons/${name}.svg)` } as CSSProperties;
  return <span className="pocket-icon" aria-hidden="true" style={style} />;
}
