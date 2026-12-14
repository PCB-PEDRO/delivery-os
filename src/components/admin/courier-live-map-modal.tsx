"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import {
  AlertTriangle,
  Bike,
  Check,
  CheckCircle2,
  Copy,
  MapPin,
  Radio,
  X,
} from "lucide-react";
import type { AdminCourierLocationResponse } from "@/app/api/admin/couriers/[id]/location/route";
import type { AdminOrderLocationResponse } from "@/app/api/admin/orders/[id]/location/route";
import { Button } from "@/components/ui/button";
import { BottomSheetModal } from "@/components/ui/modal-sheet";
import {
  extractFirstName,
  formatLocationFreshness,
} from "@/lib/domain/tracking";
import { createClient } from "@/lib/supabase/client";
import { hasPublicSupabaseEnv } from "@/lib/supabase/config";
import type { OrderStatus } from "@/types/database";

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

interface CourierLiveMapModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orderId?: string | null;
  courierId?: string | null;
  initialLabel?: string;
}

interface NormalizedLiveViewState {
  courierName: string;
  orderNumbers: number[];
  trackingTokens: string[];
  isRouteActive: boolean;
  endedStatus?: OrderStatus;
  location: {
    lat: number;
    lng: number;
    accuracy: number | null;
    heading: number | null;
    updatedAt: string;
  } | null;
}

