import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils/cn";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold leading-5 whitespace-nowrap",
  {
    variants: {
      variant: {
        brand:
          "bg-[var(--brand-primary)] text-[var(--brand-primary-foreground)]",
        soft: "bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]",
        secondary:
          "bg-[var(--brand-secondary)] text-[var(--brand-secondary-foreground)]",
        success: "bg-emerald-100 text-emerald-800",
        danger: "bg-rose-100 text-rose-800",
        neutral: "bg-zinc-100 text-zinc-700",
      },
    },
    defaultVariants: {
      variant: "neutral",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}
