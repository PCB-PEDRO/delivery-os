"use client";

import { Search, X } from "lucide-react";
import type { Category } from "@/types/database";

interface CategoryNavProps {
  categories: Category[];
  activeCategoryId: string;
  onSelectCategory: (categoryId: string) => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
}

export function CategoryNav({
  categories,
  activeCategoryId,
  onSelectCategory,
  searchQuery,
  onSearchChange,
}: CategoryNavProps) {
  return (
    <div
      style={{
        backgroundColor: "var(--brand-surface)",
        borderColor: "var(--brand-border)",
        color: "var(--brand-text)",
      }}
      className="sticky top-0 z-30 border-b shadow-xs lg:top-3 lg:rounded-xl lg:border"
    >
      <div className="px-3 pt-2.5 lg:px-4 lg:pt-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 opacity-50" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Buscar no cardápio..."
            aria-label="Buscar no cardápio"
            style={{
              backgroundColor: "var(--brand-surface-muted)",
              borderColor: "var(--brand-border)",
              color: "var(--brand-text)",
            }}
            className="h-10 w-full rounded-md border pl-9 pr-9 text-sm placeholder:opacity-60 focus:border-[var(--brand-primary)] focus:outline-none"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Limpar busca"
              className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      <nav
        aria-label="Categorias do cardápio"
        className="no-scrollbar flex gap-2 overflow-x-auto px-3 py-2 lg:px-4"
      >
        {categories.map((category) => {
          const isActive = category.id === activeCategoryId;
          return (
            <button
              key={category.id}
              type="button"
              onClick={() => onSelectCategory(category.id)}
              style={
                isActive
                  ? {
                      backgroundColor: "var(--brand-primary)",
                      color: "var(--brand-primary-foreground)",
                    }
                  : {
                      backgroundColor: "var(--brand-surface-muted)",
                      color: "var(--brand-text)",
                    }
              }
              className="min-h-[36px] shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition hover:opacity-90 cursor-pointer"
            >
              {category.name}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
