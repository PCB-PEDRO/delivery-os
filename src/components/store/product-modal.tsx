"use client";

import * as React from "react";
import Image from "next/image";
import { AlertCircle, Check, Minus, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheetModal } from "@/components/ui/modal-sheet";
import { Textarea } from "@/components/ui/textarea";
import {
  calculateItemPrice,
  validateAddonSelections,
  type AddonSelectionsMap,
} from "@/lib/domain/addons";
import { useCartStore } from "@/lib/store/cart-store";
import { formatBRL } from "@/lib/utils/currency";
import type {
  AddonGroupWithItems,
  ProductWithAddons,
  SelectedAddon,
} from "@/types/database";

interface ProductModalProps {
  product: ProductWithAddons | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function getGroupRuleLabel(group: AddonGroupWithItems): string {
  if (group.min_select === 1 && group.max_select === 1) {
    return "Escolha 1 opção";
  }
  if (group.min_select > 0 && group.min_select === group.max_select) {
    return `Escolha ${group.min_select} opções`;
  }
  if (group.min_select > 0) {
    return `Escolha de ${group.min_select} a ${group.max_select} opções`;
  }
  return `Escolha até ${group.max_select} ${
    group.max_select === 1 ? "opção" : "opções"
  }`;
}

export function ProductModal({
  product,
  open,
  onOpenChange,
}: ProductModalProps) {
  const addItem = useCartStore((state) => state.addItem);

  const [selections, setSelections] = React.useState<AddonSelectionsMap>({});
  const [notes, setNotes] = React.useState("");
  const [quantity, setQuantity] = React.useState(1);

  React.useEffect(() => {
    if (open && product) {
      setSelections({});
      setNotes("");
      setQuantity(1);
    }
  }, [open, product]);

  if (!product) {
    return null;
  }

  const validation = validateAddonSelections(product.addon_groups, selections);

  const selectedAddonsList: SelectedAddon[] = [];
  for (const group of product.addon_groups) {
    const groupSelections = selections[group.id] ?? {};
    for (const item of group.items) {
      const itemQty = groupSelections[item.id] ?? 0;
      if (itemQty > 0) {
        selectedAddonsList.push({
          group_id: group.id,
          group_name: group.name,
          item_id: item.id,
          item_name: item.name,
          price: item.price,
          quantity: itemQty,
        });
      }
    }
  }

  const { unitPrice, totalPrice } = calculateItemPrice({
    basePrice: product.base_price,
    selectedAddons: selectedAddonsList,
    quantity,
  });

  const handleToggleOption = (
    group: AddonGroupWithItems,
    itemId: string
  ) => {
    setSelections((prev) => {
      const currentGroup = prev[group.id] ?? {};

      if (group.max_select === 1) {
        const alreadySelected = (currentGroup[itemId] ?? 0) > 0;
        if (alreadySelected && group.min_select === 0) {
          return { ...prev, [group.id]: {} };
        }
        return { ...prev, [group.id]: { [itemId]: 1 } };
      }

      const isSelected = (currentGroup[itemId] ?? 0) > 0;
      const currentCount = Object.values(currentGroup).reduce(
        (sum, q) => sum + (q > 0 ? q : 0),
        0
      );

      if (isSelected) {
        const nextGroup = { ...currentGroup };
        delete nextGroup[itemId];
        return { ...prev, [group.id]: nextGroup };
      }

      if (group.max_select > 0 && currentCount >= group.max_select) {
        return prev;
      }

      return {
        ...prev,
        [group.id]: {
          ...currentGroup,
          [itemId]: 1,
        },
      };
    });
  };

  const handleAddToCart = () => {
    if (!validation.isValid) return;

    addItem({
      product_id: product.id,
      product_name: product.name,
      product_image: product.image_url,
      base_price: product.base_price,
      quantity,
      selected_addons: selectedAddonsList,
      unit_price: unitPrice,
      notes,
    });
    onOpenChange(false);
  };

  const hasImage = Boolean(product.image_url);

  return (
    <BottomSheetModal
      open={open}
      onOpenChange={onOpenChange}
      title={product.name}
      description={product.description}
      hideDefaultClose
      className={
        hasImage
          ? "max-h-[90dvh] md:max-w-3xl"
          : "max-h-[90dvh] md:max-w-xl"
      }
    >
      <div
        className={
          hasImage
            ? "flex min-h-0 flex-1 flex-col md:grid md:max-h-[85dvh] md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"
            : "flex min-h-0 flex-1 flex-col md:max-h-[85dvh]"
        }
      >
        {/* Desktop Left Column: Product Hero Image */}
        {hasImage ? (
          <div
            style={{
              backgroundColor: "var(--brand-surface-muted, #f3f4f6)",
              borderColor: "var(--brand-border, rgba(0,0,0,0.08))",
            }}
            className="hidden items-center justify-center border-r p-6 md:flex"
          >
            <div className="relative aspect-square w-full max-w-[280px] overflow-hidden rounded-xl">
              <Image
                src={product.image_url}
                alt={product.name}
                fill
                className="object-contain object-center"
              />
            </div>
          </div>
        ) : null}

        {/* Right Column (or Full Column on mobile / no image) */}
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Sticky Top Header */}
          <div
            style={{
              backgroundColor: "var(--brand-surface, #ffffff)",
              borderColor: "var(--brand-border, rgba(0,0,0,0.12))",
              color: "var(--brand-text, #1f2937)",
            }}
            className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b px-4 py-3 shadow-xs"
          >
            <h2 className="truncate text-base font-medium">{product.name}</h2>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label="Fechar produto"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full opacity-75 transition hover:opacity-100 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div
            style={{
              backgroundColor: "var(--brand-surface, #ffffff)",
              color: "var(--brand-text, #1f2937)",
            }}
            className="flex-1 overflow-y-auto"
          >
            {/* Mobile Hero Image */}
            {hasImage ? (
              <div
                className="relative h-52 w-full md:hidden"
                style={{
                  backgroundColor: "var(--brand-surface-muted, #f3f4f6)",
                }}
              >
                <Image
                  src={product.image_url}
                  alt={product.name}
                  fill
                  className="object-contain object-center"
                />
              </div>
            ) : null}

            {/* Product Summary */}
            <div className="px-4 py-4">
              <h3 className="text-lg font-semibold">{product.name}</h3>
              {product.description ? (
                <p className="mt-1.5 text-sm font-light leading-relaxed opacity-75">
                  {product.description}
                </p>
              ) : null}
              <p className="mt-2.5 text-base font-semibold">
                {formatBRL(product.base_price)}
              </p>
            </div>

            {/* Addon Groups */}
            <div>
              {product.addon_groups.map((group) => {
                const status = validation.groupStatus[group.id];
                const isRequired = group.min_select > 0;
                const isGroupSatisfied = status?.isSatisfied ?? false;
                const selectedCount = status?.selectedCount ?? 0;
                const targetCount =
                  group.max_select > 0 ? group.max_select : group.min_select;

                return (
                  <section key={group.id}>
                    <div
                      style={{
                        backgroundColor: "var(--brand-surface-muted, #f3f4f6)",
                        borderColor: "var(--brand-border, rgba(0,0,0,0.08))",
                        color: "var(--brand-text, #1f2937)",
                      }}
                      className="sticky top-0 z-10 flex items-center justify-between gap-2 border-y px-4 py-3.5"
                    >
                      <div>
                        <h4 className="text-sm font-medium leading-5">
                          {group.name}
                        </h4>
                        <p className="text-xs font-light leading-4 opacity-80">
                          {getGroupRuleLabel(group)}
                        </p>
                      </div>

                      <div className="flex items-center gap-1">
                        {targetCount > 0 ? (
                          <span
                            style={
                              isRequired && isGroupSatisfied
                                ? undefined
                                : {
                                    backgroundColor: "var(--brand-secondary)",
                                    color: "var(--brand-secondary-foreground)",
                                  }
                            }
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold leading-3 ${
                              isRequired && isGroupSatisfied
                                ? "bg-green-600 text-white"
                                : ""
                            }`}
                          >
                            {selectedCount} / {targetCount}
                          </span>
                        ) : null}

                        {isRequired && !isGroupSatisfied ? (
                          <span
                            style={{
                              backgroundColor: "var(--brand-secondary)",
                              color: "var(--brand-secondary-foreground)",
                            }}
                            className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase leading-3"
                          >
                            OBRIGATÓRIO
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div
                      style={{
                        borderColor: "var(--brand-border, rgba(0,0,0,0.08))",
                      }}
                      className="divide-y"
                    >
                      {group.items.map((item) => {
                        const isChecked =
                          (selections[group.id]?.[item.id] ?? 0) > 0;
                        const limitReached =
                          group.max_select > 1 &&
                          !isChecked &&
                          selectedCount >= group.max_select;

                        return (
                          <button
                            key={item.id}
                            type="button"
                            disabled={limitReached}
                            onClick={() => handleToggleOption(group, item.id)}
                            aria-pressed={isChecked}
                            className="flex min-h-[54px] w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-black/[0.03] cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-normal leading-5">
                                {item.name}
                              </p>
                              {item.price > 0 ? (
                                <p className="mt-0.5 text-xs font-medium leading-4 opacity-80">
                                  + {formatBRL(item.price)}
                                </p>
                              ) : null}
                            </div>

                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center border-2 transition ${
                                group.max_select === 1
                                  ? "rounded-full"
                                  : "rounded"
                              } ${
                                isChecked
                                  ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-foreground)]"
                                  : "border-gray-400 bg-transparent"
                              }`}
                            >
                              {isChecked ? (
                                group.max_select === 1 ? (
                                  <span className="h-2 w-2 rounded-full bg-current" />
                                ) : (
                                  <Check className="h-3.5 w-3.5" />
                                )
                              ) : null}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>

            {/* Notes */}
            <div
              style={{
                borderColor: "var(--brand-border, rgba(0,0,0,0.08))",
              }}
              className="border-t px-4 py-4"
            >
              <div className="mb-2 flex items-center justify-between">
                <label htmlFor="product-notes" className="text-sm font-medium">
                  Alguma observação?
                </label>
                <span className="text-xs font-light opacity-65">
                  {notes.length} / 140
                </span>
              </div>
              <Textarea
                id="product-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex: Sem cebola, molho à parte, bem passado..."
                maxLength={140}
                style={{
                  backgroundColor: "var(--brand-surface-muted, #f3f4f6)",
                  borderColor: "var(--brand-border, rgba(0,0,0,0.12))",
                  color: "var(--brand-text, #1f2937)",
                }}
                className="min-h-[64px] resize-none rounded-md text-base"
              />
            </div>
          </div>

          {/* Sticky Add Footer */}
          <div
            style={{
              backgroundColor: "var(--brand-surface, #ffffff)",
              borderColor: "var(--brand-border, rgba(0,0,0,0.1))",
              color: "var(--brand-text, #1f2937)",
            }}
            className="border-t px-4 py-3 shadow-[0_-4px_12px_rgba(0,0,0,0.05)]"
          >
            {!validation.isValid ? (
              <div
                style={{
                  backgroundColor: "var(--brand-surface-muted, #f3f4f6)",
                }}
                className="mb-2 flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[var(--brand-primary)]" />
                <span>
                  Selecione{" "}
                  {validation.missingRequiredGroupsCount === 1
                    ? "1 grupo obrigatório"
                    : `${validation.missingRequiredGroupsCount} grupos obrigatórios`}{" "}
                  para continuar.
                </span>
              </div>
            ) : null}

            <div className="flex items-center justify-between gap-3">
              <div
                style={{
                  backgroundColor: "var(--brand-surface-muted, #f3f4f6)",
                }}
                className="flex min-h-[44px] items-center gap-3 rounded-md px-2 py-1 text-sm"
              >
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  disabled={quantity <= 1}
                  aria-label="Diminuir quantidade"
                  className="flex h-8 w-8 items-center justify-center rounded transition hover:bg-black/10 disabled:opacity-35 cursor-pointer"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span
                  data-testid="modal-quantity"
                  className="w-5 text-center text-sm font-medium"
                >
                  {quantity}
                </span>
                <button
                  type="button"
                  onClick={() => setQuantity((q) => q + 1)}
                  aria-label="Aumentar quantidade"
                  className="flex h-8 w-8 items-center justify-center rounded transition hover:bg-black/10 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              <Button
                type="button"
                variant="brand"
                disabled={!validation.isValid}
                onClick={handleAddToCart}
                data-testid="add-to-cart-btn"
                className="h-11 flex-1 justify-between rounded-md px-3.5 text-sm font-medium"
              >
                <span>Adicionar</span>
                <span>{formatBRL(totalPrice)}</span>
              </Button>
            </div>
          </div>
        </div>
      </div>
    </BottomSheetModal>
  );
}
