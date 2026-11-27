"use client";

import * as React from "react";
import {
  Bike,
  CheckCircle2,
  Clock,
  Clock3,
  DollarSign,
  Lock,
  MapPin,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Unlock,
  Volume2,
  VolumeX,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import type { OrderWithItems } from "@/app/api/admin/orders/route";
import {
  playOrderChime,
  playUrgentOrderChime,
} from "@/components/admin/order-sound";
import { PosOrderModal } from "@/components/admin/pos-order-modal";
import { SettlePaymentModal } from "@/components/admin/settle-payment-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BottomSheetModal } from "@/components/ui/modal-sheet";
import { buildGoogleMapsCoordsUrl } from "@/lib/domain/courier";
import {
  detectNewOrders,
  findOverduePendingOrders,
  getRealtimeBadgeMeta,
  isOrderPendingOverdue,
  mapSupabaseChannelStatus,
  type RealtimeConnectionState,
} from "@/lib/domain/kds-realtime";
import {
  formatMaceioDateTime,
  formatMaceioTime,
  getNextPrimaryStatus,
  getOrderStatusLabel,
} from "@/lib/domain/order-status";
import {
  buildReceiptUrl,
  getAutoPrintReceiptTypeForTransition,
} from "@/lib/domain/receipt";
import { createClient } from "@/lib/supabase/client";
import { hasPublicSupabaseEnv } from "@/lib/supabase/config";
import { formatBRL } from "@/lib/utils/currency";
import type { CourierLocation, OrderStatus, Profile } from "@/types/database";

const COLUMNS: {
  status: OrderStatus;
  title: string;
  accent: string;
  actionLabel?: string;
}[] = [
  {
    status: "PENDING",
    title: "Novos",
    accent: "border-t-amber-500",
    actionLabel: "Aceitar e Preparar",
  },
  {
    status: "PREPARING",
    title: "Em Preparo",
    accent: "border-t-blue-500",
    actionLabel: "Despachar / Concluir",
  },
  {
    status: "DISPATCHED",
    title: "Saiu p/ Entrega",
    accent: "border-t-purple-500",
    actionLabel: "Concluir Entrega",
  },
  {
    status: "CONCLUDED",
    title: "Concluídos",
    accent: "border-t-emerald-500",
  },
];

function getPaymentShortLabel(method: string): string {
  if (method === "PIX") return "PIX";
  if (method === "CARD_ON_DELIVERY") return "Cartão";
  if (method === "PAY_LATER") return "Comanda Aberta";
  return "Dinheiro";
}

const AUTO_PRINT_STORAGE_KEY = "delis_kds_auto_print";

function getDeliveryModeLabel(order: OrderWithItems): string {
  if (order.delivery_type === "DELIVERY") return "Delivery";
  if (order.delivery_type === "PICKUP") return "Retirada";
  if (order.delivery_type === "COUNTER") return "Balcão";
  if (order.delivery_type === "TABLE" || order.delivery_type === "DINE_IN") {
    return order.table_number ? `Mesa ${order.table_number}` : "Mesa";
  }
  return "Balcão";
}

function filterByQuery(list: OrderWithItems[], query: string): OrderWithItems[] {
  if (!query) return list;
  return list.filter(
    (o) =>
      String(o.display_number).includes(query) ||
      o.customer_name.toLowerCase().includes(query) ||
      o.customer_phone.includes(query) ||
      (o.table_number?.toLowerCase().includes(query) ?? false)
  );
}

export function KdsBoard() {
  const [orders, setOrders] = React.useState<OrderWithItems[]>([]);
  const [payLaterOrders, setPayLaterOrders] = React.useState<OrderWithItems[]>(
    []
  );
  const [payLaterTotal, setPayLaterTotal] = React.useState(0);
  const [couriers, setCouriers] = React.useState<Profile[]>([]);
  const [courierLocations, setCourierLocations] = React.useState<
    CourierLocation[]
  >([]);
  const [view, setView] = React.useState<"today" | "all" | "pay_later">("today");
  const [search, setSearch] = React.useState("");
  const [showCancelled, setShowCancelled] = React.useState(false);
  const [soundEnabled, setSoundEnabled] = React.useState(true);
  const [realtimeState, setRealtimeState] =
    React.useState<RealtimeConnectionState>("CONNECTING");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [updatingOrderId, setUpdatingOrderId] = React.useState<string | null>(
    null
  );
  const [detailOrder, setDetailOrder] = React.useState<OrderWithItems | null>(
    null
  );
  const [posOpen, setPosOpen] = React.useState(false);
  const [settleTarget, setSettleTarget] = React.useState<OrderWithItems | null>(
    null
  );
  const [autoPrintEnabled, setAutoPrintEnabled] = React.useState(true);
  const [nowMs, setNowMs] = React.useState(() => Date.now());
  const [openCashRegister, setOpenCashRegister] = React.useState<{
    id: string;
    opened_at: string;
    opening_balance: number;
  } | null>(null);
  const [cashRegisterLoaded, setCashRegisterLoaded] = React.useState(false);

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem(AUTO_PRINT_STORAGE_KEY);
      if (saved === "false") {
        setAutoPrintEnabled(false);
      }
    } catch {
      // Ignore storage read errors
    }
  }, []);

  const toggleAutoPrint = () => {
    setAutoPrintEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(AUTO_PRINT_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  };

  const seenOrderIdsRef = React.useRef<Set<string> | null>(null);
  const soundEnabledRef = React.useRef(soundEnabled);
  const ordersRef = React.useRef<OrderWithItems[]>(orders);
  React.useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);
  React.useEffect(() => {
    ordersRef.current = orders;
  }, [orders]);

  // Progressive urgent alert monitor every 15s for PENDING orders >= 5 minutes
  React.useEffect(() => {
    const interval = setInterval(() => {
      const currentNow = Date.now();
      setNowMs(currentNow);
      if (!soundEnabledRef.current) return;
      const overdue = findOverduePendingOrders(ordersRef.current, currentNow);
      if (overdue.length > 0) {
        playUrgentOrderChime();
      }
    }, 15000);

    return () => clearInterval(interval);
  }, []);

  const apiScope = view === "all" ? "all" : "today";

  const fetchOrders = React.useCallback(
    async (options?: { silent?: boolean }) => {
      if (!options?.silent) {
        setLoading(true);
      }
      try {
        setError(null);
        const res = await fetch(
          `/api/admin/orders?scope=${apiScope}&_t=${Date.now()}`,
          {
            cache: "no-store",
          }
        );
        const body = (await res.json()) as {
          orders?: OrderWithItems[];
          payLaterOrders?: OrderWithItems[];
          payLaterTotal?: number;
          couriers?: Profile[];
          courierLocations?: CourierLocation[];
          openCashRegister?: {
            id: string;
            opened_at: string;
            opening_balance: number;
          } | null;
          error?: string;
        };
        if (!res.ok) {
          setError(body.error ?? "Erro ao carregar pedidos.");
          return;
        }
        const nextOrders = body.orders ?? [];
        const { nextSeenIds, newlyArrivedPending } = detectNewOrders(
          seenOrderIdsRef.current,
          nextOrders
        );
        seenOrderIdsRef.current = nextSeenIds;

        if (newlyArrivedPending.length > 0 && soundEnabledRef.current) {
          playOrderChime();
        }

        setOrders(nextOrders);
        setPayLaterOrders(body.payLaterOrders ?? []);
        setPayLaterTotal(Number(body.payLaterTotal ?? 0));
        setCouriers(body.couriers ?? []);
        setCourierLocations(body.courierLocations ?? []);
        setOpenCashRegister(body.openCashRegister ?? null);
        setCashRegisterLoaded(true);
      } catch {
        setError("Erro de conexão ao buscar pedidos.");
      } finally {
        setLoading(false);
      }
    },
    [apiScope]
  );

  const fetchOrdersRef = React.useRef(fetchOrders);
  React.useEffect(() => {
    fetchOrdersRef.current = fetchOrders;
  }, [fetchOrders]);

  React.useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  const isCashOpenRef = React.useRef(Boolean(openCashRegister));
  React.useEffect(() => {
    isCashOpenRef.current = Boolean(openCashRegister);
  }, [openCashRegister]);

  // Keyboard shortcuts: F2 or Ctrl+K / Cmd+K opens POS modal (only when cash register is open)
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F2" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) {
        e.preventDefault();
        if (isCashOpenRef.current) {
          setPosOpen(true);
        } else {
          setError("Abra o caixa antes de lançar pedidos.");
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Authenticated Supabase Realtime subscription + 10s safety polling + visibilitychange/focus
  React.useEffect(() => {
    let disposed = false;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let channel: ReturnType<ReturnType<typeof createClient>["channel"]> | null =
      null;
    let authUnsubscribe: (() => void) | null = null;

    const scheduleSilentRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (!disposed) {
          void fetchOrdersRef.current({ silent: true });
        }
      }, 200);
    };

    if (hasPublicSupabaseEnv()) {
      const supabase = createClient();

      const setupRealtime = async () => {
        try {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          if (session?.access_token) {
            supabase.realtime.setAuth(session.access_token);
          }
        } catch {
          // Proceed with channel setup even if session lookup throws transiently
        }

        if (disposed) return;

        const {
          data: { subscription },
        } = supabase.auth.onAuthStateChange((_event, nextSession) => {
          if (nextSession?.access_token) {
            supabase.realtime.setAuth(nextSession.access_token);
          }
        });
        authUnsubscribe = () => subscription.unsubscribe();

        channel = supabase
          .channel("admin-orders-kds")
          .on(
            "postgres_changes",
            { event: "INSERT", schema: "public", table: "orders" },
            scheduleSilentRefresh
          )
          .on(
            "postgres_changes",
            { event: "UPDATE", schema: "public", table: "orders" },
            scheduleSilentRefresh
          )
          .on(
            "postgres_changes",
            { event: "DELETE", schema: "public", table: "orders" },
            scheduleSilentRefresh
          )
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "courier_locations" },
            scheduleSilentRefresh
          )
          .subscribe((status) => {
            if (!disposed) {
              setRealtimeState(mapSupabaseChannelStatus(status));
            }
          });
      };

      void setupRealtime();
    } else {
      setRealtimeState("RECONNECTING");
    }

    const pollingInterval = setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchOrdersRef.current({ silent: true });
      }
    }, 10000);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        void fetchOrdersRef.current({ silent: true });
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    window.addEventListener("focus", handleVisibilityOrFocus);

    return () => {
      disposed = true;
      if (debounceTimer) clearTimeout(debounceTimer);
      clearInterval(pollingInterval);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      authUnsubscribe?.();
      if (channel && hasPublicSupabaseEnv()) {
        const supabase = createClient();
        void supabase.removeChannel(channel);
      }
    };
  }, []);

  const pendingCount = orders.filter((o) => o.status === "PENDING").length;
  const realtimeBadge = getRealtimeBadgeMeta(realtimeState);

  const updateOrder = async (
    order: Pick<OrderWithItems, "id" | "delivery_type">,
    payload: { status?: OrderStatus; courier_id?: string | null }
  ) => {
    const autoReceiptType =
      autoPrintEnabled && payload.status
        ? getAutoPrintReceiptTypeForTransition(
            payload.status,
            order.delivery_type
          )
        : null;

    // Open popup synchronously on user gesture to avoid browser popup blocker
    const printPopup = autoReceiptType
      ? window.open("", "_blank", "width=420,height=680")
      : null;

    setUpdatingOrderId(order.id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        ifoodSync?: { synced: boolean; skipped: boolean; error?: string } | null;
      };
      if (!res.ok) {
        printPopup?.close();
        setError(data.error ?? "Não foi possível atualizar o pedido.");
        return;
      }
      if (data.ifoodSync?.error) {
        setError(`Pedido atualizado no KDS. Aviso iFood: ${data.ifoodSync.error}`);
      }
      if (printPopup && autoReceiptType) {
        printPopup.location.href = buildReceiptUrl(
          order.id,
          autoReceiptType,
          true
        );
      }
      await fetchOrders({ silent: true });
    } catch {
      printPopup?.close();
      setError("Erro ao atualizar pedido.");
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const normalizedSearch = search.trim().toLowerCase();
  const filteredOrders = React.useMemo(
    () => filterByQuery(orders, normalizedSearch),
    [orders, normalizedSearch]
  );
  const filteredPayLater = React.useMemo(
    () => filterByQuery(payLaterOrders, normalizedSearch),
    [payLaterOrders, normalizedSearch]
  );

  const cancelledOrders = filteredOrders.filter(
    (o) => o.status === "CANCELLED"
  );

  const locationByCourier = React.useMemo(
    () => new Map(courierLocations.map((loc) => [loc.courier_id, loc])),
    [courierLocations]
  );

  const activeGpsCouriers = React.useMemo(() => {
    const nowMs = Date.now();
    return couriers
      .map((c) => {
        const loc = locationByCourier.get(c.id);
        if (!loc) return null;
        const ageMin = Math.round(
          (nowMs - new Date(loc.updated_at).getTime()) / 60000
        );
        if (ageMin > 30) return null;
        return { courier: c, location: loc, ageMin };
      })
      .filter(
        (
          entry
        ): entry is {
          courier: Profile;
          location: CourierLocation;
          ageMin: number;
        } => entry !== null
      );
  }, [couriers, locationByCourier]);

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-col gap-3 rounded-xl border border-black/10 bg-white p-4 shadow-xs xl:flex-row xl:items-center xl:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-semibold text-gray-900">
              Gestor de Pedidos (KDS)
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                realtimeBadge.tone === "live"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : realtimeBadge.tone === "reconnecting"
                  ? "border-amber-300 bg-amber-50 text-amber-800"
                  : "border-gray-200 bg-gray-100 text-gray-600"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  realtimeBadge.tone === "live"
                    ? "bg-emerald-500"
                    : realtimeBadge.tone === "reconnecting"
                    ? "animate-pulse bg-amber-500"
                    : "bg-gray-400"
                }`}
              />
              {realtimeBadge.label}
            </span>
            <Link
              href="/admin/caixa"
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold transition ${
                openCashRegister
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                  : "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
              }`}
              title="Gerenciar abertura e fechamento de caixa"
            >
              {openCashRegister ? (
                <>
                  <Unlock className="h-3 w-3" />
                  Caixa Aberto
                </>
              ) : (
                <>
                  <Lock className="h-3 w-3" />
                  Caixa Fechado
                </>
              )}
            </Link>
            {pendingCount > 0 ? (
              <Badge variant="danger">{pendingCount} pendente(s)</Badge>
            ) : null}
          </div>
          <p className="mt-0.5 text-xs text-gray-500">
            Pedidos da vitrine, iFood e balcão/PDV em tempo real. Atalho PDV: F2 ou Ctrl+K.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            disabled={cashRegisterLoaded && !openCashRegister}
            onClick={() => setPosOpen(true)}
            title={
              cashRegisterLoaded && !openCashRegister
                ? "Abra o caixa em /admin/caixa antes de lançar pedidos"
                : "Abrir lançamento rápido (F2 ou Ctrl+K)"
            }
            className="min-h-[38px] bg-zinc-900 px-3.5 text-xs font-semibold text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            Novo Pedido (Balcão)
          </Button>

          <div className="relative w-44 sm:w-48">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="#pedido, mesa ou cliente"
              className="min-h-[38px] pl-8 text-xs"
            />
          </div>

          <div className="flex rounded-md border border-black/12 bg-gray-50 p-0.5 text-xs font-medium">
            <button
              type="button"
              onClick={() => setView("today")}
              className={`rounded px-2.5 py-1.5 cursor-pointer ${
                view === "today"
                  ? "bg-white text-gray-900 shadow-xs"
                  : "text-gray-500"
              }`}
            >
              Hoje
            </button>
            <button
              type="button"
              onClick={() => setView("all")}
              className={`rounded px-2.5 py-1.5 cursor-pointer ${
                view === "all"
                  ? "bg-white text-gray-900 shadow-xs"
                  : "text-gray-500"
              }`}
            >
              Todos
            </button>
            <button
              type="button"
              onClick={() => setView("pay_later")}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 cursor-pointer ${
                view === "pay_later"
                  ? "bg-white text-amber-900 shadow-xs"
                  : "text-gray-600"
              }`}
            >
              <span>Comandas Abertas</span>
              <span
                className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                  payLaterOrders.length > 0
                    ? "bg-amber-500 text-white"
                    : "bg-gray-200 text-gray-600"
                }`}
              >
                {payLaterOrders.length}
              </span>
            </button>
          </div>

          <Button
            type="button"
            variant={autoPrintEnabled ? "default" : "outline"}
            size="sm"
            onClick={toggleAutoPrint}
            title="Imprimir automaticamente ao Preparar (Cozinha) e Despachar/Concluir (Cliente)"
          >
            <Printer className="h-3.5 w-3.5" />
            {autoPrintEnabled ? "Auto-impressão: ON" : "Auto-impressão: OFF"}
          </Button>

          <Button
            type="button"
            variant={soundEnabled ? "default" : "outline"}
            size="sm"
            onClick={() => {
              const next = !soundEnabled;
              setSoundEnabled(next);
              if (next) playOrderChime();
            }}
          >
            {soundEnabled ? (
              <>
                <Volume2 className="h-3.5 w-3.5" />
                Som ativo
              </>
            ) : (
              <>
                <VolumeX className="h-3.5 w-3.5" />
                Silenciado
              </>
            )}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fetchOrders()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Atualizar
          </Button>
        </div>
      </div>

      {cashRegisterLoaded && !openCashRegister ? (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-center gap-2 font-medium">
            <Lock className="h-4 w-4 shrink-0 text-rose-600" />
            <span>
              <strong>Caixa fechado:</strong> a vitrine pública e o PDV/Balcão
              estão bloqueados para novos pedidos até a abertura do caixa.
            </span>
          </div>
          <Link
            href="/admin/caixa"
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md bg-rose-700 px-3 py-1.5 font-semibold text-white hover:bg-rose-800"
          >
            <Unlock className="h-3.5 w-3.5" />
            Abrir Caixa
          </Link>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700"
        >
          {error}
        </div>
      ) : null}

      {activeGpsCouriers.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800">
            <MapPin className="h-3.5 w-3.5" />
            Motoboys em rota (GPS):
          </span>
          {activeGpsCouriers.map(({ courier, location, ageMin }) => (
            <a
              key={courier.id}
              href={buildGoogleMapsCoordsUrl(location.lat, location.lng)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-white px-2.5 py-1 font-medium text-emerald-900 hover:bg-emerald-100"
            >
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              {courier.full_name}
              <span className="text-[10px] text-emerald-700">
                ({ageMin <= 0 ? "agora" : `${ageMin}m`}) • Ver mapa
              </span>
            </a>
          ))}
        </div>
      ) : null}

      {/* Main Content: either A Receber view or 4 Kanban Columns */}
      {loading ? (
        <div className="rounded-xl border border-black/10 bg-white p-10 text-center text-sm text-gray-500">
          Carregando pedidos...
        </div>
      ) : view === "pay_later" ? (
        <section className="space-y-4">
          <div className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-600 text-white">
                <Clock3 className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-amber-950">
                  Comandas Abertas (Consumo no Local)
                </h2>
                <p className="text-xs text-amber-800">
                  {payLaterOrders.length} comanda(s) em aberto aguardando fechamento no caixa.
                </p>
              </div>
            </div>
            <div className="text-left sm:text-right">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">
                Total em Comandas
              </p>
              <p className="text-xl font-bold text-amber-950">
                {formatBRL(payLaterTotal)}
              </p>
            </div>
          </div>

          {filteredPayLater.length === 0 ? (
            <div className="rounded-xl border border-black/10 bg-white p-10 text-center text-sm text-gray-500">
              Nenhuma comanda aberta no momento.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {filteredPayLater.map((order) => (
                <article
                  key={order.id}
                  className="flex flex-col justify-between rounded-xl border border-amber-300 bg-white p-4 shadow-xs space-y-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-base font-bold text-gray-900">
                            #{order.display_number}
                          </span>
                          <span className="inline-flex items-center rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                            Comanda Aberta
                          </span>
                          <Badge variant="neutral">
                            {getDeliveryModeLabel(order)}
                          </Badge>
                        </div>
                        <p className="mt-0.5 text-[11px] text-gray-500">
                          {formatMaceioDateTime(order.created_at)} •{" "}
                          {getOrderStatusLabel(order.status)}
                        </p>
                      </div>
                      <span className="text-base font-bold text-amber-900">
                        {formatBRL(order.total)}
                      </span>
                    </div>

                    <div className="border-t border-gray-100 pt-2 text-xs">
                      <p className="font-semibold text-gray-900">
                        {order.customer_name}
                      </p>
                      {order.customer_phone ? (
                        <p className="text-gray-500">{order.customer_phone}</p>
                      ) : null}
                      {order.payment_notes ? (
                        <p className="mt-1 rounded bg-amber-50 px-2 py-1 text-[11px] text-amber-900">
                          Obs: {order.payment_notes}
                        </p>
                      ) : null}
                    </div>

                    <ul className="space-y-1 rounded-md bg-gray-50 p-2 text-xs text-gray-700">
                      {order.items.slice(0, 3).map((item) => (
                        <li key={item.id} className="truncate">
                          <strong>{item.quantity}x</strong> {item.product_name}
                        </li>
                      ))}
                      {order.items.length > 3 ? (
                        <li className="text-[11px] text-gray-500">
                          + {order.items.length - 3} item(ns)...
                        </li>
                      ) : null}
                    </ul>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setSettleTarget(order)}
                      className="min-h-[38px] flex-1 bg-emerald-700 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      <DollarSign className="h-3.5 w-3.5" />
                      Fechar Comanda
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setDetailOrder(order)}
                      className="min-h-[38px] text-xs"
                    >
                      Detalhes
                    </Button>
                    <a
                      href={buildReceiptUrl(order.id, "delivery", true)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Imprimir cupom da comanda"
                      className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-md border border-black/12 bg-white px-2.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
                    >
                      <Printer className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((col) => {
            const colOrders = filteredOrders.filter(
              (o) => o.status === col.status
            );

            return (
              <section
                key={col.status}
                className={`flex min-h-[360px] flex-col rounded-xl border border-black/10 border-t-4 ${col.accent} bg-gray-50/70`}
              >
                <div className="flex items-center justify-between border-b border-black/[0.06] bg-white px-3.5 py-2.5 rounded-t-lg">
                  <h2 className="text-sm font-semibold text-gray-800">
                    {col.title}
                  </h2>
                  <Badge variant="neutral">{colOrders.length}</Badge>
                </div>

                <div className="flex-1 space-y-3 p-3">
                  {colOrders.length === 0 ? (
                    <p className="py-10 text-center text-xs text-gray-400">
                      Nenhum pedido nesta coluna
                    </p>
                  ) : (
                    colOrders.map((order) => {
                      const nextStatus = getNextPrimaryStatus(
                        order.status,
                        order.delivery_type
                      );
                      const isUpdating = updatingOrderId === order.id;
                      const isPayLater = order.payment_status === "PAY_LATER";
                      const isOverdue = isOrderPendingOverdue(order, nowMs);

                      return (
                        <article
                          key={order.id}
                          className={`rounded-lg border border-black/10 bg-white p-3 shadow-xs space-y-2.5 ${
                            isOverdue ? "ring-2 ring-red-400/80" : ""
                          } ${
                            order.origin === "IFOOD"
                              ? "border-l-4 border-l-red-600"
                              : order.origin === "COUNTER"
                              ? "border-l-4 border-l-indigo-600"
                              : ""
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-base font-bold text-gray-900">
                                  #{order.display_number}
                                </span>
                                {order.origin === "IFOOD" ? (
                                  <span className="inline-flex items-center rounded-full bg-red-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                                    iFood
                                  </span>
                                ) : order.origin === "COUNTER" ? (
                                  <span className="inline-flex items-center rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                                    Balcão
                                  </span>
                                ) : (
                                  <Badge variant="secondary">Próprio</Badge>
                                )}
                                {isPayLater ? (
                                  <span className="inline-flex items-center rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                                    Comanda Aberta
                                  </span>
                                ) : null}
                                {isOverdue ? (
                                  <span className="inline-flex animate-pulse items-center rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                                    +5 min sem resposta
                                  </span>
                                ) : null}
                                {order.origin === "IFOOD" &&
                                order.external_id ? (
                                  <span className="font-mono text-[10px] text-gray-400">
                                    #{order.external_id.slice(-6)}
                                  </span>
                                ) : null}
                              </div>
                              <p className="mt-0.5 flex items-center gap-1 text-[11px] text-gray-500">
                                <Clock className="h-3 w-3" />
                                {formatMaceioTime(order.created_at)} •{" "}
                                {getDeliveryModeLabel(order)}
                              </p>
                            </div>

                            <span className="text-sm font-bold text-gray-900">
                              {formatBRL(order.total)}
                            </span>
                          </div>

                          <div className="border-t border-gray-100 pt-2 text-xs">
                            <p className="font-semibold text-gray-800">
                              {order.customer_name}
                            </p>
                            <p className="text-gray-500">
                              {order.customer_phone || "Sem telefone"}
                              {order.address_json?.neighborhood_name
                                ? ` • ${order.address_json.neighborhood_name}`
                                : ""}
                            </p>
                          </div>

                          <ul className="space-y-1 rounded-md bg-gray-50 p-2 text-xs text-gray-700">
                            {order.items.slice(0, 3).map((item) => (
                              <li key={item.id} className="truncate">
                                <strong>{item.quantity}x</strong>{" "}
                                {item.product_name}
                              </li>
                            ))}
                            {order.items.length > 3 ? (
                              <li className="text-[11px] text-gray-500">
                                + {order.items.length - 3} item(ns)...
                              </li>
                            ) : null}
                          </ul>

                          <div className="flex items-center justify-between text-[11px] text-gray-600">
                            <span>
                              Pgto:{" "}
                              <strong>
                                {getPaymentShortLabel(order.payment_method)}
                              </strong>
                              {order.change_for
                                ? ` (Troco ${formatBRL(order.change_for)})`
                                : ""}
                            </span>
                            <button
                              type="button"
                              onClick={() => setDetailOrder(order)}
                              className="font-semibold text-blue-600 hover:underline cursor-pointer"
                            >
                              Detalhes
                            </button>
                          </div>

                          {/* Assign Courier for DELIVERY orders */}
                          {order.delivery_type === "DELIVERY" &&
                          order.status !== "CONCLUDED" &&
                          order.status !== "CANCELLED" ? (
                            <div>
                              <label className="mb-1 flex items-center gap-1 text-[11px] font-medium text-gray-600">
                                <Bike className="h-3 w-3" />
                                Motoboy
                              </label>
                              <select
                                value={order.courier_id ?? ""}
                                disabled={isUpdating}
                                onChange={(e) =>
                                  updateOrder(order, {
                                    courier_id: e.target.value || null,
                                  })
                                }
                                className="h-9 w-full rounded-md border border-black/12 bg-white px-2 text-xs text-gray-800"
                              >
                                <option value="">Sem entregador atribuído</option>
                                {couriers.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.full_name}
                                  </option>
                                ))}
                              </select>
                              {order.status === "DISPATCHED" &&
                              order.courier_id &&
                              locationByCourier.get(order.courier_id) ? (
                                <a
                                  href={buildGoogleMapsCoordsUrl(
                                    locationByCourier.get(order.courier_id)!
                                      .lat,
                                    locationByCourier.get(order.courier_id)!.lng
                                  )}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 hover:underline"
                                >
                                  <MapPin className="h-3 w-3" />
                                  Ver localização GPS ao vivo
                                </a>
                              ) : null}
                            </div>
                          ) : null}

                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {isPayLater && order.status !== "CANCELLED" ? (
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => setSettleTarget(order)}
                                className="min-h-[36px] bg-emerald-700 text-xs text-white hover:bg-emerald-800"
                              >
                                <DollarSign className="h-3.5 w-3.5" />
                                Fechar Comanda
                              </Button>
                            ) : null}

                            {nextStatus ? (
                              <Button
                                type="button"
                                size="sm"
                                disabled={isUpdating}
                                onClick={() =>
                                  updateOrder(order, { status: nextStatus })
                                }
                                className="min-h-[36px] flex-1 bg-zinc-900 text-xs text-white hover:bg-zinc-800"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {nextStatus === "PREPARING"
                                  ? "Preparar"
                                  : nextStatus === "DISPATCHED"
                                  ? "Despachar"
                                  : "Concluir"}
                              </Button>
                            ) : null}

                            <a
                              href={buildReceiptUrl(order.id, "kitchen", true)}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Reimprimir Comanda da Cozinha 80mm"
                              className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-md border border-black/12 bg-white px-2 text-xs font-medium text-gray-700 hover:bg-gray-50"
                            >
                              <Printer className="h-3.5 w-3.5" />
                              Cozinha
                            </a>

                            <a
                              href={buildReceiptUrl(order.id, "delivery", true)}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Reimprimir Cupom Cliente/Motoboy 80mm"
                              className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-md border border-black/12 bg-white px-2 text-xs font-medium text-gray-700 hover:bg-gray-50"
                            >
                              <Printer className="h-3.5 w-3.5" />
                              Cliente
                            </a>

                            {order.status !== "CONCLUDED" &&
                            order.status !== "CANCELLED" ? (
                              <button
                                type="button"
                                disabled={isUpdating}
                                onClick={() =>
                                  updateOrder(order, { status: "CANCELLED" })
                                }
                                title="Cancelar pedido"
                                className="inline-flex min-h-[36px] items-center justify-center rounded-md border border-rose-200 px-2 text-xs font-medium text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                              </button>
                            ) : null}
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Optional Cancelled Section */}
      {view !== "pay_later" && cancelledOrders.length > 0 ? (
        <div className="rounded-xl border border-black/10 bg-white p-3">
          <button
            type="button"
            onClick={() => setShowCancelled((prev) => !prev)}
            className="text-xs font-semibold text-gray-600 hover:text-gray-900 cursor-pointer"
          >
            {showCancelled ? "Ocultar" : "Mostrar"} cancelados (
            {cancelledOrders.length})
          </button>
          {showCancelled ? (
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {cancelledOrders.map((order) => (
                <div
                  key={order.id}
                  className="rounded-lg border border-rose-200 bg-rose-50/50 p-3 text-xs"
                >
                  <div className="flex justify-between font-semibold text-rose-800">
                    <span>#{order.display_number}</span>
                    <span>{formatBRL(order.total)}</span>
                  </div>
                  <p className="mt-1 text-gray-700">{order.customer_name}</p>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Order Details Modal */}
      <BottomSheetModal
        open={Boolean(detailOrder)}
        onOpenChange={(open) => {
          if (!open) setDetailOrder(null);
        }}
        title={
          detailOrder ? `Pedido #${detailOrder.display_number}` : "Detalhes"
        }
      >
        {detailOrder ? (
          <div className="max-h-[80dvh] overflow-y-auto p-5 space-y-4">
            <div className="pr-8">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-bold text-gray-900">
                  Pedido #{detailOrder.display_number}
                </h3>
                <Badge variant="neutral">
                  {getOrderStatusLabel(detailOrder.status)}
                </Badge>
                {detailOrder.payment_status === "PAY_LATER" ? (
                  <span className="inline-flex items-center rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                    Comanda Aberta
                  </span>
                ) : detailOrder.payment_status === "PAID" ? (
                  <Badge variant="success">Pago</Badge>
                ) : null}
              </div>
              <p className="mt-1 text-xs text-gray-500">
                Recebido em {formatMaceioDateTime(detailOrder.created_at)}
              </p>
            </div>

            <div className="rounded-lg bg-gray-50 p-3 text-xs space-y-1">
              <p>
                <strong>Cliente:</strong> {detailOrder.customer_name}
              </p>
              {detailOrder.customer_phone ? (
                <p>
                  <strong>Telefone:</strong> {detailOrder.customer_phone}
                </p>
              ) : null}
              {detailOrder.address_json ? (
                <p>
                  <strong>Endereço:</strong> {detailOrder.address_json.street},{" "}
                  {detailOrder.address_json.number}{" "}
                  {detailOrder.address_json.complement
                    ? `(${detailOrder.address_json.complement})`
                    : ""}{" "}
                  — {detailOrder.address_json.neighborhood_name}
                </p>
              ) : (
                <p>
                  <strong>Modalidade:</strong>{" "}
                  {getDeliveryModeLabel(detailOrder)}
                </p>
              )}
              {detailOrder.payment_notes ? (
                <p>
                  <strong>Obs. Pagamento:</strong> {detailOrder.payment_notes}
                </p>
              ) : null}
            </div>

            <div className="divide-y divide-gray-200 rounded-lg border border-gray-200">
              {detailOrder.items.map((item) => (
                <div key={item.id} className="p-3 text-xs">
                  <div className="flex justify-between font-semibold text-gray-800">
                    <span>
                      {item.quantity}x {item.product_name}
                    </span>
                    <span>{formatBRL(item.unit_price * item.quantity)}</span>
                  </div>
                  {item.addons_json.length > 0 ? (
                    <ul className="mt-1 text-gray-600 space-y-0.5">
                      {item.addons_json.map((addon, idx) => (
                        <li key={idx}>
                          + {addon.group_name}: {addon.item_name}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {item.notes ? (
                    <p className="mt-1 italic text-gray-500">
                      Obs: {item.notes}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>

            <div className="space-y-1 border-t border-gray-200 pt-3 text-xs">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>{formatBRL(detailOrder.subtotal)}</span>
              </div>
              {detailOrder.discount_amount > 0 ? (
                <div className="flex justify-between text-emerald-700">
                  <span>
                    Desconto (
                    {detailOrder.coupon_code === "MANUAL"
                      ? "Manual"
                      : detailOrder.coupon_code}
                    )
                  </span>
                  <span>-{formatBRL(detailOrder.discount_amount)}</span>
                </div>
              ) : null}
              <div className="flex justify-between">
                <span>Taxa de entrega</span>
                <span>{formatBRL(detailOrder.delivery_fee)}</span>
              </div>
              <div className="flex justify-between text-sm font-bold text-gray-900 pt-1">
                <span>Total</span>
                <span>{formatBRL(detailOrder.total)}</span>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              {detailOrder.payment_status === "PAY_LATER" &&
              detailOrder.status !== "CANCELLED" ? (
                <Button
                  type="button"
                  onClick={() => {
                    const target = detailOrder;
                    setDetailOrder(null);
                    setSettleTarget(target);
                  }}
                  className="min-h-[44px] w-full bg-emerald-700 text-sm font-semibold text-white hover:bg-emerald-800"
                >
                  <DollarSign className="h-4 w-4" />
                  Fechar Comanda (Registrar Pagamento)
                </Button>
              ) : null}

              <div className="grid grid-cols-2 gap-2">
                <a
                  href={buildReceiptUrl(detailOrder.id, "kitchen", true)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-[44px] items-center justify-center gap-2 rounded-md border border-zinc-900 bg-white px-3 text-xs font-semibold text-zinc-900 hover:bg-zinc-50"
                >
                  <Printer className="h-4 w-4" />
                  Comanda Cozinha
                </a>
                <a
                  href={buildReceiptUrl(detailOrder.id, "delivery", true)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-zinc-900 px-3 text-xs font-semibold text-white hover:bg-zinc-800"
                >
                  <Printer className="h-4 w-4" />
                  Cupom Cliente/Motoboy
                </a>
              </div>
            </div>
          </div>
        ) : null}
      </BottomSheetModal>

      {/* POS Quick Order Modal */}
      <PosOrderModal
        open={posOpen}
        onOpenChange={setPosOpen}
        isCashRegisterOpen={!cashRegisterLoaded || Boolean(openCashRegister)}
        onOrderCreated={() => fetchOrders({ silent: true })}
      />

      {/* Settle Payment Modal */}
      <SettlePaymentModal
        order={settleTarget}
        onOpenChange={(open) => {
          if (!open) setSettleTarget(null);
        }}
        onSettled={() => fetchOrders({ silent: true })}
      />
    </div>
  );
}
