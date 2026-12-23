"use client";

import * as React from "react";
import Image from "next/image";
import { AlertCircle, Check, Flame, Minus, Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheetModal } from "@/components/ui/modal-sheet";
import { Textarea } from "@/components/ui/textarea";
import {
  calculateItemPrice,
  getAddonOptionMaxSelectable,
  getProductDisplayPrice,
  isSplitPricingGroup,
  normalizeAddonGroupPricingRule,
  toggleSplitAddonOption,
  updateAddonSelectionQuantity,
  validateAddonSelections,
  type AddonSelectionsMap,
} from "@/lib/domain/addons";
import { resolveProductPricing } from "@/lib/domain/nightly-offer";
import { useCartStore } from "@/lib/store/cart-store";
import { formatBRL } from "@/lib/utils/currency";
import type {
  AddonGroupWithItems,
  AddonItem,
  NightlyOfferConfig,
  ProductWithAddons,
  SelectedAddon,
} from "@/types/database";

interface ProductModalProps {
  product: ProductWithAddons | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  nightlyOffer?: NightlyOfferConfig | null;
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
  nightlyOffer,
}: ProductModalProps) {
  const addItem = useCartStore((state) => state.addItem);

  const [selections, setSelections] = React.useState<AddonSelectionsMap>({});
  const [groupSearches, setGroupSearches] = React.useState<Record<string, string>>({});
  const [openSearchGroupIds, setOpenSearchGroupIds] = React.useState<Record<string, boolean>>({});
  const [notes, setNotes] = React.useState("");
  const [quantity, setQuantity] = React.useState(1);

  React.useEffect(() => {
    if (open && product) {
      setSelections({});
      setGroupSearches({});
      setOpenSearchGroupIds({});
      setNotes("");
      setQuantity(1);
    }
  }, [open, product]);

  if (!product) {
    return null;
  }

  const pricing = resolveProductPricing(product, nightlyOffer);
  const displayPrice = getProductDisplayPrice(product);
  const validation = validateAddonSelections(product.addon_groups, selections);

  const selectedAddonsList: SelectedAddon[] = [];
  for (const group of product.addon_groups) {
    const groupSelections = selections[group.id] ?? {};
    const groupPricingRule = normalizeAddonGroupPricingRule(group.pricing_rule);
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
          pricing_rule: groupPricingRule,
        });
      }
    }
  }

  const { unitPrice, totalPrice } = calculateItemPrice({
    basePrice: pricing.effectiveBasePrice,
    selectedAddons: selectedAddonsList,
    quantity,
    addonGroups: product.addon_groups,
  });

  const handleToggleSingleOption = (
    group: AddonGroupWithItems,
    item: AddonItem
  ) => {
    setSelections((prev) =>
      updateAddonSelectionQuantity(prev, group, item, 1, {
        enforceStockCap: true,
      })
    );
  };

  const handleToggleSplitOption = (
    group: AddonGroupWithItems,
    item: AddonItem
  ) => {
    setSelections((prev) =>
      toggleSplitAddonOption(prev, group, item, {
        enforceStockCap: true,
      })
    );
  };

  const handleStepOptionQuantity = (
    group: AddonGroupWithItems,
    item: AddonItem,
    delta: 1 | -1
  ) => {
    setSelections((prev) =>
      updateAddonSelectionQuantity(prev, group, item, delta, {
        enforceStockCap: true,
      })
    );
  };

  const handleAddToCart = () => {
    if (!validation.isValid) return;

    addItem({
      product_id: product.id,
      product_name: product.name,
      product_image: pricing.displayImageUrl,
      base_price: pricing.effectiveBasePrice,
      quantity,
      selected_addons: selectedAddonsList,
      unit_price: unitPrice,
      notes,
    });
    onOpenChange(false);
  };

  const hasImage = Boolean(pricing.displayImageUrl);

  return (
    <BottomSheetModal
      open={open}
      onOpenChange={onOpenChange}
      title={product.name}
      description={product.description}
      hideDefaultClose
      className={
        hasImage
          ? "max-h-[90dvh] md:max-w-3xl lg:max-w-4xl"
          : "max-h-[90dvh] md:max-w-lg"
      }
    >
      <div
        className={
          hasImage
            ? "flex min-h-0 flex-1 flex-col overflow-hidden md:grid md:h-[min(660px,85dvh)] md:grid-cols-12"
            : "flex min-h-0 flex-1 flex-col overflow-hidden max-h-[85dvh]"
        }
      >
        {/* Desktop Left Column: Product Hero Image */}
        {hasImage ? (
          <div
            style={{
              backgroundColor: "var(--brand-surface-muted, #f3f4f6)",
              borderColor: "var(--brand-border, rgba(0,0,0,0.08))",
            }}
            className="hidden md:relative md:block md:col-span-5 md:h-full md:w-full md:overflow-hidden md:border-r"
          >
            <Image
              src={pricing.displayImageUrl}
              alt={product.name}
              fill
              className="object-cover object-center"
            />
            {pricing.isNightlyOffer ? (
              <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white shadow-sm">
                <Flame className="h-3.5 w-3.5" />
                {pricing.badgeText} • -{pricing.discountPercent}%
              </span>
            ) : null}
          </div>
        ) : null}

        {/* Right Column (or Full Column on mobile / no image) */}
        <div
          className={
            hasImage
              ? "flex min-h-0 h-full flex-1 flex-col overflow-hidden md:col-span-7"
              : "flex min-h-0 h-full flex-1 flex-col overflow-hidden"
          }
        >
          {/* Sticky Top Header */}
          <div
            style={{
              backgroundColor: "var(--brand-surface, #ffffff)",
              borderColor: "var(--brand-border, rgba(0,0,0,0.12))",
              color: "var(--brand-text, #1f2937)",
            }}
            className="sticky top-0 z-20 flex shrink-0 items-center justify-between gap-3 border-b px-5 py-3.5 shadow-xs"
          >
            <h2 className="truncate text-base font-semibold">{product.name}</h2>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label="Fechar produto"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full opacity-75 transition hover:bg-black/5 hover:opacity-100 cursor-pointer"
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
                className="relative h-52 w-full overflow-hidden md:hidden"
                style={{
                  backgroundColor: "var(--brand-surface-muted, #f3f4f6)",
                }}
              >
                <Image
                  src={pricing.displayImageUrl}
                  alt={product.name}
                  fill
                  className="object-cover object-center"
                />
                {pricing.isNightlyOffer ? (
                  <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white shadow-sm">
                    <Flame className="h-3.5 w-3.5" />
                    {pricing.badgeText} • -{pricing.discountPercent}%
                  </span>
                ) : null}
              </div>
            ) : null}

            {/* Product Summary (without duplicating title) */}
            <div className="px-5 py-4">
              {product.description ? (
                <p className="text-sm font-light leading-relaxed opacity-80">
                  {product.description}
                </p>
              ) : null}
              {pricing.isNightlyOffer ? (
                <div
                  className={`${
                    product.description ? "mt-2.5" : ""
                  } flex flex-wrap items-baseline gap-2`}
                >
                  <span className="text-sm text-zinc-400 line-through">
                    {formatBRL(pricing.originalBasePrice)}
                  </span>
                  <span className="text-lg font-bold text-emerald-600">
                    {formatBRL(pricing.effectiveBasePrice)}
                  </span>
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                    -{pricing.discountPercent}%
                  </span>
                </div>
              ) : (
                <p
                  className={`${
                    product.description ? "mt-2.5" : ""
                  } text-base font-semibold`}
                >
                  {displayPrice.isStartingFrom
                    ? `A partir de ${formatBRL(displayPrice.price)}`
                    : formatBRL(displayPrice.price)}
                </p>
              )}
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
                const groupRule = normalizeAddonGroupPricingRule(group.pricing_rule);
                const isSplitGroup = isSplitPricingGroup(group);
                const showAbsolutePrice =
                  isSplitGroup || Number(product.base_price) === 0;
                const canSearchGroup = group.items.length >= 6;
                const isSearchOpen = Boolean(openSearchGroupIds[group.id]);
                const groupQuery = (groupSearches[group.id] ?? "").trim().toLowerCase();
                const visibleItems =
                  canSearchGroup && groupQuery
                    ? group.items.filter(
                        (it) =>
                          it.name.toLowerCase().includes(groupQuery) ||
                          (it.description ?? "").toLowerCase().includes(groupQuery)
                      )
                    : group.items;

                return (
                  <section key={group.id}>
                    <div
                      style={{
                        backgroundColor: "var(--brand-surface-muted, #f3f4f6)",
                        borderColor: "var(--brand-border, rgba(0,0,0,0.08))",
                        color: "var(--brand-text, #1f2937)",
                      }}
                      className="sticky top-0 z-10 border-y px-5 py-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <h4 className="text-sm font-semibold leading-5">
                            {group.name}
                          </h4>
                          <p className="text-xs font-light leading-4 opacity-80">
                            {getGroupRuleLabel(group)}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {canSearchGroup ? (
                            <button
                              type="button"
                              aria-label={`Buscar em ${group.name}`}
                              onClick={() =>
                                setOpenSearchGroupIds((prev) => ({
                                  ...prev,
                                  [group.id]: !prev[group.id],
                                }))
                              }
                              className="flex h-7 w-7 items-center justify-center rounded-full border border-black/10 bg-white/80 text-gray-700 transition hover:bg-white cursor-pointer"
                            >
                              <Search className="h-3.5 w-3.5" />
                            </button>
                          ) : null}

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

                      {groupRule === "AVERAGE" ? (
                        <p className="mt-1.5 rounded-md bg-amber-100/80 px-2.5 py-1 text-[11px] font-medium text-amber-900">
                          O valor final será a média dos preços das opções escolhidas
                        </p>
                      ) : groupRule === "HIGHEST" ? (
                        <p className="mt-1.5 rounded-md bg-amber-100/80 px-2.5 py-1 text-[11px] font-medium text-amber-900">
                          Será cobrado o maior valor entre as opções escolhidas
                        </p>
                      ) : null}

                      {canSearchGroup && isSearchOpen ? (
                        <div className="relative mt-2">
                          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 opacity-50" />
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
                            className="h-9 w-full rounded-lg border border-black/15 bg-white pl-8 pr-8 text-xs text-gray-800 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/40"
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
                              className="absolute right-2 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    <div
                      style={{
                        borderColor: "var(--brand-border, rgba(0,0,0,0.08))",
                      }}
                      className="divide-y"
                    >
                      {visibleItems.length === 0 ? (
                        <p className="px-5 py-4 text-center text-xs opacity-65">
                          Nenhuma opção encontrada para &ldquo;{groupSearches[group.id]}&rdquo;.
                        </p>
                      ) : null}

                      {visibleItems.map((item) => {
                        const itemQty = selections[group.id]?.[item.id] ?? 0;
                        const isChecked = itemQty > 0;
                        const priceText =
                          item.price > 0
                            ? showAbsolutePrice
                              ? formatBRL(item.price)
                              : `+ ${formatBRL(item.price)}`
                            : isSplitGroup
                              ? formatBRL(0)
                              : "Incluso";

                        if (group.max_select === 1) {
                          const maxAllowedSingle = getAddonOptionMaxSelectable({
                            group,
                            item,
                            currentItemQty: itemQty,
                            currentGroupTotal: selectedCount,
                            enforceStockCap: true,
                          });
                          const disabledSingle = !isChecked && maxAllowedSingle < 1;

                          return (
                            <button
                              key={item.id}
                              type="button"
                              disabled={disabledSingle}
                              onClick={() => handleToggleSingleOption(group, item)}
                              aria-pressed={isChecked}
                              className="flex min-h-[54px] w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition hover:bg-black/[0.03] cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <p className="text-sm font-medium leading-5">
                                    {item.name}
                                  </p>
                                  {item.is_featured ? (
                                    <span
                                      style={{
                                        backgroundColor: "var(--brand-secondary)",
                                        color: "var(--brand-secondary-foreground)",
                                      }}
                                      className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase leading-3"
                                    >
                                      MAIS PEDIDO
                                    </span>
                                  ) : null}
                                </div>
                                {item.description ? (
                                  <p className="mt-0.5 text-xs font-light leading-4 opacity-75">
                                    {item.description}
                                  </p>
                                ) : null}
                                {item.price > 0 || isSplitGroup ? (
                                  <p className="mt-1 text-xs font-semibold leading-4 opacity-90">
                                    {priceText}
                                  </p>
                                ) : null}
                              </div>

                              <span
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition ${
                                  isChecked
                                    ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-foreground)]"
                                    : "border-gray-400 bg-transparent"
                                }`}
                              >
                                {isChecked ? (
                                  <span className="h-2 w-2 rounded-full bg-current" />
                                ) : null}
                              </span>
                            </button>
                          );
                        }

                        if (isSplitGroup) {
                          const atMax =
                            group.max_select > 0 &&
                            selectedCount >= group.max_select;
                          const maxAllowedSplit = getAddonOptionMaxSelectable({
                            group,
                            item,
                            currentItemQty: itemQty,
                            currentGroupTotal: selectedCount,
                            enforceStockCap: true,
                          });
                          const disabledSplit =
                            !isChecked && (atMax || maxAllowedSplit < 1);
                          const fractionLabel =
                            isChecked && selectedCount >= 2
                              ? `1/${selectedCount}`
                              : null;

                          return (
                            <button
                              key={item.id}
                              type="button"
                              disabled={disabledSplit}
                              onClick={() => handleToggleSplitOption(group, item)}
                              aria-pressed={isChecked}
                              className={`flex min-h-[58px] w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 ${
                                isChecked
                                  ? "bg-black/[0.03]"
                                  : "hover:bg-black/[0.02]"
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {fractionLabel ? (
                                    <span
                                      style={{
                                        backgroundColor: "var(--brand-primary)",
                                        color: "var(--brand-primary-foreground)",
                                      }}
                                      className="rounded px-1.5 py-0.5 text-[10px] font-bold leading-3"
                                    >
                                      {fractionLabel}
                                    </span>
                                  ) : null}
                                  <p className="text-sm font-medium leading-5">
                                    {item.name}
                                  </p>
                                  {item.is_featured ? (
                                    <span
                                      style={{
                                        backgroundColor: "var(--brand-secondary)",
                                        color: "var(--brand-secondary-foreground)",
                                      }}
                                      className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase leading-3"
                                    >
                                      MAIS PEDIDO
                                    </span>
                                  ) : null}
                                </div>
                                {item.description ? (
                                  <p className="mt-0.5 text-xs font-light leading-4 opacity-75">
                                    {item.description}
                                  </p>
                                ) : null}
                                <p className="mt-1 text-xs font-semibold leading-4 opacity-90">
                                  {priceText}
                                </p>
                              </div>

                              <span
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 transition ${
                                  isChecked
                                    ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-foreground)]"
                                    : "border-gray-400 bg-transparent"
                                }`}
                              >
                                {isChecked ? <Check className="h-3.5 w-3.5" /> : null}
                              </span>
                            </button>
                          );
                        }

                        const maxAllowed = getAddonOptionMaxSelectable({
                          group,
                          item,
                          currentItemQty: itemQty,
                          currentGroupTotal: selectedCount,
                          enforceStockCap: true,
                        });
                        const canIncrement = itemQty < maxAllowed;
                        const stockCapped =
                          item.has_stock_tracking &&
                          item.available_units !== null &&
                          item.available_units !== undefined &&
                          itemQty >= item.available_units;

                        return (
                          <div
                            key={item.id}
                            className="flex min-h-[58px] w-full items-center justify-between gap-3 px-5 py-3"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="text-sm font-medium leading-5">
                                  {item.name}
                                </p>
                                {item.is_featured ? (
                                  <span
                                    style={{
                                      backgroundColor: "var(--brand-secondary)",
                                      color: "var(--brand-secondary-foreground)",
                                    }}
                                    className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase leading-3"
                                  >
                                    MAIS PEDIDO
                                  </span>
                                ) : null}
                              </div>
                              {item.description ? (
                                <p className="mt-0.5 text-xs font-light leading-4 opacity-75">
                                  {item.description}
                                </p>
                              ) : null}
                              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs">
                                {item.price > 0 ? (
                                  <span className="font-medium opacity-80">
                                    {priceText}
                                  </span>
                                ) : (
                                  <span className="opacity-65">Incluso</span>
                                )}
                                {stockCapped ? (
                                  <span className="text-[11px] font-medium text-amber-700">
                                    Máx. disponível: {item.available_units}
                                  </span>
                                ) : null}
                              </div>
                            </div>

                            <div
                              style={{
                                backgroundColor: "var(--brand-surface-muted, #f3f4f6)",
                              }}
                              className="flex shrink-0 items-center gap-2 rounded-md px-1.5 py-1"
                            >
                              <button
                                type="button"
                                disabled={itemQty <= 0}
                                onClick={() =>
                                  handleStepOptionQuantity(group, item, -1)
                                }
                                aria-label={`Diminuir ${item.name}`}
                                className="flex h-8 w-8 items-center justify-center rounded transition hover:bg-black/10 disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span
                                data-testid={`addon-qty-${item.id}`}
                                className="w-5 text-center text-sm font-semibold tabular-nums"
                              >
                                {itemQty}
                              </span>
                              <button
                                type="button"
                                disabled={!canIncrement}
                                onClick={() =>
                                  handleStepOptionQuantity(group, item, 1)
                                }
                                aria-label={`Aumentar ${item.name}`}
                                className="flex h-8 w-8 items-center justify-center rounded transition hover:bg-black/10 disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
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
              className="border-t px-5 py-4"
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
            className="shrink-0 border-t px-5 py-3.5 shadow-[0_-4px_12px_rgba(0,0,0,0.05)]"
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
