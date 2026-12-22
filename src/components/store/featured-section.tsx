"use client";

import Image from "next/image";
import { Plus } from "lucide-react";
import { getProductDisplayPrice } from "@/lib/domain/addons";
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
    <section aria-label="Destaques" className="pt-4 lg:pt-5">
      <div className="mb-2.5 flex items-center gap-2 px-3 lg:px-0">
        <span
          className="h-5 w-1.5 rounded-full"
          style={{ backgroundColor: "var(--brand-primary)" }}
        />
        <h2 className="text-xl font-semibold leading-7 text-[var(--brand-text)]">
          Destaques
        </h2>
      </div>

      <div className="no-scrollbar flex snap-x snap-mandatory gap-2 overflow-x-auto px-3 pb-1 lg:grid lg:grid-cols-3 lg:gap-3 lg:overflow-visible lg:px-0 lg:pb-0">
        {featured.map((product) => (
          <button
            key={product.id}
            type="button"
            onClick={() => onSelectProduct(product)}
            style={{
              backgroundColor: "var(--brand-surface)",
              borderColor: "var(--brand-border)",
              color: "var(--brand-text)",
            }}
            className="flex w-44 shrink-0 snap-start flex-col rounded-lg border p-2 text-left shadow-xs transition active:scale-[0.99] cursor-pointer lg:w-full lg:p-3 lg:hover:opacity-95"
          >
            <div
              className="relative h-36 w-full overflow-hidden rounded-lg"
              style={{ backgroundColor: "var(--brand-surface-muted)" }}
            >
              {product.image_url ? (
                <Image
                  src={product.image_url}
                  alt={product.name}
                  fill
                  className="object-cover object-center"
                />
              ) : null}
              <span
                className="absolute left-2 top-2 rounded px-1.5 py-0.5 text-[10px] font-semibold shadow-xs"
                style={{
                  backgroundColor: "var(--brand-secondary)",
                  color: "var(--brand-secondary-foreground)",
                }}
              >
                Mais Pedido
              </span>
            </div>

            <div className="flex flex-1 flex-col justify-between pt-2">
              <div>
                <h3 className="line-clamp-2 text-base font-medium leading-6">
                  {product.name}
                </h3>
                <p className="mt-1 line-clamp-2 text-sm font-light leading-5 opacity-75">
                  {product.description}
                </p>
              </div>
              <div className="mt-2.5 flex items-center justify-between gap-2">
                {(() => {
                  const displayPrice = getProductDisplayPrice(product);
                  return (
                    <p className="text-base font-semibold leading-6">
                      {displayPrice.isStartingFrom ? (
                        <span className="flex flex-col leading-tight">
                          <span className="text-[11px] font-normal opacity-75">
                            A partir de
                          </span>
                          <span>{formatBRL(displayPrice.price)}</span>
                        </span>
                      ) : (
                        formatBRL(displayPrice.price)
                      )}
                    </p>
                  );
                })()}
                <span
                  aria-hidden="true"
                  style={{
                    backgroundColor: "var(--brand-primary)",
                    color: "var(--brand-primary-foreground)",
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-full shadow-xs"
                >
                  <Plus className="h-4 w-4" />
                </span>
              </div>
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
