"use client";

import Image from "next/image";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Bike,
  ChevronRight,
  Minus,
  Plus,
  ShoppingBag,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  formatSelectedAddonLabel,
  shouldShowIndividualAddonPrice,
} from "@/lib/domain/addons";
import type { StoreOpenStatus } from "@/lib/domain/store-hours";
import { useCartStore } from "@/lib/store/cart-store";
import { formatBRL } from "@/lib/utils/currency";
import type { StoreSettings } from "@/types/database";

interface DesktopCartSidebarProps {
  settings: StoreSettings;
  storeStatus: StoreOpenStatus;
  activeTrackedOrder: {
    trackingToken: string;
    orderNumber: number;
  } | null;
  onOpenCheckout: () => void;
}

export function DesktopCartSidebar({
  settings,
  storeStatus,
  activeTrackedOrder,
  onOpenCheckout,
}: DesktopCartSidebarProps) {
  const {
    items,
    _hasHydrated: hasHydrated,
    updateItemQuantity,
    removeItem,
    clearCart,
  } = useCartStore();

  const totalCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = items.reduce((sum, item) => sum + item.total_price, 0);

  const minOrder = Number(settings.min_order_value ?? 0);
  const belowMinOrder = items.length > 0 && minOrder > 0 && subtotal < minOrder;
  const freeDeliveryTarget =
    settings.features_json.enable_delivery &&
    settings.free_delivery_min_value !== null &&
    settings.free_delivery_min_value > 0
      ? Number(settings.free_delivery_min_value)
      : null;

  const freeDeliveryProgress = freeDeliveryTarget
    ? Math.min(100, Math.round((subtotal / freeDeliveryTarget) * 100))
    : 0;
  const freeDeliveryRemaining = freeDeliveryTarget
    ? Math.max(0, freeDeliveryTarget - subtotal)
    : 0;

  const canProceed =
    hasHydrated && items.length > 0 && storeStatus.isOpen && !belowMinOrder;

  return (
    <aside
      aria-label="Resumo da sacola"
      className="hidden lg:sticky lg:top-4 lg:block lg:space-y-3"
    >
      {activeTrackedOrder ? (
        <Link
          href={`/pedido/${activeTrackedOrder.trackingToken}`}
          data-testid="desktop-active-order-link"
          style={{
            backgroundColor: "var(--brand-secondary)",
            color: "var(--brand-secondary-foreground)",
          }}
          className="flex min-h-[48px] items-center justify-between gap-2 rounded-2xl border border-black/10 px-4 py-2.5 text-xs font-semibold shadow-xs transition hover:opacity-95"
        >
          <span className="flex items-center gap-2.5">
            <span
              style={{
                backgroundColor: "var(--brand-primary)",
                color: "var(--brand-primary-foreground)",
              }}
              className="flex h-7 w-7 items-center justify-center rounded-full"
            >
              <Bike className="h-4 w-4" />
            </span>
            <span>Acompanhar pedido #{activeTrackedOrder.orderNumber}</span>
          </span>
          <ChevronRight className="h-4 w-4 opacity-75" />
        </Link>
      ) : null}

      <div
        style={{
          backgroundColor: "var(--brand-surface)",
          borderColor: "var(--brand-border)",
          color: "var(--brand-text)",
        }}
        className="flex max-h-[calc(100vh-3rem)] flex-col overflow-hidden rounded-2xl border shadow-xs"
      >
        {/* Header */}
        <div
          style={{ borderColor: "var(--brand-border)" }}
          className="flex items-center justify-between border-b px-4 py-3.5"
        >
          <div className="flex items-center gap-2">
            <ShoppingBag
              className="h-4 w-4"
              style={{ color: "var(--brand-primary)" }}
            />
            <h2 className="text-base font-semibold">Sua sacola</h2>
            {hasHydrated && totalCount > 0 ? (
              <span
                style={{
                  backgroundColor: "var(--brand-primary)",
                  color: "var(--brand-primary-foreground)",
                }}
                className="inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold"
              >
                {totalCount}
              </span>
            ) : null}
          </div>

          {hasHydrated && items.length > 0 ? (
            <button
              type="button"
              onClick={clearCart}
              className="text-xs font-semibold uppercase opacity-65 transition hover:opacity-100 cursor-pointer"
            >
              Limpar
            </button>
          ) : null}
        </div>

        {/* Store closed notice */}
        {!storeStatus.isOpen ? (
          <div className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
            <p className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
              Loja fechada no momento
            </p>
          </div>
        ) : null}

        {/* Free delivery progress */}
        {freeDeliveryTarget ? (
          <div
            style={{
              backgroundColor: "var(--brand-surface-muted)",
              borderColor: "var(--brand-border)",
            }}
            className="border-b px-4 py-2.5 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 font-medium">
                <Sparkles
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: "var(--brand-primary)" }}
                />
                {freeDeliveryRemaining === 0 ? (
                  <span className="font-semibold text-emerald-600">
                    Você ganhou frete grátis!
                  </span>
                ) : (
                  <span>
                    Faltam <strong>{formatBRL(freeDeliveryRemaining)}</strong>{" "}
                    para frete grátis
                  </span>
                )}
              </span>
              <span className="text-[11px] opacity-65">
                {freeDeliveryProgress}%
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-black/10">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${freeDeliveryProgress}%`,
                  backgroundColor: "var(--brand-primary)",
                }}
              />
            </div>
          </div>
        ) : null}

        {/* Body */}
        {!hasHydrated ? (
          <div className="px-4 py-10 text-center text-xs opacity-65">
            Carregando sacola...
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
            <div
              style={{ backgroundColor: "var(--brand-surface-muted)" }}
              className="flex h-14 w-14 items-center justify-center rounded-full"
            >
              <ShoppingBag className="h-6 w-6 opacity-55" />
            </div>
            <p className="mt-3 text-sm font-medium">Sua sacola está vazia</p>
            <p className="mt-1 text-xs opacity-70">
              Escolha seus itens ao lado para montar seu pedido.
            </p>
            {minOrder > 0 ? (
              <p className="mt-3 text-[11px] opacity-65">
                Pedido mínimo: {formatBRL(minOrder)}
              </p>
            ) : null}
          </div>
        ) : (
          <>
            <div
              style={{ borderColor: "var(--brand-border)" }}
              className="flex-1 divide-y overflow-y-auto px-4"
            >
              {items.map((item) => (
                <div key={item.cartItemId} className="py-3">
                  <div className="flex items-start gap-2.5">
                    {item.product_image ? (
                      <div
                        style={{
                          backgroundColor: "var(--brand-surface-muted)",
                        }}
                        className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg"
                      >
                        <Image
                          src={item.product_image}
                          alt={item.product_name}
                          fill
                          className="object-cover"
                        />
                      </div>
                    ) : null}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-medium leading-snug">
                          {item.product_name}
                        </p>
                        <span className="shrink-0 text-sm font-semibold">
                          {formatBRL(item.total_price)}
                        </span>
                      </div>

                      {item.selected_addons.length > 0 ? (
                        <p className="mt-0.5 text-[11px] leading-snug opacity-70">
                          {item.selected_addons
                            .map((a) => {
                              const label = formatSelectedAddonLabel(
                                a,
                                item.selected_addons
                              );
                              if (shouldShowIndividualAddonPrice(a)) {
                                return `${label} (+${formatBRL(a.price * a.quantity)})`;
                              }
                              return label;
                            })
                            .join(", ")}
                        </p>
                      ) : null}

                      {item.notes ? (
                        <p className="mt-0.5 text-[11px] italic opacity-65">
                          Obs: {item.notes}
                        </p>
                      ) : null}

                      <div className="mt-2 flex items-center justify-between">
                        <div
                          style={{
                            backgroundColor: "var(--brand-surface-muted)",
                          }}
                          className="inline-flex items-center gap-1 rounded-md px-1 py-0.5"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              updateItemQuantity(
                                item.cartItemId,
                                item.quantity - 1
                              )
                            }
                            aria-label={`Diminuir ${item.product_name}`}
                            className="flex h-6 w-6 items-center justify-center rounded transition hover:bg-black/10 cursor-pointer"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="w-5 text-center text-xs font-semibold">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              updateItemQuantity(
                                item.cartItemId,
                                item.quantity + 1
                              )
                            }
                            aria-label={`Aumentar ${item.product_name}`}
                            className="flex h-6 w-6 items-center justify-center rounded transition hover:bg-black/10 cursor-pointer"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => removeItem(item.cartItemId)}
                          aria-label={`Remover ${item.product_name}`}
                          className="inline-flex items-center gap-1 text-[11px] font-medium opacity-60 transition hover:text-rose-600 hover:opacity-100 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remover
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Footer */}
            <div
              style={{ borderColor: "var(--brand-border)" }}
              className="space-y-2.5 border-t p-4"
            >
              {belowMinOrder ? (
                <div className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  Pedido mínimo de <strong>{formatBRL(minOrder)}</strong> —{" "}
                  faltam <strong>{formatBRL(minOrder - subtotal)}</strong>.
                </div>
              ) : null}

              <div className="flex items-center justify-between text-sm">
                <span className="opacity-75">Subtotal</span>
                <span className="text-base font-bold">
                  {formatBRL(subtotal)}
                </span>
              </div>

              <Button
                type="button"
                variant="brand"
                size="lg"
                disabled={!canProceed}
                onClick={onOpenCheckout}
                data-testid="desktop-checkout-btn"
                className="w-full justify-between"
              >
                <span>
                  {!storeStatus.isOpen
                    ? "Loja fechada no momento"
                    : "Continuar para o pagamento"}
                </span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
