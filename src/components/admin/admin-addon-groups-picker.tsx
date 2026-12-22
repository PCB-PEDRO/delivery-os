"use client";

import * as React from "react";
import { Check, Minus, Plus, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  getAddonOptionMaxSelectable,
  isSplitPricingGroup,
  normalizeAddonGroupPricingRule,
  toggleSplitAddonOption,
  updateAddonSelectionQuantity,
  type AddonSelectionsMap,
  type AddonValidationResult,
} from "@/lib/domain/addons";
import { formatBRL } from "@/lib/utils/currency";
import type { AddonGroupWithItems, AddonItem } from "@/types/database";

interface AdminAddonGroupsPickerProps {
  groups: AddonGroupWithItems[];
  selections: AddonSelectionsMap;
  validation: AddonValidationResult | null;
  onChange: (next: AddonSelectionsMap) => void;
  enforceStockCap?: boolean;
  touchSize?: "sm" | "md";
  productBasePrice?: number;
}

function getRuleLabel(group: AddonGroupWithItems): string {
  if (group.min_select === 1 && group.max_select === 1) {
    return "Obrigatório • Escolha 1 opção";
  }
  if (group.min_select > 0 && group.min_select === group.max_select) {
    return `Obrigatório • Escolha ${group.min_select}`;
  }
  if (group.min_select > 0 && group.max_select > 0) {
    return `Obrigatório (mín. ${group.min_select}, máx. ${group.max_select})`;
  }
  if (group.min_select > 0) {
    return `Obrigatório (mín. ${group.min_select})`;
  }
  return group.max_select > 0
    ? `Opcional (máx. ${group.max_select})`
    : "Opcional";
}

