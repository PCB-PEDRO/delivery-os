"use client";

import * as React from "react";
import { Download, Loader2, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BottomSheetModal } from "@/components/ui/modal-sheet";
import type {
  ApplyAddonGroupConflictStrategy,
  ApplyAddonGroupSummary,
} from "@/lib/domain/addon-group-replication";
import type { AddonGroup, AddonItem, Category, Product } from "@/types/database";

function normalizeGroupNameKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

interface ImportAddonGroupsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetProduct: Product | null;
  categories: Category[];
  products: Product[];
  addonGroups: AddonGroup[];
  addonItems: AddonItem[];
  onImported: (summaryMessage: string) => Promise<void> | void;
}

export function ImportAddonGroupsModal({
  open,
  onOpenChange,
  targetProduct,
  categories,
  products,
  addonGroups,
  addonItems,
  onImported,
}: ImportAddonGroupsModalProps) {
  const [search, setSearch] = React.useState("");
  const [sourceProductId, setSourceProductId] = React.useState<string>("");
  const [selectedGroupIds, setSelectedGroupIds] = React.useState<string[]>([]);
  const [conflictStrategy, setConflictStrategy] =
    React.useState<ApplyAddonGroupConflictStrategy>("skip");
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (open) {
      setSearch("");
      setSourceProductId("");
      setSelectedGroupIds([]);
      setConflictStrategy("skip");
      setError(null);
    }
  }, [open, targetProduct?.id]);

  const categoryNameById = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) {
      map.set(c.id, c.name);
    }
    return map;
  }, [categories]);

  const groupsCountByProduct = React.useMemo(() => {
    const map = new Map<string, AddonGroup[]>();
    for (const g of addonGroups) {
      const list = map.get(g.product_id) ?? [];
      list.push(g);
      map.set(g.product_id, list);
    }
    return map;
  }, [addonGroups]);

  const itemsCountByGroup = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const item of addonItems) {
      map.set(item.group_id, (map.get(item.group_id) ?? 0) + 1);
    }
    return map;
  }, [addonItems]);

  const targetExistingGroupKeys = React.useMemo(() => {
    const set = new Set<string>();
    if (!targetProduct) return set;
    const list = groupsCountByProduct.get(targetProduct.id) ?? [];
    for (const g of list) {
      set.add(normalizeGroupNameKey(g.name));
    }
    return set;
  }, [targetProduct, groupsCountByProduct]);

  const sourceProducts = React.useMemo(() => {
    if (!targetProduct) return [];
    return products.filter(
      (p) =>
        p.id !== targetProduct.id &&
        (groupsCountByProduct.get(p.id)?.length ?? 0) > 0
    );
  }, [products, targetProduct, groupsCountByProduct]);

  const filteredSourceProducts = React.useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return sourceProducts;
    return sourceProducts.filter((p) => {
      const catName = (categoryNameById.get(p.category_id) ?? "").toLowerCase();
      return p.name.toLowerCase().includes(term) || catName.includes(term);
    });
  }, [sourceProducts, search, categoryNameById]);

  const selectedSourceGroups = React.useMemo(() => {
    if (!sourceProductId) return [];
    return groupsCountByProduct.get(sourceProductId) ?? [];
  }, [sourceProductId, groupsCountByProduct]);

  const handleSelectSourceProduct = (productId: string) => {
    setSourceProductId(productId);
    const groups = groupsCountByProduct.get(productId) ?? [];
    setSelectedGroupIds(groups.map((g) => g.id));
    setError(null);
  };

  const toggleGroup = (groupId: string) => {
    setSelectedGroupIds((prev) =>
      prev.includes(groupId)
        ? prev.filter((id) => id !== groupId)
        : [...prev, groupId]
    );
  };

  const handleImport = async () => {
    if (!targetProduct || selectedGroupIds.length === 0 || saving) return;
    setSaving(true);
    setError(null);
    try {
      let createdTotal = 0;
      let updatedTotal = 0;
      let skippedTotal = 0;

      for (const groupId of selectedGroupIds) {
        const res = await fetch(`/api/admin/addon-groups/${groupId}/apply`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            targetProductIds: [targetProduct.id],
            conflictStrategy,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as ApplyAddonGroupSummary & {
          error?: string;
        };
        if (!res.ok) {
          setError(data.error ?? "Erro ao importar grupo selecionado.");
          return;
        }
        createdTotal += data.createdCount;
        updatedTotal += data.updatedCount;
        skippedTotal += data.skippedCount;
      }

      const parts: string[] = [];
      if (createdTotal > 0) {
        parts.push(
          `${createdTotal} grupo${createdTotal === 1 ? "" : "s"} importado${createdTotal === 1 ? "" : "s"}`
        );
      }
      if (updatedTotal > 0) {
        parts.push(
          `${updatedTotal} substituído${updatedTotal === 1 ? "" : "s"}`
        );
      }
      if (skippedTotal > 0) {
        parts.push(
          `${skippedTotal} pulado${skippedTotal === 1 ? "" : "s"} por já existir${skippedTotal === 1 ? "" : "em"}`
        );
      }

      const summaryMessage =
        parts.length > 0
          ? `${targetProduct.name}: ${parts.join(", ")}.`
          : `Nenhuma alteração realizada em ${targetProduct.name}.`;

      onOpenChange(false);
      await onImported(summaryMessage);
    } catch {
      setError("Erro de conexão ao importar grupos.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheetModal
      open={open}
      onOpenChange={onOpenChange}
      title="Importar grupos de outro produto"
      hideDefaultClose={true}
      className="sm:max-w-2xl max-h-[90dvh]"
    >
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-black/10 px-6 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Download className="h-4 w-4 shrink-0 text-gray-700" />
            <h3 className="truncate text-base font-semibold text-gray-900">
              Importar grupos de outro produto
            </h3>
          </div>
          {targetProduct ? (
            <p className="mt-0.5 text-xs text-gray-500">
              Destino:{" "}
              <strong className="text-gray-700">{targetProduct.name}</strong>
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

        {sourceProducts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-black/15 bg-gray-50 px-4 py-8 text-center text-xs text-gray-500">
            Nenhum outro produto possui grupos de adicionais cadastrados ainda.
          </div>
        ) : (
          <>
            <div className="space-y-2">
              <p className="text-xs font-semibold text-gray-700">
                1. Escolha o produto de origem
              </p>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  placeholder="Buscar produto com grupos..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9"
                />
              </div>

              <div className="max-h-48 overflow-y-auto rounded-xl border border-black/10 bg-white divide-y divide-black/5">
                {filteredSourceProducts.length === 0 ? (
                  <p className="px-4 py-4 text-center text-xs text-gray-500">
                    Nenhum produto encontrado.
                  </p>
                ) : (
                  filteredSourceProducts.map((product) => {
                    const count =
                      groupsCountByProduct.get(product.id)?.length ?? 0;
                    const active = sourceProductId === product.id;
                    const catName =
                      categoryNameById.get(product.category_id) ??
                      "Sem categoria";
                    return (
                      <button
                        key={product.id}
                        type="button"
                        onClick={() => handleSelectSourceProduct(product.id)}
                        className={`flex min-h-[44px] w-full items-center justify-between gap-3 px-4 py-2 text-left transition cursor-pointer ${
                          active
                            ? "bg-zinc-900 text-white"
                            : "hover:bg-gray-50 text-gray-900"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">
                            {product.name}
                          </p>
                          <p
                            className={`text-[11px] ${
                              active ? "text-zinc-300" : "text-gray-500"
                            }`}
                          >
                            {catName}
                          </p>
                        </div>
                        <Badge
                          variant="neutral"
                          className={`shrink-0 text-[10px] ${
                            active ? "bg-white/20 text-white" : ""
                          }`}
                        >
                          {count} {count === 1 ? "grupo" : "grupos"}
                        </Badge>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {selectedSourceGroups.length > 0 ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-gray-700">
                    2. Selecione os grupos para copiar
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedGroupIds(
                        selectedGroupIds.length === selectedSourceGroups.length
                          ? []
                          : selectedSourceGroups.map((g) => g.id)
                      )
                    }
                    className="text-[11px] font-medium text-blue-600 hover:underline cursor-pointer"
                  >
                    {selectedGroupIds.length === selectedSourceGroups.length
                      ? "Desmarcar todos"
                      : "Marcar todos"}
                  </button>
                </div>

                <div className="rounded-xl border border-black/10 bg-white divide-y divide-black/5">
                  {selectedSourceGroups.map((group) => {
                    const checked = selectedGroupIds.includes(group.id);
                    const hasConflict = targetExistingGroupKeys.has(
                      normalizeGroupNameKey(group.name)
                    );
                    const itemCount = itemsCountByGroup.get(group.id) ?? 0;

                    return (
                      <label
                        key={group.id}
                        className="flex min-h-[46px] items-center justify-between gap-3 px-4 py-2.5 cursor-pointer hover:bg-gray-50/70"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleGroup(group.id)}
                            className="h-4 w-4 shrink-0 rounded border-gray-300"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-medium text-gray-900">
                                {group.name}
                              </span>
                              {hasConflict ? (
                                <Badge
                                  variant="neutral"
                                  className="bg-amber-100 text-amber-800 text-[10px]"
                                >
                                  Já existe neste produto
                                </Badge>
                              ) : null}
                            </div>
                            <p className="text-[11px] text-gray-500">
                              {itemCount}{" "}
                              {itemCount === 1 ? "opção" : "opções"} • min:{" "}
                              {group.min_select} / max: {group.max_select}
                            </p>
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>

                <div className="rounded-lg border border-black/10 bg-gray-50/80 p-3 space-y-2">
                  <p className="text-xs font-semibold text-gray-700">
                    Se o produto de destino já tiver um grupo com o mesmo nome:
                  </p>
                  <div className="flex flex-col gap-2 sm:flex-row sm:gap-4">
                    <label className="flex items-center gap-2 text-xs text-gray-700 cursor-pointer">
                      <input
                        type="radio"
                        name="import-conflict-strategy"
                        value="skip"
                        checked={conflictStrategy === "skip"}
                        onChange={() => setConflictStrategy("skip")}
                      />
                      <span>Pular grupos já existentes</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs text-gray-700 cursor-pointer">
                      <input
                        type="radio"
                        name="import-conflict-strategy"
                        value="replace"
                        checked={conflictStrategy === "replace"}
                        onChange={() => setConflictStrategy("replace")}
                      />
                      <span>Substituir grupo existente</span>
                    </label>
                  </div>
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>

      <div className="flex shrink-0 items-center justify-end gap-2 border-t border-black/10 bg-gray-50/70 px-6 py-4">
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
          onClick={handleImport}
          disabled={saving || selectedGroupIds.length === 0}
        >
          {saving ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Importando...
            </>
          ) : (
            `Importar ${selectedGroupIds.length} grupo(s)`
          )}
        </Button>
      </div>
    </BottomSheetModal>
  );
}
