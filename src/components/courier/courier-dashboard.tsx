"use client";

import * as React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Radio,
  RefreshCw,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import type { CourierOrderWithItems } from "@/app/api/courier/orders/route";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  buildCustomerWhatsAppUrl,
  buildGoogleMapsAddressUrl,
  buildWazeAddressUrl,
} from "@/lib/domain/courier";
import {
  shouldSendLocationUpdate,
  type LiveLocationFix,
} from "@/lib/domain/tracking";
import { formatMaceioTime } from "@/lib/domain/order-status";
import { createClient } from "@/lib/supabase/client";
import { hasPublicSupabaseEnv } from "@/lib/supabase/config";
import { formatBRL, roundCurrency } from "@/lib/utils/currency";
import { sanitizePhoneDigits } from "@/lib/utils/whatsapp";

interface CourierDashboardProps {
  courierId: string;
}

export function CourierDashboard({ courierId }: CourierDashboardProps) {
  const [orders, setOrders] = React.useState<CourierOrderWithItems[]>([]);
  const [todaySummary, setTodaySummary] = React.useState({
    completedCount: 0,
    totalEarnings: 0,
  });
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<string | null>(null);
  const [updatingId, setUpdatingId] = React.useState<string | null>(null);

  // GPS + WakeLock state
  const [gpsState, setGpsState] = React.useState<
    "idle" | "active" | "blocked"
  >("idle");
  const [lastGpsSentAt, setLastGpsSentAt] = React.useState<string | null>(null);
  const [gpsError, setGpsError] = React.useState<string | null>(null);

  const watchIdRef = React.useRef<number | null>(null);
  const lastSentFixRef = React.useRef<LiveLocationFix | null>(null);
  const wakeLockRef = React.useRef<WakeLockSentinel | null>(null);

  const hasDispatchedDelivery = React.useMemo(
    () =>
      orders.some(
        (o) => o.status === "DISPATCHED" && o.delivery_type === "DELIVERY"
      ),
    [orders]
  );

  const fetchOrders = React.useCallback(async () => {
    try {
      setError(null);
      const res = await fetch("/api/courier/orders", { cache: "no-store" });
      const data = (await res.json()) as {
        orders?: CourierOrderWithItems[];
        todaySummary?: { completedCount: number; totalEarnings: number };
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Erro ao carregar entregas.");
        return;
      }
      setOrders(data.orders ?? []);
      if (data.todaySummary) {
        setTodaySummary(data.todaySummary);
      }
    } catch {
      setError("Sem conexão para buscar entregas.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  // Authenticated Realtime subscription + 15s fallback + visibilitychange
  React.useEffect(() => {
    let disposed = false;
    let channel: ReturnType<ReturnType<typeof createClient>["channel"]> | null =
      null;

    if (hasPublicSupabaseEnv()) {
      const supabase = createClient();

      const connectRealtime = async () => {
        try {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          if (session?.access_token) {
            supabase.realtime.setAuth(session.access_token);
          }
        } catch {
          // Ignore auth fetch error
        }

        if (disposed) return;

        channel = supabase
          .channel(`courier-orders-${courierId}`)
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "orders",
              filter: `courier_id=eq.${courierId}`,
            },
            () => {
              if (!disposed) {
                void fetchOrders();
              }
            }
          )
          .subscribe();
      };

      void connectRealtime();
    }

    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchOrders();
      }
    }, 15000);

    const handleVisible = () => {
      if (document.visibilityState === "visible") {
        void fetchOrders();
      }
    };
    document.addEventListener("visibilitychange", handleVisible);

    return () => {
      disposed = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisible);
      if (channel && hasPublicSupabaseEnv()) {
        const supabase = createClient();
        void supabase.removeChannel(channel);
      }
    };
  }, [courierId, fetchOrders]);

  const acquireWakeLock = React.useCallback(async () => {
    if (typeof window === "undefined" || !("wakeLock" in navigator)) {
      return;
    }
    if (wakeLockRef.current && !wakeLockRef.current.released) {
      return;
    }
    try {
      wakeLockRef.current = await navigator.wakeLock.request("screen");
    } catch {
      // WakeLock optional if unsupported/battery saver
    }
  }, []);

  const stopGpsTracking = React.useCallback(() => {
    if (
      watchIdRef.current !== null &&
      typeof window !== "undefined" &&
      "geolocation" in navigator
    ) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
    lastSentFixRef.current = null;
    setGpsState("idle");
    setLastGpsSentAt(null);
    setGpsError(null);
  }, []);

  const sendLocationFix = React.useCallback(
    async (coords: GeolocationCoordinates) => {
      const nowMs = Date.now();
      const accuracy =
        typeof coords.accuracy === "number" &&
        Number.isFinite(coords.accuracy) &&
        coords.accuracy >= 0
          ? coords.accuracy
          : null;
      const heading =
        typeof coords.heading === "number" &&
        Number.isFinite(coords.heading) &&
        coords.heading >= 0 &&
        coords.heading <= 360
          ? coords.heading
          : null;

      const nextFix: LiveLocationFix = {
        lat: coords.latitude,
        lng: coords.longitude,
        timestampMs: nowMs,
        accuracy,
        heading,
      };

      if (!shouldSendLocationUpdate(lastSentFixRef.current, nextFix)) {
        return;
      }

      lastSentFixRef.current = nextFix;

      try {
        const res = await fetch("/api/courier/location", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            lat: coords.latitude,
            lng: coords.longitude,
            accuracy,
            heading,
          }),
        });
        if (res.ok) {
          const hora = formatMaceioTime(new Date(nowMs).toISOString());
          setLastGpsSentAt(hora);
          setGpsState("active");
          setGpsError(null);
        }
      } catch {
        // Transient failure; next watchPosition update will retry
      }
    },
    []
  );

  const startGpsTracking = React.useCallback(async () => {
    if (typeof window === "undefined" || !("geolocation" in navigator)) {
      setGpsState("blocked");
      setGpsError("Geolocalização não suportada neste dispositivo.");
      return;
    }

    setGpsError(null);
    setGpsState("active");

    await acquireWakeLock();

    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsError(null);
        setGpsState("active");
        void sendLocationFix(pos.coords);
      },
      (geoErr) => {
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          setGpsState("blocked");
          setGpsError(
            "Permissão de localização negada. Libere o GPS nas configurações do navegador."
          );
        } else {
          setGpsState("blocked");
          setGpsError("Sinal GPS indisponível no momento.");
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 8000,
        timeout: 15000,
      }
    );
  }, [acquireWakeLock, sendLocationFix]);

  React.useEffect(() => {
    if (!hasDispatchedDelivery) {
      stopGpsTracking();
      return;
    }

    void startGpsTracking();

    const handleVisibilityWakeLock = () => {
      if (document.visibilityState === "visible") {
        void acquireWakeLock();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityWakeLock);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityWakeLock);
      stopGpsTracking();
    };
  }, [
    hasDispatchedDelivery,
    startGpsTracking,
    stopGpsTracking,
    acquireWakeLock,
  ]);

  const handleOrderStatus = async (
    orderId: string,
    nextStatus: "DISPATCHED" | "CONCLUDED"
  ) => {
    setUpdatingId(orderId);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/courier/orders/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Erro ao atualizar entrega.");
        return;
      }
      if (nextStatus === "CONCLUDED") {
        setFeedback("Entrega confirmada com sucesso! Ganhos atualizados.");
      }
      await fetchOrders();
    } catch {
      setError("Erro de conexão ao atualizar entrega.");
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Today's Earnings Quick Highlight */}
      <Link
        href="/entregador/ganhos"
        className="flex items-center justify-between rounded-2xl border border-amber-400/30 bg-zinc-900 p-4 shadow-md transition active:scale-[0.99]"
      >
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
            Consolidado de Hoje
          </p>
          <p className="mt-0.5 text-2xl font-extrabold text-white">
            {formatBRL(todaySummary.totalEarnings)}
          </p>
          <p className="text-xs text-zinc-400">
            {todaySummary.completedCount}{" "}
            {todaySummary.completedCount === 1
              ? "entrega concluída"
              : "entregas concluídas"}
          </p>
        </div>
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-400/15 text-amber-400">
          <Wallet className="h-6 w-6" />
        </div>
      </Link>

      {/* Automatic GPS Status Indicator */}
      <div className="rounded-2xl border border-white/10 bg-zinc-900 p-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-xs font-bold text-white">
              <Radio
                className={`h-4 w-4 shrink-0 ${
                  !hasDispatchedDelivery
                    ? "text-zinc-500"
                    : gpsState === "blocked"
                      ? "text-rose-400"
                      : "animate-pulse text-emerald-400"
                }`}
              />
              {!hasDispatchedDelivery
                ? "GPS em espera (nenhuma entrega em rota)"
                : gpsState === "blocked"
                  ? "GPS bloqueado no navegador"
                  : "GPS ativo • compartilhando localização"}
            </p>
            {hasDispatchedDelivery && gpsState === "active" ? (
              <p className="mt-0.5 truncate text-[11px] text-emerald-300/90">
                {lastGpsSentAt
                  ? `Último envio às ${lastGpsSentAt}`
                  : "Aguardando primeira coordenada..."}
              </p>
            ) : null}
          </div>

          {hasDispatchedDelivery && gpsState === "blocked" ? (
            <Button
              type="button"
              onClick={() => void startGpsTracking()}
              className="min-h-[38px] shrink-0 bg-amber-400 px-3 text-xs font-bold text-zinc-950 hover:bg-amber-300"
            >
              Tentar novamente
            </Button>
          ) : null}
        </div>

        {gpsError && hasDispatchedDelivery ? (
          <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-rose-500/15 px-3 py-2 text-xs text-rose-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {gpsError}
          </p>
        ) : null}
      </div>

      {feedback ? (
        <div
          role="status"
          className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 p-3 text-xs font-semibold text-emerald-200"
        >
          {feedback}
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/40 bg-rose-500/15 p-3 text-xs text-rose-200"
        >
          {error}
        </div>
      ) : null}

      {/* Active Deliveries Header */}
      <div className="flex items-center justify-between pt-1">
        <h1 className="text-base font-bold text-white">
          Minhas Corridas ({orders.length})
        </h1>
        <button
          type="button"
          onClick={() => fetchOrders()}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-zinc-900 px-3 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Atualizar
        </button>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-white/10 bg-zinc-900 p-8 text-center text-sm text-zinc-400">
          Carregando corridas...
        </div>
      ) : orders.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-zinc-900 p-8 text-center">
          <p className="text-sm font-bold text-white">
            Nenhuma corrida atribuída agora
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            Assim que o painel despachar um pedido para você, ele aparecerá aqui
            automaticamente.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const isDispatched = order.status === "DISPATCHED";
            const isUpdating = updatingId === order.id;
            const telHref = `tel:${sanitizePhoneDigits(order.customer_phone)}`;
            const changeAmount =
              order.payment_method === "CASH" &&
              order.change_for &&
              order.change_for > order.total
                ? roundCurrency(order.change_for - order.total)
                : 0;

            return (
              <article
                key={order.id}
                className="space-y-3.5 rounded-2xl border-2 border-white/15 bg-zinc-900 p-4 shadow-lg"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xl font-extrabold text-amber-400">
                        #{order.display_number}
                      </span>
                      <Badge
                        variant={isDispatched ? "secondary" : "neutral"}
                        className="font-bold"
                      >
                        {isDispatched ? "Em Rota" : "Pronto p/ Retirar"}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Pedido às {formatMaceioTime(order.created_at)}
                    </p>
                  </div>

                  {order.courier_fee !== null ? (
                    <div className="rounded-xl bg-emerald-500/15 px-3 py-1.5 text-right">
                      <p className="text-[10px] font-bold uppercase text-emerald-300">
                        Sua taxa
                      </p>
                      <p className="text-sm font-extrabold text-emerald-400">
                        {formatBRL(order.courier_fee)}
                      </p>
                    </div>
                  ) : null}
                </div>

                {/* Customer & Address */}
                <div className="rounded-xl bg-zinc-950 p-3.5 space-y-1.5">
                  <p className="text-base font-bold text-white">
                    {order.customer_name}
                  </p>
                  {order.address_json ? (
                    <div className="flex items-start gap-2 text-sm text-zinc-200">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                      <div>
                        <p className="font-semibold">
                          {order.address_json.street},{" "}
                          {order.address_json.number}
                        </p>
                        <p className="text-xs text-zinc-400">
                          {order.address_json.neighborhood_name}
                          {order.address_json.complement
                            ? ` • ${order.address_json.complement}`
                            : ""}
                        </p>
                        {order.address_json.reference ? (
                          <p className="mt-1 text-xs font-medium text-amber-300">
                            Ref: {order.address_json.reference}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* Payment Collection Highlight */}
                <div
                  className={`rounded-xl border p-3.5 text-sm ${
                    order.payment_method === "PIX"
                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
                      : "border-amber-400/40 bg-amber-400/15 text-amber-100"
                  }`}
                >
                  {order.payment_method === "PIX" ? (
                    <p className="font-bold">
                      PIX — Conferir pagamento ({formatBRL(order.total)})
                    </p>
                  ) : order.payment_method === "CARD_ON_DELIVERY" ? (
                    <p className="font-bold">
                      LEVAR MAQUININHA • Cobrar {formatBRL(order.total)}
                    </p>
                  ) : (
                    <div>
                      <p className="font-bold">
                        DINHEIRO • Cobrar {formatBRL(order.total)}
                      </p>
                      <p className="mt-0.5 text-xs">
                        {order.change_for
                          ? `Troco para ${formatBRL(
                              order.change_for
                            )} (levar ${formatBRL(changeAmount)} de troco)`
                          : "Não precisa de troco"}
                      </p>
                    </div>
                  )}
                </div>

                {/* Maps & Customer Contact Deep-links */}
                <div className="grid grid-cols-2 gap-2">
                  {order.address_json ? (
                    <>
                      <a
                        href={buildGoogleMapsAddressUrl(order.address_json)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-zinc-800 px-3 text-xs font-bold text-white hover:bg-zinc-700"
                      >
                        <Navigation className="h-4 w-4 text-sky-400" />
                        Google Maps
                      </a>
                      <a
                        href={buildWazeAddressUrl(order.address_json)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-zinc-800 px-3 text-xs font-bold text-white hover:bg-zinc-700"
                      >
                        <Navigation className="h-4 w-4 text-cyan-300" />
                        Waze
                      </a>
                    </>
                  ) : null}

                  <a
                    href={buildCustomerWhatsAppUrl(
                      order.customer_phone,
                      order.display_number,
                      order.customer_name
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-zinc-800 px-3 text-xs font-bold text-white hover:bg-zinc-700"
                  >
                    <MessageCircle className="h-4 w-4 text-emerald-400" />
                    WhatsApp
                  </a>

                  <a
                    href={telHref}
                    className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-zinc-800 px-3 text-xs font-bold text-white hover:bg-zinc-700"
                  >
                    <Phone className="h-4 w-4 text-amber-400" />
                    Ligar
                  </a>
                </div>

                {/* Primary Courier Action */}
                {!isDispatched ? (
                  <Button
                    type="button"
                    disabled={isUpdating}
                    onClick={() => handleOrderStatus(order.id, "DISPATCHED")}
                    className="min-h-[54px] w-full rounded-xl bg-amber-400 text-base font-extrabold text-zinc-950 hover:bg-amber-300"
                  >
                    <Navigation className="h-5 w-5" />
                    {isUpdating ? "Iniciando..." : "Iniciar Entrega"}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    disabled={isUpdating}
                    onClick={() => handleOrderStatus(order.id, "CONCLUDED")}
                    className="min-h-[56px] w-full rounded-xl bg-emerald-500 text-base font-extrabold text-zinc-950 shadow-md hover:bg-emerald-400"
                  >
                    <CheckCircle2 className="h-5 w-5" />
                    {isUpdating ? "Confirmando..." : "Confirmar Entrega"}
                  </Button>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
