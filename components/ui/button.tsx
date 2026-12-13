import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
// shadcn/ui-style Button on Radix Slot (asChild). MIT, see THIRD_PARTY.md.
export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-ui-8 rounded-control px-ui-16 py-ui-8 text-body font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50 disabled:pointer-events-none",
  {
    variants: {
      variant: {
        default:
          "rounded-action bg-accent text-button-ink not-disabled:hover:bg-accent-pressed not-disabled:active:bg-accent-pressed disabled:bg-button-disabled disabled:text-on-button-disabled disabled:opacity-100",
        outline: "border border-line bg-surface text-ink hover:bg-muted",
        secondary: "rounded-action bg-ui-secondary text-ink not-disabled:hover:bg-muted",
        ghost: "text-ink hover:bg-muted",
        destructive: "bg-danger text-on-primary",
        preview: "text-secondary font-normal disabled:opacity-100",
      },
      size: {
        default: "min-h-control-md",
        sm: "min-h-control-sm px-ui-12",
        lg: "min-h-control-lg px-ui-24",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);
export interface ButtonProps
  extends
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  ref?: React.Ref<HTMLButtonElement>;
}
export function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}
