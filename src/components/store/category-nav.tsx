"use client";

import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils/cn";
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
    <div className="sticky top-0 z-30 border-b border-black/12 bg-white shadow-xs">
      <div className="px-3 pt-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Buscar no cardápio..."
            aria-label="Buscar no cardápio"
            className="h-10 w-full rounded-md border border-black/12 bg-white pl-9 pr-9 text-sm text-gray-700 placeholder:text-gray-400 focus:border-[var(--brand-primary)] focus:outline-none"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Limpar busca"
              className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      <nav
        aria-label="Categorias do cardápio"
        className="no-scrollbar flex gap-4 overflow-x-auto px-3 pt-1"
      >
        {categories.map((category) => {
          const isActive = category.id === activeCategoryId;
          return (
            <button
              key={category.id}
              type="button"
              onClick={() => onSelectCategory(category.id)}
              className={cn(
                "min-h-[40px] shrink-0 border-b-2 px-1 py-2 text-sm font-medium whitespace-nowrap transition cursor-pointer",
                isActive
                  ? "border-[var(--brand-primary)] text-[var(--brand-primary)]"
                  : "border-transparent text-gray-500 hover:text-gray-700"
              )}
            >
              {category.name}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