export function CourierLiveMapModal({
  open,
  onOpenChange,
  orderId,
  courierId,
  initialLabel,
}: CourierLiveMapModalProps) {
  const [viewState, setViewState] =
    React.useState<NormalizedLiveViewState | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [copiedLink, setCopiedLink] = React.useState(false);
  const [nowMs, setNowMs] = React.useState(() => Date.now());

  const targetUrl = React.useMemo(() => {
    if (orderId) return `/api/admin/orders/${orderId}/location`;
    if (courierId) return `/api/admin/couriers/${courierId}/location`;
    return null;
  }, [orderId, courierId]);

  const fetchLocation = React.useCallback(async () => {
    if (!targetUrl) return;
    try {
      setError(null);
      const res = await fetch(targetUrl, { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as
        | AdminOrderLocationResponse
        | AdminCourierLocationResponse
        | { error?: string };

      if (!res.ok) {
        setError(
          "error" in data && data.error
            ? data.error
            : "Erro ao carregar localização."
        );
        return;
      }

      if (orderId && "orderId" in data) {
        const isActive = data.status === "DISPATCHED";
        setViewState({
          courierName: data.courier?.name ?? "Sem entregador atribuído",
          orderNumbers: [data.orderNumber],
          trackingTokens: data.trackingToken ? [data.trackingToken] : [],
          isRouteActive: isActive,
          endedStatus: isActive ? undefined : data.status,
          location: data.location,
        });
      } else if ("activeOrders" in data) {
        const tokens = Array.from(
          new Set(
            data.activeOrders
              .map((o) => o.trackingToken)
              .filter((t): t is string => Boolean(t))
          )
        );
        setViewState({
          courierName: data.courier.name,
          orderNumbers: data.activeOrders.map((o) => o.orderNumber),
          trackingTokens: tokens,
          isRouteActive: data.activeOrders.length > 0,
          location: data.location,
        });
      }
    } catch {
      setError("Sem conexão ao consultar localização.");
    } finally {
      setLoading(false);
    }
  }, [targetUrl, orderId]);

  // Reset & initial fetch when modal opens or target changes
  React.useEffect(() => {
    if (!open || !targetUrl) {
      setViewState(null);
      setError(null);
      setCopiedLink(false);
      return;
    }

    setLoading(true);
    void fetchLocation();
  }, [open, targetUrl, fetchLocation]);

  // Keep freshness label ticker running while open
  React.useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => setNowMs(Date.now()), 15000);
    return () => clearInterval(timer);
  }, [open]);

  const isRouteActive = Boolean(viewState?.isRouteActive);
  const trackingTokensKey = (viewState?.trackingTokens ?? []).join(",");

  // Realtime Broadcast subscription on active tracking tokens
  React.useEffect(() => {
    if (
      !open ||
      !isRouteActive ||
      !trackingTokensKey ||
      !hasPublicSupabaseEnv()
    ) {
      return;
    }

    const tokens = trackingTokensKey.split(",").filter(Boolean);
    const supabase = createClient();
    const channels = tokens.map((token) =>
      supabase
        .channel(`order-tracking:${token}`)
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
            void fetchLocation();
            return;
          }

          setViewState((prev) => {
            if (!prev || !prev.isRouteActive) return prev;
            return {
              ...prev,
              location: {
                lat: payload.lat as number,
                lng: payload.lng as number,
                accuracy:
                  typeof payload.accuracy === "number"
                    ? payload.accuracy
                    : null,
                heading:
                  typeof payload.heading === "number" ? payload.heading : null,
                updatedAt: payload.updatedAt ?? new Date().toISOString(),
              },
            };
          });
        })
        .on("broadcast", { event: "status_update" }, () => {
          void fetchLocation();
        })
        .subscribe()
    );

    return () => {
      channels.forEach((ch) => {
        void supabase.removeChannel(ch);
      });
    };
  }, [open, isRouteActive, trackingTokensKey, fetchLocation]);

  // 8s fallback polling while open and route is active
  React.useEffect(() => {
    if (!open || !isRouteActive || !targetUrl) return;

    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchLocation();
      }
    }, 8000);

    const handleVisible = () => {
      if (document.visibilityState === "visible") {
        void fetchLocation();
      }
    };
    document.addEventListener("visibilitychange", handleVisible);

    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisible);
    };
  }, [open, isRouteActive, targetUrl, fetchLocation]);

  const primaryTrackingToken = viewState?.trackingTokens[0] ?? null;

  const handleCopyTrackingLink = async () => {
    if (!primaryTrackingToken || typeof window === "undefined") return;
    const url = `${window.location.origin}/pedido/${primaryTrackingToken}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const freshness = viewState?.location
    ? formatLocationFreshness(viewState.location.updatedAt, nowMs)
    : null;

  const ordersSummary =
    viewState && viewState.orderNumbers.length > 0
      ? viewState.orderNumbers.length === 1
        ? `Pedido #${viewState.orderNumbers[0]}`
        : `Pedidos ${viewState.orderNumbers.map((n) => `#${n}`).join(", ")}`
      : null;

  return (
    <BottomSheetModal
      open={open}
      onOpenChange={onOpenChange}
      hideDefaultClose
      className="sm:max-w-2xl"
      title="Localização do Entregador ao Vivo"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-black/10 px-6 py-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex items-center gap-2 text-base font-bold text-gray-900">
              <MapPin className="h-4 w-4 shrink-0 text-emerald-600" />
              {viewState?.courierName ?? initialLabel ?? "Entregador"}
            </h2>
            {freshness && viewState?.isRouteActive ? (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  freshness.isStale
                    ? "bg-amber-100 text-amber-800"
                    : "bg-emerald-100 text-emerald-800"
                }`}
              >
                <Radio
                  className={`h-3 w-3 ${
                    freshness.isStale ? "" : "animate-pulse"
                  }`}
                />
                {freshness.label === "Atualizado agora"
                  ? "Ao vivo • atualizado agora"
                  : freshness.label}
              </span>
            ) : null}
          </div>
          {ordersSummary ? (
            <p className="mt-0.5 text-xs text-gray-500">{ordersSummary}</p>
          ) : null}
        </div>

        <button
          type="button"
          onClick={() => onOpenChange(false)}
          aria-label="Fechar mapa"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Body */}
      <div className="space-y-4 overflow-y-auto p-6">
        {loading && !viewState ? (
          <div className="flex h-64 items-center justify-center rounded-xl border border-black/10 bg-gray-50 text-xs font-medium text-gray-500">
            Buscando localização do entregador...
          </div>
        ) : error ? (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs font-medium text-rose-800"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {error}
          </div>
        ) : viewState && !viewState.isRouteActive ? (
          <div className="rounded-xl border border-black/10 bg-gray-50 p-6 text-center">
            <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600" />
            <p className="mt-2 text-sm font-semibold text-gray-800">
              {viewState.endedStatus === "CANCELLED"
                ? "Este pedido foi cancelado."
                : viewState.endedStatus === "CONCLUDED"
                  ? "Esta entrega já foi finalizada."
                  : orderId
                    ? "Este pedido ainda não saiu para entrega."
                    : "Entregador sem entregas em rota no momento."}
            </p>
            <p className="mt-1 text-xs text-gray-500">
              Por privacidade, o GPS só é exibido enquanto há uma entrega em
              andamento.
            </p>
          </div>
        ) : viewState?.location ? (
          <LiveDeliveryMap
            lat={viewState.location.lat}
            lng={viewState.location.lng}
            heading={viewState.location.heading}
            updatedAt={viewState.location.updatedAt}
            courierFirstName={extractFirstName(viewState.courierName)}
          />
        ) : (
          <div className="rounded-xl border border-sky-200 bg-sky-50 p-6 text-center">
            <Bike className="mx-auto h-8 w-8 text-sky-600" />
            <p className="mt-2 text-sm font-semibold text-sky-950">
              Entrega em rota. Aguardando sinal de GPS do entregador...
            </p>
            <p className="mt-1 text-xs text-sky-800">
              Assim que o aplicativo em /entregador enviar a primeira
              coordenada, o mapa aparecerá aqui automaticamente.
            </p>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-black/10 px-6 py-4">
        <div>
          {primaryTrackingToken ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCopyTrackingLink}
            >
              {copiedLink ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  Link copiado!
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copiar link de rastreio
                </>
              )}
            </Button>
          ) : null}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onOpenChange(false)}
        >
          Fechar
        </Button>
      </div>
    </BottomSheetModal>
  );
}
