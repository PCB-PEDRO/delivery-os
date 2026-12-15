"use client";

import { ShoppingBag } from "lucide-react";
import { useCartStore } from "@/lib/store/cart-store";
import { formatBRL } from "@/lib/utils/currency";

interface CartBarProps {
  onOpenCart: () => void;
}

export function CartBar({ onOpenCart }: CartBarProps) {
  const items = useCartStore((state) => state.items);
  const hasHydrated = useCartStore((state) => state._hasHydrated);

  if (!hasHydrated || items.length === 0) {
    return null;
  }

  const totalCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = items.reduce((sum, item) => sum + item.total_price, 0);

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-[430px] lg:hidden">
      <button
        type="button"
        onClick={onOpenCart}
        data-testid="open-cart-bar"
        className="flex h-14 w-full items-center justify-between px-4 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.1)] transition hover:opacity-95 active:scale-[0.995] cursor-pointer"
        style={{
          backgroundColor: "var(--brand-primary)",
          color: "var(--brand-primary-foreground)",
        }}
      >
        <div className="relative flex items-center">
          <ShoppingBag className="h-5 w-5" />
          <span
            className="ml-1.5 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs font-medium"
            style={{
              backgroundColor: "var(--brand-primary-foreground)",
              color: "var(--brand-primary)",
            }}
          >
            {totalCount}
          </span>
        </div>

        <span className="text-base font-medium">Ver sacola</span>

        <span className="text-base font-medium">{formatBRL(subtotal)}</span>
      </button>
    </div>
  );
}
