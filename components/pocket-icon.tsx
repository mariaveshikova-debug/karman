import type { CSSProperties } from "react";

export type PocketIconName =
  | "bulb"
  | "calendar"
  | "cart"
  | "check"
  | "chevron"
  | "clock"
  | "gift"
  | "gear"
  | "home"
  | "info"
  | "piggy"
  | "pencil"
  | "plane"
  | "plus"
  | "trash"
  | "wallet";

export function PocketIcon({ name }: { name: PocketIconName }) {
  const style = { "--pocket-icon": `url(/assets/icons/${name}.svg)` } as CSSProperties;
  return <span className="pocket-icon" aria-hidden="true" style={style} />;
}
