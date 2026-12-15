"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowLeft,
  Bike,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Copy,
  MapPin,
  MessageCircle,
  PackageCheck,
  Share2,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatMaceioTime } from "@/lib/domain/order-status";
import {
  getTrackingPollIntervalMs,
  isTerminalOrderStatus,
  type PublicOrderTrackingData,
  type TrackedOrderType,
} from "@/lib/domain/tracking";
import { clearActiveOrderTracking } from "@/lib/store/active-order-storage";
import { createClient } from "@/lib/supabase/client";
import { hasPublicSupabaseEnv } from "@/lib/supabase/config";
import { formatBRL } from "@/lib/utils/currency";
import { buildWhatsAppContactUrl } from "@/lib/utils/whatsapp";
import type { OrderPaymentMethod, OrderStatus } from "@/types/database";

const LiveDeliveryMap = dynamic(
  () =>
    import("@/components/store/live-delivery-map").then(
      (mod) => mod.LiveDeliveryMap
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-64 w-full items-center justify-center rounded-xl border border-black/10 bg-gray-100 text-xs font-medium text-gray-500">
        Carregando mapa ao vivo...
      </div>
    ),
  }
);

interface OrderTrackingClientProps {
  token: string;
  initialData: PublicOrderTrackingData;
}

interface TimelineStep {
  key: string;
  label: string;
  description: string;
  icon: typeof Clock;
}

function getTimelineSteps(orderType: TrackedOrderType): TimelineStep[] {
  if (orderType === "PICKUP") {
    return [
      {
        key: "PENDING",
        label: "Pedido recebido",
        description: "Recebemos seu pedido e estamos confirmando.",
        icon: Clock,
      },
      {
        key: "PREPARING",
        label: "Em preparo",
        description: "Sua refeição está sendo preparada na cozinha.",
        icon: ChefHat,
      },
      {
        key: "READY",
        label: "Pronto para retirada",
        description: "Seu pedido está pronto! Pode passar para retirar.",
        icon: PackageCheck,
      },
      {
        key: "CONCLUDED",
        label: "Concluído",
        description: "Pedido retirado com sucesso. Bom apetite!",
        icon: CheckCircle2,
      },
    ];
  }

  if (orderType === "COUNTER") {
    return [
      {
        key: "PENDING",
        label: "Pedido recebido",
        description: "Recebemos seu pedido no balcão.",
        icon: Clock,
      },
      {
        key: "PREPARING",
        label: "Em preparo",
        description: "A cozinha já está preparando seu pedido.",
        icon: ChefHat,
      },
      {
        key: "CONCLUDED",
        label: "Concluído",
        description: "Pedido pronto e entregue. Bom apetite!",
        icon: CheckCircle2,
      },
    ];
  }

  return [
    {
      key: "PENDING",
      label: "Pedido recebido",
      description: "Recebemos seu pedido e enviamos para a loja.",
      icon: Clock,
    },
    {
      key: "PREPARING",
      label: "Em preparo",
      description: "Seu pedido está sendo preparado com carinho.",
      icon: ChefHat,
    },
    {
      key: "DISPATCHED",
      label: "Saiu para entrega",
      description: "O entregador está a caminho do seu endereço.",
      icon: Bike,
    },
    {
      key: "CONCLUDED",
      label: "Entregue",
      description: "Pedido entregue! Obrigado pela preferência.",
      icon: CheckCircle2,
    },
  ];
}

function getActiveStepIndex(
  status: OrderStatus,
  orderType: TrackedOrderType
): number {
  if (orderType === "COUNTER") {
    if (status === "PENDING") return 0;
    if (status === "PREPARING" || status === "READY") return 1;
    if (status === "CONCLUDED") return 2;
    return 0;
  }

  if (orderType === "PICKUP") {
    if (status === "PENDING") return 0;
    if (status === "PREPARING") return 1;
    if (status === "READY" || status === "DISPATCHED") return 2;
    if (status === "CONCLUDED") return 3;
    return 0;
  }

  if (status === "PENDING") return 0;
  if (status === "PREPARING" || status === "READY") return 1;
  if (status === "DISPATCHED") return 2;
  if (status === "CONCLUDED") return 3;
  return 0;
}

