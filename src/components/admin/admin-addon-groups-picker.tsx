"use client";

import { Minus, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  getAddonOptionMaxSelectable,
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
}: AdminAddonGroupsPickerProps) {
  const handleSelectSingle = (group: AddonGroupWithItems, item: AddonItem) => {
    onChange(
      updateAddonSelectionQuantity(selections, group, item, 1, {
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

        return (
          <div
            key={group.id}
            className="rounded-lg border border-black/10 p-3 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-gray-900">{group.name}</p>
                <p className="text-[11px] text-gray-500">
                  {getRuleLabel(group)}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {group.max_select > 1 || targetCount > 1 ? (
                  <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-700">
                    {group.max_select > 0
                      ? `${selectedCount} / ${group.max_select} selecionados`
                      : `${selectedCount} selecionado(s)`}
                  </span>
                ) : null}
                {group.min_select > 0 ? (
                  <Badge variant={status?.isSatisfied ? "success" : "danger"}>
                    {status?.isSatisfied ? "OK" : "Obrigatório"}
                  </Badge>
                ) : null}
              </div>
            </div>

            <div className="space-y-1.5">
              {group.items.map((item) => {
                const itemQty = selections[group.id]?.[item.id] ?? 0;
                const isSelected = itemQty > 0;
                const isSingle = group.max_select === 1;

                if (isSingle) {
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectSingle(group, item)}
                      className={`flex ${rowMinHeightClass} w-full items-center justify-between rounded-md border px-3 py-2 text-xs cursor-pointer ${
                        isSelected
                          ? "border-zinc-900 bg-zinc-900/5 font-semibold text-gray-900"
                          : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <span
                          className={`flex h-4 w-4 items-center justify-center rounded-full border ${
                            isSelected
                              ? "border-zinc-900 bg-zinc-900 text-white"
                              : "border-gray-300"
                          }`}
                        >
                          {isSelected ? (
                            <span className="h-1.5 w-1.5 rounded-full bg-white" />
                          ) : null}
                        </span>
                        <span>{item.name}</span>
                        {item.in_stock === false ? (
                          <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                            Esgotado (0)
                          </span>
                        ) : null}
                      </span>
                      <span>
                        {item.price > 0
                          ? `+ ${formatBRL(item.price)}`
                          : "Grátis"}
                      </span>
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
                      <p className="text-[11px] text-gray-500">
                        {item.price > 0
                          ? `+ ${formatBRL(item.price)} cada`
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
