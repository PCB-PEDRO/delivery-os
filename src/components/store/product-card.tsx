"use client";

import Image from "next/image";
import { formatBRL } from "@/lib/utils/currency";
import type { ProductWithAddons } from "@/types/database";

interface ProductCardProps {
  product: ProductWithAddons;
  layoutMode: "list" | "grid";
  onSelect: (product: ProductWithAddons) => void;
}

export function ProductCard({
  product,
  layoutMode,
  onSelect,
}: ProductCardProps) {
  if (layoutMode === "grid") {
    return (
      <button
        type="button"
        onClick={() => onSelect(product)}
        className="flex h-full flex-col overflow-hidden rounded-lg border border-black/[0.06] bg-white p-2 text-left shadow-xs transition hover:bg-gray-50/70 active:scale-[0.99] cursor-pointer"
      >
        <div className="relative h-32 w-full overflow-hidden rounded-lg bg-gray-100">
          {product.image_url ? (
            <Image
              src={product.image_url}
              alt={product.name}
              fill
              className="object-cover object-center"
            />
          ) : null}
          {product.is_featured ? (
            <span
              className="absolute left-1.5 top-1.5 rounded px-1.5 py-0.5 text-[10px] font-medium"
              style={{
                backgroundColor: "var(--brand-primary)",
                color: "var(--brand-primary-foreground)",
              }}
            >
              Mais Pedido
            </span>
          ) : null}
        </div>
        <div className="flex flex-1 flex-col justify-between pt-2">
          <div>
            <h3 className="line-clamp-2 text-base font-medium leading-6 text-gray-700">
              {product.name}
            </h3>
            <p className="mt-1 line-clamp-2 text-sm font-light leading-5 text-gray-500">
              {product.description}
            </p>
          </div>
          <p className="mt-2.5 text-base font-normal leading-6 text-gray-700">
            {formatBRL(product.base_price)}
          </p>
        </div>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onSelect(product)}
      className="flex min-h-28 w-full items-stretch justify-between gap-2 rounded-lg border border-black/[0.06] bg-white p-2 text-left shadow-xs transition hover:bg-gray-50/70 active:scale-[0.995] cursor-pointer"
    >
      <div className="flex min-w-0 flex-1 flex-col justify-between p-1">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="line-clamp-2 text-base font-medium leading-6 text-gray-700">
              {product.name}
            </h3>
            {product.is_featured ? (
              <span
                className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                style={{
                  backgroundColor: "var(--brand-primary-soft)",
                  color: "var(--brand-text)",
                }}
              >
                Mais Pedido
              </span>
            ) : null}
          </div>
          <p className="mt-1.5 line-clamp-3 text-sm font-light leading-5 text-gray-500">
            {product.description}
          </p>
        </div>

        <p className="mt-3 text-base font-normal leading-6 text-gray-700">
          {formatBRL(product.base_price)}
        </p>
      </div>

      {product.image_url ? (
        <div className="relative h-28 w-28 shrink-0 self-center overflow-hidden rounded-lg bg-gray-100">
          <Image
            src={product.image_url}
            alt={product.name}
            fill
            className="object-cover object-center"
          />
        </div>
      ) : null}
    </button>
  );
}
