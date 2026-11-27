"use client";

import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils/cn";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium transition-all active:scale-[0.99] disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] focus-visible:ring-offset-1 cursor-pointer select-none",
  {
    variants: {
      variant: {
        brand:
          "bg-[var(--brand-primary)] text-[var(--brand-primary-foreground)] shadow-xs hover:opacity-90",
        default: "bg-gray-800 text-white hover:bg-gray-700",
        outline:
          "border border-black/12 bg-white text-gray-700 hover:bg-gray-50",
        secondary:
          "bg-[var(--brand-secondary)] text-[var(--brand-secondary-foreground)] hover:opacity-90",
        ghost: "bg-transparent text-gray-700 hover:bg-gray-100",
        destructive: "bg-red-600 text-white hover:bg-red-700",
      },
      size: {
        default: "min-h-[44px] px-4 py-2",
        sm: "min-h-[38px] px-3 py-1.5 text-xs",
        lg: "min-h-[48px] px-4 py-3 text-base",
        icon: "h-11 w-11 p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";
