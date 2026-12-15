"use client";

import { Sparkles, Tag } from "lucide-react";
import type { PromoBanner } from "@/types/database";

interface PromoBannersProps {
  banners: PromoBanner[];
  show: boolean;
}

export function PromoBanners({ banners, show }: PromoBannersProps) {
  if (!show || banners.length === 0) return null;

  return (
    <section
      aria-label="Destaques e promoções"
      className="px-4 pt-3 lg:px-0 lg:pt-0 lg:pb-4"
    >
      <div className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1 lg:grid lg:grid-cols-2 lg:overflow-visible lg:pb-0">
        {banners.map((banner, index) => (
          <div
            key={banner.id}
            className="min-w-[82%] snap-start rounded-2xl p-3.5 shadow-xs lg:min-w-0"
            style={
              index === 0
                ? {
                    backgroundColor: "var(--brand-primary)",
                    color: "var(--brand-primary-foreground)",
                  }
                : {
                    backgroundColor: "var(--brand-secondary)",
                    color: "var(--brand-secondary-foreground)",
                  }
            }
          >
            {banner.badge ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-black/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide">
                {banner.highlight ? (
                  <Tag className="h-3 w-3" />
                ) : (
                  <Sparkles className="h-3 w-3" />
                )}
                {banner.badge}
              </span>
            ) : null}
            <p className="mt-2 text-sm font-extrabold leading-snug">
              {banner.title}
            </p>
            <p className="mt-0.5 text-xs opacity-90">{banner.subtitle}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
