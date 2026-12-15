"use client";

import Image from "next/image";
import { formatBRL } from "@/lib/utils/currency";
import type { ProductWithAddons } from "@/types/database";

interface FeaturedSectionProps {
  products: ProductWithAddons[];
  show: boolean;
  onSelectProduct: (product: ProductWithAddons) => void;
}

export function FeaturedSection({
  products,
  show,
  onSelectProduct,
}: FeaturedSectionProps) {
  const featured = products.filter((p) => p.is_featured);
  if (!show || featured.length === 0) return null;

  return (
    <section aria-label="Destaques" className="pt-4">
      <div className="mb-2.5 px-3">
        <h2 className="text-xl font-semibold leading-7 text-[var(--brand-text)]">
          Destaques
        </h2>
      </div>

      <div className="no-scrollbar flex snap-x snap-mandatory gap-2 overflow-x-auto px-3 pb-1">
        {featured.map((product) => (
          <button
            key={product.id}
            type="button"
            onClick={() => onSelectProduct(product)}
            className="flex w-44 shrink-0 snap-start flex-col rounded-lg border border-black/[0.06] bg-white p-2 text-left shadow-xs transition active:scale-[0.99] cursor-pointer"
          >
            <div className="relative h-36 w-full overflow-hidden rounded-lg bg-gray-100">
              {product.image_url ? (
                <Image
                  src={product.image_url}
                  alt={product.name}
                  fill
                  className="object-cover object-center"
                />
              ) : null}
              <span
                className="absolute left-2 top-2 rounded px-1.5 py-0.5 text-[10px] font-medium shadow-xs"
                style={{
                  backgroundColor: "var(--brand-primary)",
                  color: "var(--brand-primary-foreground)",
                }}
              >
                Mais Pedido
              </span>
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
        ))}
      </div>
    </section>
  );
}