export function AdminAddonGroupsPicker({
  groups,
  selections,
  validation,
  onChange,
  enforceStockCap = false,
  touchSize = "sm",
  productBasePrice,
}: AdminAddonGroupsPickerProps) {
  const [groupSearches, setGroupSearches] = React.useState<Record<string, string>>({});
  const [openSearchGroupIds, setOpenSearchGroupIds] = React.useState<Record<string, boolean>>({});

  const handleSelectSingle = (group: AddonGroupWithItems, item: AddonItem) => {
    onChange(
      updateAddonSelectionQuantity(selections, group, item, 1, {
        enforceStockCap,
      })
    );
  };

  const handleToggleSplit = (group: AddonGroupWithItems, item: AddonItem) => {
    onChange(
      toggleSplitAddonOption(selections, group, item, {
        enforceStockCap,
      })
    );
  };

  const handleAdjustQuantity = (
    group: AddonGroupWithItems,
    item: AddonItem,
    delta: 1 | -1
  ) => {
    onChange(
      updateAddonSelectionQuantity(selections, group, item, delta, {
        enforceStockCap,
      })
    );
  };

  const btnSizeClass = touchSize === "md" ? "h-9 w-9" : "h-7 w-7";
  const rowMinHeightClass = touchSize === "md" ? "min-h-[48px]" : "min-h-[40px]";

  return (
    <div className="space-y-3">
      {groups.map((group) => {
        if (group.items.length === 0) return null;
        const status = validation?.groupStatus[group.id];
        const selectedCount = status?.selectedCount ?? 0;
        const targetCount =
          group.max_select > 0 ? group.max_select : group.min_select;
        const rule = normalizeAddonGroupPricingRule(group.pricing_rule);
        const isSplit = isSplitPricingGroup(group);
        const showAbsolutePrice =
          isSplit || (productBasePrice !== undefined && Number(productBasePrice) === 0);
        const canSearch = group.items.length >= 6;
        const isSearchOpen = Boolean(openSearchGroupIds[group.id]);
        const query = (groupSearches[group.id] ?? "").trim().toLowerCase();
        const visibleItems =
          canSearch && query
            ? group.items.filter(
                (it) =>
                  it.name.toLowerCase().includes(query) ||
                  (it.description ?? "").toLowerCase().includes(query)
              )
            : group.items;

        return (
          <div
            key={group.id}
            className="rounded-lg border border-black/10 p-3 space-y-2"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-gray-900">{group.name}</p>
                <p className="text-[11px] text-gray-500">
                  {getRuleLabel(group)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {canSearch ? (
                  <button
                    type="button"
                    aria-label={`Buscar em ${group.name}`}
                    onClick={() =>
                      setOpenSearchGroupIds((prev) => ({
                        ...prev,
                        [group.id]: !prev[group.id],
                      }))
                    }
                    className="flex h-7 w-7 items-center justify-center rounded-full border border-black/10 bg-white text-gray-600 hover:bg-gray-100 cursor-pointer"
                  >
                    <Search className="h-3.5 w-3.5" />
                  </button>
                ) : null}
                {group.max_select > 1 || targetCount > 1 ? (
                  <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-700">
                    {group.max_select > 0
                      ? `${selectedCount} / ${group.max_select}`
                      : `${selectedCount}`}
                  </span>
                ) : null}
                {group.min_select > 0 ? (
                  <Badge variant={status?.isSatisfied ? "success" : "danger"}>
                    {status?.isSatisfied ? "OK" : "Obrigatório"}
                  </Badge>
                ) : null}
              </div>
            </div>

            {rule === "AVERAGE" ? (
              <p className="rounded bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900 border border-amber-200/70">
                O valor final será a média dos preços das opções escolhidas
              </p>
            ) : rule === "HIGHEST" ? (
              <p className="rounded bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900 border border-amber-200/70">
                Será cobrado o maior valor entre as opções escolhidas
              </p>
            ) : null}

            {canSearch && isSearchOpen ? (
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={groupSearches[group.id] ?? ""}
                  onChange={(e) =>
                    setGroupSearches((prev) => ({
                      ...prev,
                      [group.id]: e.target.value,
                    }))
                  }
                  placeholder="Buscar sabor ou ingrediente..."
                  className="h-8 w-full rounded-md border border-black/15 bg-white pl-8 pr-7 text-xs text-gray-800 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-zinc-300"
                />
                {groupSearches[group.id] ? (
                  <button
                    type="button"
                    aria-label="Limpar busca do grupo"
                    onClick={() =>
                      setGroupSearches((prev) => ({
                        ...prev,
                        [group.id]: "",
                      }))
                    }
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
            ) : null}

            <div className="space-y-1.5">
              {visibleItems.length === 0 ? (
                <p className="py-2 text-center text-[11px] text-gray-500">
                  Nenhuma opção encontrada.
                </p>
              ) : null}

              {visibleItems.map((item) => {
                const itemQty = selections[group.id]?.[item.id] ?? 0;
                const isSelected = itemQty > 0;
                const isSingle = group.max_select === 1;
                const priceLabel =
                  item.price > 0
                    ? showAbsolutePrice
                      ? formatBRL(item.price)
                      : `+ ${formatBRL(item.price)}`
                    : isSplit
                      ? formatBRL(0)
                      : "Grátis";

                if (isSingle) {
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectSingle(group, item)}
                      className={`flex ${rowMinHeightClass} w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-xs cursor-pointer ${
                        isSelected
                          ? "border-zinc-900 bg-zinc-900/5 font-semibold text-gray-900"
                          : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                      }`}
                    >
                      <span className="flex min-w-0 items-start gap-2">
                        <span
                          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                            isSelected
                              ? "border-zinc-900 bg-zinc-900 text-white"
                              : "border-gray-300"
                          }`}
                        >
                          {isSelected ? (
                            <span className="h-1.5 w-1.5 rounded-full bg-white" />
                          ) : null}
                        </span>
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span>{item.name}</span>
                            {item.is_featured ? (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-800">
                                MAIS PEDIDO
                              </span>
                            ) : null}
                            {item.in_stock === false ? (
                              <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                                Esgotado (0)
                              </span>
                            ) : null}
                          </span>
                          {item.description ? (
                            <span className="block text-[11px] font-normal text-gray-500">
                              {item.description}
                            </span>
                          ) : null}
                        </span>
                      </span>
                      <span className="shrink-0">{priceLabel}</span>
                    </button>
                  );
                }

                if (isSplit) {
                  const atMax =
                    group.max_select > 0 && selectedCount >= group.max_select;
                  const maxAllowedSplit = getAddonOptionMaxSelectable({
                    group,
                    item,
                    currentItemQty: itemQty,
                    currentGroupTotal: selectedCount,
                    enforceStockCap,
                  });
                  const disabledSplit =
                    !isSelected && (atMax || maxAllowedSplit < 1);
                  const fractionLabel =
                    isSelected && selectedCount >= 2
                      ? `1/${selectedCount}`
                      : null;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={disabledSplit}
                      onClick={() => handleToggleSplit(group, item)}
                      className={`flex ${rowMinHeightClass} w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-xs cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 ${
                        isSelected
                          ? "border-zinc-900 bg-zinc-900/5 font-semibold text-gray-900"
                          : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                      }`}
                    >
                      <span className="flex min-w-0 items-start gap-2">
                        <span
                          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                            isSelected
                              ? "border-zinc-900 bg-zinc-900 text-white"
                              : "border-gray-300"
                          }`}
                        >
                          {isSelected ? <Check className="h-3 w-3" /> : null}
                        </span>
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-1.5">
                            {fractionLabel ? (
                              <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-[9px] font-bold text-white">
                                {fractionLabel}
                              </span>
                            ) : null}
                            <span>{item.name}</span>
                            {item.is_featured ? (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-800">
                                MAIS PEDIDO
                              </span>
                            ) : null}
                            {item.in_stock === false ? (
                              <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                                Esgotado (0)
                              </span>
                            ) : null}
                          </span>
                          {item.description ? (
                            <span className="block text-[11px] font-normal text-gray-500">
                              {item.description}
                            </span>
                          ) : null}
                        </span>
                      </span>
                      <span className="shrink-0">{priceLabel}</span>
                    </button>
                  );
                }

                const maxAllowed = getAddonOptionMaxSelectable({
                  group,
                  item,
                  currentItemQty: itemQty,
                  currentGroupTotal: selectedCount,
                  enforceStockCap,
                });
                const canIncrement = itemQty < maxAllowed;

                return (
                  <div
                    key={item.id}
                    className={`flex ${rowMinHeightClass} w-full items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-xs ${
                      isSelected
                        ? "border-zinc-900 bg-zinc-900/5 text-gray-900"
                        : "border-gray-200 bg-white text-gray-700"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={isSelected ? "font-semibold" : ""}>
                          {item.name}
                        </span>
                        {item.is_featured ? (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-800">
                            MAIS PEDIDO
                          </span>
                        ) : null}
                        {item.in_stock === false ? (
                          <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                            Esgotado (0)
                          </span>
                        ) : item.has_stock_tracking &&
                          item.available_units !== null &&
                          item.available_units !== undefined ? (
                          <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-600">
                            Disp: {item.available_units}
                          </span>
                        ) : null}
                      </div>
                      {item.description ? (
                        <p className="text-[11px] text-gray-500">
                          {item.description}
                        </p>
                      ) : null}
                      <p className="text-[11px] text-gray-500">
                        {item.price > 0
                          ? `${priceLabel} cada`
                          : "Grátis"}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={itemQty <= 0}
                        onClick={() => handleAdjustQuantity(group, item, -1)}
                        aria-label={`Diminuir ${item.name}`}
                        className={`flex ${btnSizeClass} items-center justify-center rounded border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer`}
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span
                        data-testid={`addon-qty-${item.id}`}
                        className="w-6 text-center text-xs font-bold tabular-nums"
                      >
                        {itemQty}
                      </span>
                      <button
                        type="button"
                        disabled={!canIncrement}
                        onClick={() => handleAdjustQuantity(group, item, 1)}
                        aria-label={`Aumentar ${item.name}`}
                        className={`flex ${btnSizeClass} items-center justify-center rounded border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