function getStatusBadgeInfo(
  status: OrderStatus,
  orderType: TrackedOrderType
): { label: string; className: string } {
  if (status === "CANCELLED") {
    return {
      label: "Cancelado",
      className: "bg-rose-100 text-rose-800 border-rose-200",
    };
  }
  if (status === "CONCLUDED") {
    return {
      label: orderType === "DELIVERY" ? "Entregue" : "Concluído",
      className: "bg-emerald-100 text-emerald-800 border-emerald-200",
    };
  }
  if (status === "DISPATCHED") {
    return {
      label: "Saiu para entrega",
      className: "bg-sky-100 text-sky-800 border-sky-200",
    };
  }
  if (status === "READY") {
    return {
      label: orderType === "PICKUP" ? "Pronto para retirada" : "Pronto",
      className: "bg-emerald-100 text-emerald-800 border-emerald-200",
    };
  }
  if (status === "PREPARING") {
    return {
      label: "Em preparo",
      className: "bg-amber-100 text-amber-900 border-amber-200",
    };
  }
  return {
    label: "Pedido recebido",
    className: "bg-gray-100 text-gray-800 border-gray-200",
  };
}

function formatPaymentLabel(method: OrderPaymentMethod): string {
  switch (method) {
    case "PIX":
      return "PIX";
    case "CARD_ON_DELIVERY":
      return "Cartão";
    case "CASH":
      return "Dinheiro";
    case "PAY_LATER":
      return "Comanda Aberta";
  }
}

