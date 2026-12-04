import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: [
        "display",
        "title",
        "body",
        "caption",
        "pocket-amount",
        "pocket-page",
        "pocket-heading",
        "pocket-label",
        "pocket-small",
        "pocket-nav",
      ],
      radius: ["control", "card", "action", "shell", "round"],
      spacing: [
        (value: string) => /^ui-\d+$/.test(value),
        "field-inset",
        "control-sm",
        "control-md",
        "control-lg",
      ],
    },
  },
});

export function cn(...values: ClassValue[]) {
  return twMerge(clsx(values));
}
