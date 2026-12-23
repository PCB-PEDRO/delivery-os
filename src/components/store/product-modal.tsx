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
  offerOptions?: ProductWithAddons[] | null;
  offerGroupTitle?: string | null;
  offerGroupDescription?: string | null;
  offerGroupImageUrl?: string | null;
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
  offerOptions = null,
  offerGroupTitle = null,
  offerGroupDescription = null,
  offerGroupImageUrl = null,
}: ProductModalProps) {
  const addItem = useCartStore((state) => state.addItem);

  const [selectedOfferProductId, setSelectedOfferProductId] = React.useState<
    string | null
  >(null);
  const [selections, setSelections] = React.useState<AddonSelectionsMap>({});
  const [groupSearches, setGroupSearches] = React.useState<Record<string, string>>({});
  const [openSearchGroupIds, setOpenSearchGroupIds] = React.useState<Record<string, boolean>>({});
  const [notes, setNotes] = React.useState("");
  const [quantity, setQuantity] = React.useState(1);

  const isMultiOfferMode = Boolean(offerOptions && offerOptions.length >= 2);
  const offerOptionsKey = offerOptions?.map((p) => p.id).join(",") ?? "";

  React.useEffect(() => {
    if (open && (product || isMultiOfferMode)) {
      setSelectedOfferProductId(null);
      setSelections({});
      setGroupSearches({});
      setOpenSearchGroupIds({});
      setNotes("");
      setQuantity(1);
    }
  }, [open, product, isMultiOfferMode, offerOptionsKey]);

  const activeProduct: ProductWithAddons | null = isMultiOfferMode
    ? selectedOfferProductId
      ? offerOptions?.find((p) => p.id === selectedOfferProductId) ?? null
      : null
    : product;

  const displaySubject: ProductWithAddons | null =
    activeProduct ?? (isMultiOfferMode ? offerOptions?.[0] ?? null : null);

  if (!displaySubject) {
    return null;
  }

  const pricing = resolveProductPricing(displaySubject, nightlyOffer);
  const displayPrice = getProductDisplayPrice(displaySubject);
  const validation = activeProduct
    ? validateAddonSelections(activeProduct.addon_groups, selections)
    : {
        isValid: false,
        missingRequiredGroupsCount: 1,
        groupStatus: {},
      };

  const offerPrices = isMultiOfferMode && offerOptions
    ? offerOptions.map((p) => resolveProductPricing(p, nightlyOffer))
    : [];
  const offerOrigMin =
    offerPrices.length > 0
      ? Math.min(...offerPrices.map((p) => p.originalBasePrice))
      : pricing.originalBasePrice;
  const offerOrigMax =
    offerPrices.length > 0
      ? Math.max(...offerPrices.map((p) => p.originalBasePrice))
      : pricing.originalBasePrice;
  const offerPromoPrice =
    offerPrices.length > 0
      ? offerPrices[0].effectiveBasePrice
      : pricing.effectiveBasePrice;
  const offerMaxDiscount =
    offerPrices.length > 0
      ? Math.max(...offerPrices.map((p) => p.discountPercent))
      : pricing.discountPercent;
  const offerMinDiscount =
    offerPrices.length > 0
      ? Math.min(...offerPrices.map((p) => p.discountPercent))
      : pricing.discountPercent;
  const offerDiscountBadge =
    offerMinDiscount === offerMaxDiscount
      ? `-${offerMaxDiscount}%`
      : `Até -${offerMaxDiscount}%`;

  const selectedAddonsList: SelectedAddon[] = [];
  if (activeProduct) {
    for (const group of activeProduct.addon_groups) {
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
  }

  const effectiveBaseForCalc = isMultiOfferMode
    ? offerPromoPrice
    : pricing.effectiveBasePrice;

  const { unitPrice, totalPrice } = calculateItemPrice({
    basePrice: effectiveBaseForCalc,
    selectedAddons: selectedAddonsList,
    quantity,
    addonGroups: activeProduct?.addon_groups ?? [],
  });

  const hasChosenOfferOption = !isMultiOfferMode || Boolean(activeProduct);
  const canAddToCart = hasChosenOfferOption && validation.isValid;
  const totalMissingRequiredGroups =
    (hasChosenOfferOption ? 0 : 1) +
    (activeProduct ? validation.missingRequiredGroupsCount : 0);

  const handleSelectOfferOption = (optionProduct: ProductWithAddons) => {
    if (selectedOfferProductId === optionProduct.id) return;
    setSelectedOfferProductId(optionProduct.id);
    setSelections({});
    setGroupSearches({});
    setOpenSearchGroupIds({});
  };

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
    if (!canAddToCart || !activeProduct) return;

    const chosenPricing = resolveProductPricing(activeProduct, nightlyOffer);
    addItem({
      product_id: activeProduct.id,
      product_name: activeProduct.name,
      product_image: chosenPricing.displayImageUrl || heroImageUrl,
      base_price: chosenPricing.effectiveBasePrice,
      quantity,
      selected_addons: selectedAddonsList,
      unit_price: unitPrice,
      notes,
    });
    onOpenChange(false);
  };

  const modalTitle = isMultiOfferMode
    ? offerGroupTitle?.trim() || pricing.badgeText
    : displaySubject.name;
  const modalDescription = isMultiOfferMode
    ? offerGroupDescription?.trim() ||
      `Escolha entre ${offerOptions?.map((p) => p.name).join(", ") ?? ""}`
    : displaySubject.description;
  const heroImageUrl = isMultiOfferMode
    ? offerGroupImageUrl?.trim() || pricing.displayImageUrl
    : pricing.displayImageUrl;
  const hasImage = Boolean(heroImageUrl);
  const heroBadgeLabel = isMultiOfferMode
    ? `${pricing.badgeText} • ${offerDiscountBadge}`
    : `${pricing.badgeText} • -${pricing.discountPercent}%`;
  const isPromoDisplay = isMultiOfferMode || pricing.isNightlyOffer;

  return (
    <BottomSheetModal
      open={open}
      onOpenChange={onOpenChange}
      title={modalTitle}
      description={modalDescription}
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
              src={heroImageUrl}
              alt={modalTitle}
              fill
              className="object-cover object-center"
            />
            {isPromoDisplay ? (
              <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white shadow-sm">
                <Flame className="h-3.5 w-3.5" />
                {heroBadgeLabel}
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
            <h2 className="truncate text-base font-semibold">{modalTitle}</h2>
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
                  src={heroImageUrl}
                  alt={modalTitle}
                  fill
                  className="object-cover object-center"
                />
                {isPromoDisplay ? (
                  <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white shadow-sm">
                    <Flame className="h-3.5 w-3.5" />
                    {heroBadgeLabel}
                  </span>
                ) : null}
              </div>
            ) : null}

            {/* Product Summary (without duplicating title) */}
            <div className="px-5 py-4">
              {modalDescription ? (
                <p className="text-sm font-light leading-relaxed opacity-80">
                  {modalDescription}
                </p>
              ) : null}
              {isPromoDisplay ? (
                <div
                  className={`${
                    modalDescription ? "mt-2.5" : ""
                  } flex flex-wrap items-baseline gap-2`}
                >
                  <span className="text-sm text-zinc-400 line-through">
                    {isMultiOfferMode && offerOrigMin !== offerOrigMax
                      ? `${formatBRL(offerOrigMin)} – ${formatBRL(offerOrigMax)}`
                      : formatBRL(
                          isMultiOfferMode
                            ? offerOrigMin
                            : pricing.originalBasePrice
                        )}
                  </span>
                  <span className="text-lg font-bold text-emerald-600">
                    {formatBRL(
                      isMultiOfferMode
                        ? offerPromoPrice
                        : pricing.effectiveBasePrice
                    )}
                  </span>
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                    {isMultiOfferMode
                      ? offerDiscountBadge
                      : `-${pricing.discountPercent}%`}
                  </span>
                </div>
              ) : (
                <p
                  className={`${
                    modalDescription ? "mt-2.5" : ""
                  } text-base font-semibold`}
                >
                  {displayPrice.isStartingFrom
                    ? `A partir de ${formatBRL(displayPrice.price)}`
                    : formatBRL(displayPrice.price)}
                </p>
              )}
            </div>

            {/* Multi-product Nightly Offer Mandatory Option Selector */}
            {isMultiOfferMode && offerOptions ? (
              <section aria-label="Escolha sua opção">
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
                        Escolha sua opção
                      </h4>
                      <p className="text-xs font-light leading-4 opacity-80">
                        Escolha 1 opção
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span
                        style={
                          activeProduct
                            ? undefined
                            : {
                                backgroundColor: "var(--brand-secondary)",
                                color: "var(--brand-secondary-foreground)",
                              }
                        }
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold leading-3 ${
                          activeProduct ? "bg-green-600 text-white" : ""
                        }`}
                      >
                        {activeProduct ? "1 / 1" : "0 / 1"}
                      </span>
                      {!activeProduct ? (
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
                </div>

                <div
                  style={{
                    borderColor: "var(--brand-border, rgba(0,0,0,0.08))",
                  }}
                  className="divide-y"
                >
                  {offerOptions.map((optionProd) => {
                    const isChecked = selectedOfferProductId === optionProd.id;
                    return (
                      <button
                        key={optionProd.id}
                        type="button"
                        onClick={() => handleSelectOfferOption(optionProd)}
                        aria-pressed={isChecked}
                        data-testid={`nightly-offer-option-${optionProd.id}`}
                        className="flex min-h-[54px] w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition hover:bg-black/[0.03] cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium leading-5">
                            {optionProd.name}
                          </p>
                          {optionProd.description ? (
                            <p className="mt-0.5 text-xs font-light leading-4 opacity-75">
                              {optionProd.description}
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
                  })}
                </div>
              </section>
            ) : null}

            {/* Addon Groups */}
            <div>
              {(activeProduct?.addon_groups ?? []).map((group) => {
                const status = validation.groupStatus[group.id];
                const isRequired = group.min_select > 0;
                const isGroupSatisfied = status?.isSatisfied ?? false;
                const selectedCount = status?.selectedCount ?? 0;
                const targetCount =
                  group.max_select > 0 ? group.max_select : group.min_select;
                const groupRule = normalizeAddonGroupPricingRule(group.pricing_rule);
                const isSplitGroup = isSplitPricingGroup(group);
                const showAbsolutePrice =
                  isSplitGroup || Number(activeProduct?.base_price ?? 0) === 0;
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
            {!canAddToCart ? (
              <div
                style={{
                  backgroundColor: "var(--brand-surface-muted, #f3f4f6)",
                }}
                className="mb-2 flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[var(--brand-primary)]" />
                <span>
                  Selecione{" "}
                  {totalMissingRequiredGroups === 1
                    ? "1 grupo obrigatório"
                    : `${totalMissingRequiredGroups} grupos obrigatórios`}{" "}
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
                disabled={!canAddToCart}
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