export function OrderTrackingClient({
  token,
  initialData,
}: OrderTrackingClientProps) {
  const [data, setData] = React.useState<PublicOrderTrackingData>(initialData);
  const [copiedLink, setCopiedLink] = React.useState(false);

  const fetchLatest = React.useCallback(async () => {
    try {
      const res = await fetch(`/api/orders/track/${token}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const fresh = (await res.json()) as PublicOrderTrackingData;
      setData(fresh);
    } catch {
      // Transient fetch error; next tick or broadcast retries
    }
  }, [token]);

  // Clear localStorage active order notice once order finishes
  React.useEffect(() => {
    if (isTerminalOrderStatus(data.status)) {
      clearActiveOrderTracking();
    }
  }, [data.status]);

  // Realtime Broadcast subscription (non-blocking)
  React.useEffect(() => {
    if (!hasPublicSupabaseEnv() || isTerminalOrderStatus(data.status)) {
      return;
    }

    const supabase = createClient();
    const channel = supabase
      .channel(`order-tracking:${token}`)
      .on("broadcast", { event: "status_update" }, () => {
        void fetchLatest();
      })
      .on("broadcast", { event: "location_update" }, (message) => {
        const payload = message.payload as
          | {
              lat?: number;
              lng?: number;
              accuracy?: number | null;
              heading?: number | null;
              updatedAt?: string;
            }
          | undefined;

        if (
          !payload ||
          typeof payload.lat !== "number" ||
          typeof payload.lng !== "number"
        ) {
          void fetchLatest();
          return;
        }

        const nextLat = payload.lat;
        const nextLng = payload.lng;
        const nextAccuracy =
          typeof payload.accuracy === "number" ? payload.accuracy : null;
        const nextHeading =
          typeof payload.heading === "number" ? payload.heading : null;
        const nextUpdatedAt = payload.updatedAt ?? new Date().toISOString();

        let needsFullFetch = false;
        setData((prev) => {
          if (
            prev.status !== "DISPATCHED" ||
            prev.orderType !== "DELIVERY" ||
            !prev.courier
          ) {
            needsFullFetch = true;
            return prev;
          }
          return {
            ...prev,
            updatedAt: nextUpdatedAt,
            courier: {
              ...prev.courier,
              location: {
                lat: nextLat,
                lng: nextLng,
                accuracy: nextAccuracy,
                heading: nextHeading,
                updatedAt: nextUpdatedAt,
              },
            },
          };
        });

        if (needsFullFetch) {
          void fetchLatest();
        }
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [token, data.status, fetchLatest]);

  // Smart polling fallback + visibilitychange refresh
  React.useEffect(() => {
    const intervalMs = getTrackingPollIntervalMs(data.status);
    if (intervalMs === null) return;

    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchLatest();
      }
    }, intervalMs);

    const handleVisible = () => {
      if (document.visibilityState === "visible") {
        void fetchLatest();
      }
    };
    document.addEventListener("visibilitychange", handleVisible);

    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisible);
    };
  }, [data.status, fetchLatest]);

  const handleCopyOrShare = async () => {
    const url = typeof window !== "undefined" ? window.location.href : "";
    if (!url) return;

    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: `Pedido #${data.orderNumber} — ${data.store.name}`,
          text: `Acompanhe o pedido #${data.orderNumber}`,
          url,
        });
        return;
      } catch {
        // User canceled or unsupported; fall back to clipboard copy
      }
    }

    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const timelineSteps = getTimelineSteps(data.orderType);
  const activeIndex = getActiveStepIndex(data.status, data.orderType);
  const statusBadge = getStatusBadgeInfo(data.status, data.orderType);
  const isCancelled = data.status === "CANCELLED";
  const showLiveMapSection =
    data.status === "DISPATCHED" && data.orderType === "DELIVERY";

  const whatsappContactUrl = data.store.whatsapp
    ? buildWhatsAppContactUrl(
        data.store.whatsapp,
        `Olá! Gostaria de falar sobre o pedido #${data.orderNumber}.`
      )
    : null;

  return (
    <div className="min-h-dvh overflow-x-hidden pb-8">
      {/* Header */}
      <header
        className="px-4 py-4 shadow-xs"
        style={{
          backgroundColor: "var(--brand-header, var(--brand-primary))",
          color: "var(--brand-primary-foreground)",
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {data.store.logoUrl ? (
              <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full border border-white/40 bg-white">
                <Image
                  src={data.store.logoUrl}
                  alt={data.store.name}
                  fill
                  className="object-cover"
                />
              </div>
            ) : null}
            <div className="min-w-0">
              <p className="truncate text-xs font-medium opacity-90">
                {data.store.name}
              </p>
              <h1 className="text-lg font-extrabold leading-tight">
                Pedido #{data.orderNumber}
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCopyOrShare}
            style={{
              backgroundColor: "var(--brand-secondary)",
              color: "var(--brand-secondary-foreground)",
            }}
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold shadow-xs transition hover:opacity-90 cursor-pointer"
          >
            {copiedLink ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                Copiado
              </>
            ) : (
              <>
                <Share2 className="h-3.5 w-3.5" />
                Compartilhar
              </>
            )}
          </button>
        </div>
      </header>

      <main className="space-y-4 px-3 pt-4">
        {/* Highlighted Current Status Card */}
        <section className="rounded-xl border border-black/[0.08] bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span
              className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-bold ${statusBadge.className}`}
            >
              {statusBadge.label}
            </span>
            <span className="text-xs text-gray-500">
              Pedido às {formatMaceioTime(data.createdAt)}
            </span>
          </div>

          {isCancelled ? (
            <div className="mt-4 flex items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-rose-900">
              <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
              <div>
                <p className="text-sm font-bold">Pedido cancelado</p>
                <p className="mt-0.5 text-xs text-rose-800">
                  Este pedido foi cancelado. Caso tenha dúvidas, entre em
                  contato com a loja pelo WhatsApp abaixo.
                </p>
              </div>
            </div>
          ) : (
            <ol className="mt-4 space-y-3" aria-label="Linha do tempo do pedido">
              {timelineSteps.map((step, index) => {
                const Icon = step.icon;
                const isDone =
                  index < activeIndex ||
                  (data.status === "CONCLUDED" && index === activeIndex);
                const isCurrent =
                  index === activeIndex && data.status !== "CONCLUDED";

                return (
                  <li key={step.key} className="flex items-start gap-3">
                    <div className="flex flex-col items-center">
                      <div
                        className={`flex h-8 w-8 items-center justify-center rounded-full border text-xs font-bold transition ${
                          isDone
                            ? "border-emerald-500 bg-emerald-500 text-white"
                            : isCurrent
                              ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-foreground)] ring-4 ring-[var(--brand-primary-soft)]"
                              : "border-gray-200 bg-gray-100 text-gray-400"
                        }`}
                      >
                        {isDone ? (
                          <Check className="h-4 w-4" />
                        ) : (
                          <Icon className="h-4 w-4" />
                        )}
                      </div>
                      {index < timelineSteps.length - 1 ? (
                        <div
                          className={`mt-1 h-5 w-0.5 ${
                            isDone ? "bg-emerald-400" : "bg-gray-200"
                          }`}
                        />
                      ) : null}
                    </div>

                    <div className="min-w-0 flex-1 pt-0.5">
                      <p
                        className={`text-sm font-semibold ${
                          isDone || isCurrent
                            ? "text-gray-900"
                            : "text-gray-400"
                        }`}
                      >
                        {step.label}
                      </p>
                      {(isCurrent ||
                        (data.status === "CONCLUDED" &&
                          index === timelineSteps.length - 1)) && (
                        <p className="mt-0.5 text-xs text-gray-600">
                          {step.description}
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        {/* Live Courier Map — ONLY during DISPATCHED for DELIVERY */}
        {showLiveMapSection ? (
          <section
            data-testid="live-delivery-map-section"
            className="space-y-3 rounded-xl border border-black/[0.08] bg-white p-4 shadow-xs"
          >
            {data.courier ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-sky-100 text-sky-700">
                      <MapPin className="h-4 w-4" />
                    </span>
                    <div>
                      <h2 className="text-sm font-bold text-gray-900">
                        Acompanhar entrega ao vivo
                      </h2>
                      <p className="text-xs text-gray-500">
                        Entregador:{" "}
                        <strong className="text-gray-800">
                          {data.courier.firstName}
                        </strong>
                      </p>
                    </div>
                  </div>
                </div>

                {data.courier.location ? (
                  <LiveDeliveryMap
                    lat={data.courier.location.lat}
                    lng={data.courier.location.lng}
                    heading={data.courier.location.heading}
                    updatedAt={data.courier.location.updatedAt}
                    courierFirstName={data.courier.firstName}
                  />
                ) : (
                  <div className="rounded-xl border border-sky-100 bg-sky-50 p-4 text-center">
                    <Bike className="mx-auto h-6 w-6 text-sky-600" />
                    <p className="mt-2 text-xs font-medium text-sky-900">
                      Seu pedido saiu para entrega com{" "}
                      <strong>{data.courier.firstName}</strong>. Aguardando sinal
                      de GPS...
                    </p>
                  </div>
                )}
              </>
            ) : (
              <div className="rounded-xl border border-sky-100 bg-sky-50 p-4 text-center">
                <Bike className="mx-auto h-6 w-6 text-sky-600" />
                <p className="mt-2 text-sm font-bold text-sky-950">
                  Seu pedido saiu para entrega
                </p>
                <p className="mt-1 text-xs text-sky-900">
                  Seu pedido já está a caminho do seu endereço.
                </p>
              </div>
            )}
          </section>
        ) : null}

        {/* Order Summary */}
        <section className="rounded-xl border border-black/[0.08] bg-white p-4 shadow-xs">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">
            Resumo do pedido
          </h2>

          <ul className="mt-3 divide-y divide-gray-100">
            {data.items.map((item, idx) => (
              <li
                key={`${item.name}-${idx}`}
                className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-gray-800">
                    {item.quantity}x {item.name}
                  </p>
                  {item.addons.length > 0 ? (
                    <p className="mt-0.5 text-xs text-gray-500">
                      {item.addons
                        .map((addon) =>
                          addon.price > 0
                            ? `${addon.name} (+${formatBRL(addon.price)})`
                            : addon.name
                        )
                        .join(", ")}
                    </p>
                  ) : null}
                </div>
                <span className="shrink-0 text-sm font-medium text-gray-800">
                  {formatBRL(item.unitPrice * item.quantity)}
                </span>
              </li>
            ))}
          </ul>

          <div className="mt-3 space-y-1.5 border-t border-gray-100 pt-3 text-xs text-gray-600">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>{formatBRL(data.subtotal)}</span>
            </div>
            {data.orderType === "DELIVERY" ? (
              <div className="flex justify-between">
                <span>Taxa de entrega</span>
                <span>
                  {data.deliveryFee === 0
                    ? "Grátis"
                    : formatBRL(data.deliveryFee)}
                </span>
              </div>
            ) : null}
            {data.discount > 0 ? (
              <div className="flex justify-between text-emerald-700">
                <span>Desconto</span>
                <span>-{formatBRL(data.discount)}</span>
              </div>
            ) : null}
            <div className="flex justify-between pt-1 text-sm font-bold text-gray-900">
              <span>Total ({formatPaymentLabel(data.paymentMethod)})</span>
              <span>{formatBRL(data.total)}</span>
            </div>
          </div>
        </section>

        {/* Actions */}
        <div className="space-y-2">
          {whatsappContactUrl ? (
            <Button variant="brand" size="lg" asChild className="w-full">
              <a
                href={whatsappContactUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle className="h-4 w-4" />
                Falar com a loja no WhatsApp
              </a>
            </Button>
          ) : null}

          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={handleCopyOrShare}
              className="w-full bg-white"
            >
              <Copy className="h-4 w-4" />
              {copiedLink ? "Link copiado!" : "Copiar link"}
            </Button>

            <Button variant="outline" asChild className="w-full bg-white">
              <Link href="/">
                <ArrowLeft className="h-4 w-4" />
                Cardápio
              </Link>
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}
