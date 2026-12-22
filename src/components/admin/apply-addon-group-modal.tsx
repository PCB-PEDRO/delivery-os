"use client";

import * as React from "react";
import { Check, CopyPlus, Loader2, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BottomSheetModal } from "@/components/ui/modal-sheet";
import type {
  ApplyAddonGroupConflictStrategy,
  ApplyAddonGroupSummary,
} from "@/lib/domain/addon-group-replication";
import { formatBRL } from "@/lib/utils/currency";
import type { AddonGroup, Category, Product } from "@/types/database";

function normalizeGroupNameKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

interface ApplyAddonGroupModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sourceGroup: AddonGroup | null;
  sourceProduct: Product | null;
  sourceItemsCount: number;
  categories: Category[];
  products: Product[];
  addonGroups: AddonGroup[];
  onApplied: (summary: ApplyAddonGroupSummary) => Promise<void> | void;
}

export function ApplyAddonGroupModal({
  open,
  onOpenChange,
  sourceGroup,
  sourceProduct,
  sourceItemsCount,
  categories,
  products,
  addonGroups,
  onApplied,
}: ApplyAddonGroupModalProps) {
  const [search, setSearch] = React.useState("");
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [conflictStrategy, setConflictStrategy] =
    React.useState<ApplyAddonGroupConflictStrategy>("skip");
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (open) {
      setSearch("");
      setSelectedIds([]);
      setConflictStrategy("skip");
      setError(null);
    }
  }, [open, sourceGroup?.id]);

  const categoryNameById = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) {
      map.set(c.id, c.name);
    }
    return map;
  }, [categories]);

  const eligibleProducts = React.useMemo(() => {
    if (!sourceProduct) return [];
    return products.filter((p) => p.id !== sourceProduct.id);
  }, [products, sourceProduct]);

  const productsWithSameGroup = React.useMemo(() => {
    const set = new Set<string>();
    if (!sourceGroup) return set;
    const key = normalizeGroupNameKey(sourceGroup.name);
    for (const g of addonGroups) {
      if (normalizeGroupNameKey(g.name) === key) {
        set.add(g.product_id);
      }
    }
    return set;
  }, [addonGroups, sourceGroup]);

  const filteredProducts = React.useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return eligibleProducts;
    return eligibleProducts.filter((p) => {
      const catName = (categoryNameById.get(p.category_id) ?? "").toLowerCase();
      return p.name.toLowerCase().includes(term) || catName.includes(term);
    });
  }, [eligibleProducts, search, categoryNameById]);

  const categoryStats = React.useMemo(() => {
    const byCategory = new Map<string, string[]>();
    for (const p of eligibleProducts) {
      const list = byCategory.get(p.category_id) ?? [];
      list.push(p.id);
      byCategory.set(p.category_id, list);
    }
    const selectedSet = new Set(selectedIds);
    return categories
      .filter((c) => byCategory.has(c.id))
      .map((c) => {
        const ids = byCategory.get(c.id) ?? [];
        const selectedCount = ids.filter((id) => selectedSet.has(id)).length;
        return {
          category: c,
          ids,
          selectedCount,
          allSelected: ids.length > 0 && selectedCount === ids.length,
        };
      });
  }, [categories, eligibleProducts, selectedIds]);

  const selectedSet = React.useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedConflictCount = React.useMemo(
    () => selectedIds.filter((id) => productsWithSameGroup.has(id)).length,
    [selectedIds, productsWithSameGroup]
  );

  const toggleProduct = (productId: string) => {
    setSelectedIds((prev) =>
      prev.includes(productId)
        ? prev.filter((id) => id !== productId)
        : [...prev, productId]
    );
  };

  const toggleCategory = (productIds: string[], allSelected: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        for (const id of productIds) next.delete(id);
      } else {
        for (const id of productIds) next.add(id);
      }
      return Array.from(next);
    });
  };

  const selectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const p of filteredProducts) next.add(p.id);
      return Array.from(next);
    });
  };

  const handleSubmit = async () => {
    if (!sourceGroup || selectedIds.length === 0 || saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/addon-groups/${sourceGroup.id}/apply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetProductIds: selectedIds,
          conflictStrategy,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as ApplyAddonGroupSummary & {
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Erro ao aplicar grupo aos produtos.");
        return;
      }
      onOpenChange(false);
      await onApplied(data);
    } catch {
      setError("Erro de conexão ao aplicar grupo em lote.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheetModal
      open={open}
      onOpenChange={onOpenChange}
      title="Aplicar grupo em outros produtos"
      hideDefaultClose={true}
      className="sm:max-w-2xl max-h-[90dvh]"
    >
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-black/10 px-6 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <CopyPlus className="h-4 w-4 shrink-0 text-gray-700" />
            <h3 className="truncate text-base font-semibold text-gray-900">
              Aplicar em outros produtos
            </h3>
          </div>
          {sourceGroup && sourceProduct ? (
            <p className="mt-0.5 text-xs text-gray-500">
              Copiando{" "}
              <strong className="text-gray-700">{sourceGroup.name}</strong> (
              {sourceItemsCount}{" "}
              {sourceItemsCount === 1 ? "opção" : "opções"} • min{" "}
              {sourceGroup.min_select} / max {sourceGroup.max_select}) de{" "}
              <span className="text-gray-700">{sourceProduct.name}</span>.
            </p>
          ) : null}
        </div>
        <button
          type="button"
          aria-label="Fechar modal"
          onClick={() => onOpenChange(false)}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
        {error ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
            {error}
          </div>
        ) : null}

        {/* Category Quick Selectors */}
        {categoryStats.length > 0 ? (
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              Selecionar toda a categoria
            </p>
            <div className="flex flex-wrap gap-1.5">
              {categoryStats.map(({ category, ids, selectedCount, allSelected }) => (
                <button
                  key={category.id}
                  type="button"
                  onClick={() => toggleCategory(ids, allSelected)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                    allSelected
                      ? "border-zinc-900 bg-zinc-900 text-white"
                      : selectedCount > 0
                        ? "border-zinc-400 bg-zinc-100 text-zinc-900"
                        : "border-black/15 bg-white text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  {allSelected ? <Check className="h-3 w-3" /> : null}
                  <span>{category.name}</span>
                  <span
                    className={`text-[10px] ${
                      allSelected ? "text-zinc-300" : "text-gray-400"
                    }`}
                  >
                    {selectedCount}/{ids.length}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {/* Search & Bulk Actions */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              placeholder="Buscar produto ou categoria..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={selectAllVisible}
              disabled={filteredProducts.length === 0}
            >
              Selecionar visíveis
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSelectedIds([])}
              disabled={selectedIds.length === 0}
            >
              Limpar
            </Button>
          </div>
        </div>

        {/* Conflict Strategy */}
        <div className="rounded-lg border border-black/10 bg-gray-50/80 p-3 space-y-2">
          <p className="text-xs font-semibold text-gray-700">
            Se o produto já tiver um grupo com o mesmo nome
            {selectedConflictCount > 0 ? (
              <span className="ml-1.5 font-normal text-amber-700">
                ({selectedConflictCount} selecionado
                {selectedConflictCount === 1 ? "" : "s"} com conflito)
              </span>
            ) : null}
            :
          </p>
          <div className="flex flex-col gap-2 sm:flex-row sm:gap-4">
            <label className="flex items-center gap-2 text-xs text-gray-700 cursor-pointer">
              <input
                type="radio"
                name="apply-conflict-strategy"
                value="skip"
                checked={conflictStrategy === "skip"}
                onChange={() => setConflictStrategy("skip")}
              />
              <span>Pular produtos que já têm este grupo</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-gray-700 cursor-pointer">
              <input
                type="radio"
                name="apply-conflict-strategy"
                value="replace"
                checked={conflictStrategy === "replace"}
                onChange={() => setConflictStrategy("replace")}
              />
              <span>Substituir grupo existente</span>
            </label>
          </div>
        </div>

        {/* Products Checklist */}
        <div className="rounded-xl border border-black/10 bg-white divide-y divide-black/5">
          {filteredProducts.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-gray-500">
              Nenhum produto encontrado para o filtro atual.
            </p>
          ) : (
            filteredProducts.map((product) => {
              const isSelected = selectedSet.has(product.id);
              const hasConflict = productsWithSameGroup.has(product.id);
              const categoryName =
                categoryNameById.get(product.category_id) ?? "Sem categoria";

              return (
                <label
                  key={product.id}
                  className={`flex min-h-[48px] items-center justify-between gap-3 px-4 py-2.5 transition cursor-pointer ${
                    isSelected ? "bg-zinc-50" : "hover:bg-gray-50/70"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleProduct(product.id)}
                      className="h-4 w-4 shrink-0 rounded border-gray-300"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-medium text-gray-900">
                          {product.name}
                        </span>
                        {hasConflict ? (
                          <Badge
                            variant="neutral"
                            className="bg-amber-100 text-amber-800 text-[10px]"
                          >
                            Já possui este grupo
                          </Badge>
                        ) : null}
                      </div>
                      <p className="text-[11px] text-gray-500">
                        {categoryName} • {formatBRL(product.base_price)}
                      </p>
                    </div>
                  </div>
                </label>
              );
            })
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-between gap-3 border-t border-black/10 bg-gray-50/70 px-6 py-4">
        <span className="text-xs text-gray-500">
          {selectedIds.length}{" "}
          {selectedIds.length === 1
            ? "produto selecionado"
            : "produtos selecionados"}
        </span>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={saving || selectedIds.length === 0}
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Aplicando...
              </>
            ) : (
              `Aplicar em ${selectedIds.length} produto(s)`
            )}
          </Button>
        </div>
      </div>
    </BottomSheetModal>
  );
}
