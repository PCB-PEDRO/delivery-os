"use client";

import * as React from "react";
import {
  AlertTriangle,
  Bike,
  CheckCircle2,
  ChevronDown,
  Clock,
  Clock3,
  DollarSign,
  Lock,
  MapPin,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Smartphone,
  Unlock,
  Volume2,
  VolumeX,
  XCircle,
  Zap,
} from "lucide-react";
import Link from "next/link";
import type { OrderWithItems } from "@/app/api/admin/orders/route";
import { AddOrderItemsModal } from "@/components/admin/add-order-items-modal";
import { CourierLiveMapModal } from "@/components/admin/courier-live-map-modal";
import { EditOrderItemModal } from "@/components/admin/edit-order-item-modal";
import {
  playOrderChime,
  playUrgentOrderChime,
} from "@/components/admin/order-sound";
import { PosOrderModal } from "@/components/admin/pos-order-modal";
import { SettlePaymentModal } from "@/components/admin/settle-payment-modal";
import { printUrlViaHiddenIframe } from "@/components/admin/silent-iframe-printer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BottomSheetModal } from "@/components/ui/modal-sheet";
import { formatSelectedAddonLabel } from "@/lib/domain/addons";
import {
  detectNewOrders,
  findOverduePendingOrders,
  getRealtimeBadgeMeta,
  isOrderPendingOverdue,
  mapSupabaseChannelStatus,
  selectOrdersEligibleForAutoAccept,
  type RealtimeConnectionState,
} from "@/lib/domain/kds-realtime";
import {
  buildAcceptedOrderPrintJobs,
  buildAdditionPrintEventKey,
  buildOrderItemFingerprint,
  buildOrderPrintEventKey,
  DEFAULT_KITCHEN_AUTO_PRINT_SETTINGS,
  detectKitchenAutoPrintJobs,
  KITCHEN_AUTO_PRINT_SETTINGS_KEY,
  KITCHEN_PRINTED_EVENTS_KEY,
  parseKitchenAutoPrintSettings,
  parsePrintedEventsMap,
  prunePrintedEventsMap,
  SequentialPrintQueue,
  type KitchenAutoPrintSettings,
  type KitchenPrintJob,
  type KitchenPrintSnapshot,
} from "@/lib/domain/kitchen-print-queue";
import {
  formatMaceioDateTime,
  formatMaceioTime,
  getNextPrimaryStatus,
  getOrderStatusLabel,
  isOrderOpenForItemAppend,
} from "@/lib/domain/order-status";
import {
  buildReceiptUrl,
  getAutoPrintReceiptTypesForTransition,
} from "@/lib/domain/receipt";
import {
  buildRemotePrintQueueJobs,
  isRemotePrintJobFresh,
} from "@/lib/domain/remote-print-jobs";
import { createClient } from "@/lib/supabase/client";
import { hasPublicSupabaseEnv } from "@/lib/supabase/config";
import { formatBRL } from "@/lib/utils/currency";
import type {
  CourierLocation,
  OrderStatus,
  PrintJob,
  Profile,
} from "@/types/database";

type KdsTab = "operation" | "dispatched" | "pay_later" | "concluded";

const OPERATION_COLUMNS: {
  id: "PENDING" | "PREPARING";
  statuses: OrderStatus[];
  title: string;
  accent: string;
}[] = [
  {
    id: "PENDING",
    statuses: ["PENDING"],
    title: "Novos",
    accent: "border-t-amber-500",
  },
  {
    id: "PREPARING",
    statuses: ["PREPARING", "READY"],
    title: "Em Preparo",
    accent: "border-t-blue-500",
  },
];

function getPaymentShortLabel(method: string): string {
  if (method === "PIX") return "PIX";
  if (method === "CARD_ON_DELIVERY") return "Cartão";
  if (method === "PAY_LATER") return "Comanda Aberta";
  return "Dinheiro";
}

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

interface KdsOrderCardProps {
  order: OrderWithItems;
  couriers: Profile[];
  locationByCourier: Map<string, CourierLocation>;
  isUpdating: boolean;
  isOverdue: boolean;
  isCashOpen: boolean;
  requireCourierOnDispatch: boolean;
  enableWaiterReadyAlert: boolean;
  showFullDate?: boolean;
  onUpdateOrder: (
    order: Pick<OrderWithItems, "id" | "display_number" | "delivery_type">,
    payload: { status?: OrderStatus; courier_id?: string | null }
  ) => void;
  onOpenDetail: (order: OrderWithItems) => void;
  onOpenSettle: (order: OrderWithItems) => void;
  onOpenAddItems: (order: OrderWithItems) => void;
  onOpenEditOrder: (order: OrderWithItems) => void;
  onOpenLiveMap: (orderId: string) => void;
  onPrintReceipt: (order: OrderWithItems, type: "kitchen" | "delivery") => void;
}

function KdsOrderCard({
  order,
  couriers,
  locationByCourier,
  isUpdating,
  isOverdue,
  isCashOpen,
  requireCourierOnDispatch,
  enableWaiterReadyAlert,
  showFullDate = false,
  onUpdateOrder,
  onOpenDetail,
  onOpenSettle,
  onOpenAddItems,
  onOpenEditOrder,
  onOpenLiveMap,
  onPrintReceipt,
}: KdsOrderCardProps) {
  const nextStatus = getNextPrimaryStatus(order.status, order.delivery_type);
  const isPayLater = order.payment_status === "PAY_LATER";
  const isReady = order.status === "READY";
  const canAppendItems = isOrderOpenForItemAppend(order);
  const canEditOrder =
    order.status === "PENDING" ||
    order.status === "PREPARING" ||
    order.status === "READY";
  const hideLocalReadyButton =
    !enableWaiterReadyAlert &&
    isPayLater &&
    order.delivery_type !== "DELIVERY" &&
    order.status === "PREPARING";
  const needsCourierToDispatch =
    requireCourierOnDispatch &&
    order.delivery_type === "DELIVERY" &&
    nextStatus === "DISPATCHED" &&
    !order.courier_id;

  return (
    <article
      className={`flex flex-col justify-between rounded-lg border border-black/10 bg-white p-3.5 shadow-xs space-y-2.5 ${
        isOverdue
          ? "ring-2 ring-red-400/80"
          : isReady
          ? "ring-2 ring-emerald-500/80 bg-emerald-50/30"
          : ""
      } ${
        order.origin === "IFOOD"
          ? "border-l-4 border-l-red-600"
          : order.origin === "99FOOD"
          ? "border-l-4 border-l-amber-400"
          : order.origin === "COUNTER"
          ? "border-l-4 border-l-indigo-600"
          : ""
      }`}
    >
      <div className="space-y-2.5">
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
              ) : order.origin === "99FOOD" ? (
                <span className="inline-flex items-center rounded-full bg-amber-400 px-2.5 py-0.5 text-[11px] font-extrabold text-zinc-950">
                  99Food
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
              {isReady ? (
                <span className="inline-flex items-center rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                  Pronto p/ Retirar
                </span>
              ) : null}
              {isOverdue ? (
                <span className="inline-flex animate-pulse items-center rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                  +5 min sem resposta
                </span>
              ) : null}
              {(order.origin === "IFOOD" || order.origin === "99FOOD") &&
              order.external_id ? (
                <span className="font-mono text-[10px] text-gray-400">
                  #{order.external_id.slice(-6)}
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 flex items-center gap-1 text-[11px] text-gray-500">
              <Clock className="h-3 w-3" />
              {showFullDate
                ? formatMaceioDateTime(order.created_at)
                : formatMaceioTime(order.created_at)}{" "}
              • {getDeliveryModeLabel(order)}
            </p>
          </div>

          <span className="text-sm font-bold text-gray-900">
            {formatBRL(order.total)}
          </span>
        </div>

        <div className="border-t border-gray-100 pt-2 text-xs">
          <p className="font-semibold text-gray-800">{order.customer_name}</p>
          <p className="text-gray-500">
            {order.customer_phone || "Sem telefone"}
            {order.address_json?.neighborhood_name
              ? ` • ${order.address_json.neighborhood_name}`
              : ""}
          </p>
          {order.payment_notes ? (
            <p className="mt-1 rounded bg-amber-50 px-2 py-1 text-[11px] text-amber-900">
              Obs: {order.payment_notes}
            </p>
          ) : null}
        </div>

        <ul className="space-y-1 rounded-md bg-gray-50 p-2 text-xs text-gray-700">
          {order.items.slice(0, 4).map((item) => (
            <li key={item.id} className="space-y-0.5">
              <div className="truncate">
                <strong>{item.quantity}x</strong> {item.product_name}
              </div>
              {item.addons_json.length > 0 ? (
                <p className="truncate pl-2 text-[11px] text-gray-500">
                  +{" "}
                  {item.addons_json
                    .map((a) => formatSelectedAddonLabel(a, item.addons_json))
                    .join(", ")}
                </p>
              ) : null}
              {item.notes ? (
                <p className="truncate pl-2 italic text-[11px] text-amber-800">
                  Obs: {item.notes}
                </p>
              ) : null}
            </li>
          ))}
          {order.items.length > 4 ? (
            <li className="text-[11px] text-gray-500">
              + {order.items.length - 4} item(ns)...
            </li>
          ) : null}
        </ul>

        <div className="flex items-center justify-between text-[11px] text-gray-600">
          <span>
            Pgto: <strong>{getPaymentShortLabel(order.payment_method)}</strong>
            {order.change_for
              ? ` (Troco ${formatBRL(order.change_for)})`
              : ""}
          </span>
          <button
            type="button"
            onClick={() => onOpenDetail(order)}
            className="font-semibold text-blue-600 hover:underline cursor-pointer"
          >
            Detalhes
          </button>
        </div>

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
                onUpdateOrder(order, {
                  courier_id: e.target.value || null,
                })
              }
              className={`h-9 w-full rounded-md border px-2 text-xs text-gray-800 ${
                needsCourierToDispatch
                  ? "border-amber-400 bg-amber-50/40"
                  : "border-black/12 bg-white"
              }`}
            >
              <option value="">Sem entregador atribuído</option>
              {couriers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.full_name}
                </option>
              ))}
            </select>
            {needsCourierToDispatch ? (
              <p className="mt-1 text-[11px] font-medium text-amber-700">
                Selecione um motoboy para despachar
              </p>
            ) : null}
            {order.delivery_type === "DELIVERY" &&
            order.status === "DISPATCHED" ? (
              order.courier_id ? (
                <button
                  type="button"
                  onClick={() => onOpenLiveMap(order.id)}
                  className="mt-1.5 inline-flex min-h-[32px] items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 transition hover:bg-emerald-100 cursor-pointer"
                >
                  <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                  Localização
                  {locationByCourier.get(order.courier_id) ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  ) : null}
                </button>
              ) : (
                <p className="mt-1.5 text-[11px] font-medium text-gray-500">
                  Saiu para entrega (sem motoboy vinculado)
                </p>
              )
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-1.5 pt-1">
        {isPayLater && order.status !== "CANCELLED" ? (
          <Button
            type="button"
            size="sm"
            onClick={() => onOpenSettle(order)}
            className="min-h-[36px] bg-emerald-700 text-xs text-white hover:bg-emerald-800"
          >
            <DollarSign className="h-3.5 w-3.5" />
            Fechar Comanda
          </Button>
        ) : null}

        {nextStatus && !hideLocalReadyButton ? (
          <Button
            type="button"
            size="sm"
            disabled={isUpdating || needsCourierToDispatch}
            title={
              needsCourierToDispatch
                ? "Selecione um motoboy para despachar"
                : undefined
            }
            onClick={() => onUpdateOrder(order, { status: nextStatus })}
            className={`min-h-[36px] flex-1 text-xs text-white ${
              enableWaiterReadyAlert &&
              nextStatus === "CONCLUDED" &&
              order.delivery_type !== "DELIVERY" &&
              order.status === "PREPARING"
                ? "bg-emerald-700 hover:bg-emerald-800"
                : "bg-zinc-900 hover:bg-zinc-800"
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {nextStatus === "PREPARING"
              ? "Preparar"
              : nextStatus === "DISPATCHED"
              ? "Despachar"
              : enableWaiterReadyAlert &&
                nextStatus === "CONCLUDED" &&
                order.delivery_type !== "DELIVERY" &&
                order.status === "PREPARING"
              ? "Pronto"
              : "Concluir"}
          </Button>
        ) : null}

        {canEditOrder ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isUpdating}
            onClick={() => onOpenEditOrder(order)}
            title="Editar observações ou opcionais"
            className="min-h-[36px] border-black/15 px-2.5 text-xs font-semibold text-gray-800"
          >
            <Pencil className="h-3.5 w-3.5" />
            Editar
          </Button>
        ) : null}

        {canAppendItems ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!isCashOpen}
            onClick={() => onOpenAddItems(order)}
            title={
              isCashOpen
                ? "Adicionar novos itens a este pedido"
                : "Abra o caixa para adicionar itens"
            }
            className="min-h-[36px] border-black/15 px-2.5 text-xs font-semibold text-gray-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Itens
          </Button>
        ) : null}

        <button
          type="button"
          onClick={() => onPrintReceipt(order, "kitchen")}
          title="Reimprimir Comanda da Cozinha 80mm"
          className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-md border border-black/12 bg-white px-2 text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
        >
          <Printer className="h-3.5 w-3.5" />
          Cozinha
        </button>

        <button
          type="button"
          onClick={() => onPrintReceipt(order, "delivery")}
          title="Reimprimir Cupom Cliente/Motoboy 80mm"
          className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-md border border-black/12 bg-white px-2 text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
        >
          <Printer className="h-3.5 w-3.5" />
          Cliente
        </button>

        {order.status !== "CONCLUDED" && order.status !== "CANCELLED" ? (
          <button
            type="button"
            disabled={isUpdating}
            onClick={() => onUpdateOrder(order, { status: "CANCELLED" })}
            title="Cancelar pedido"
            className="inline-flex min-h-[36px] items-center justify-center rounded-md border border-rose-200 px-2 text-xs font-medium text-rose-600 hover:bg-rose-50 cursor-pointer"
          >
            <XCircle className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
    </article>
  );
}

interface KdsBoardProps {
  requireCourierOnDispatch?: boolean;
  enableWaiterReadyAlert?: boolean;
  initialAutoAcceptOrders?: boolean;
}

export function KdsBoard({
  requireCourierOnDispatch = true,
  enableWaiterReadyAlert = false,
  initialAutoAcceptOrders = false,
}: KdsBoardProps) {
  const [orders, setOrders] = React.useState<OrderWithItems[]>([]);
  const [payLaterOrders, setPayLaterOrders] = React.useState<OrderWithItems[]>(
    []
  );
  const [payLaterTotal, setPayLaterTotal] = React.useState(0);
  const [couriers, setCouriers] = React.useState<Profile[]>([]);
  const [courierLocations, setCourierLocations] = React.useState<
    CourierLocation[]
  >([]);
  const [activeTab, setActiveTab] = React.useState<KdsTab>("operation");
  const [dateScope, setDateScope] = React.useState<"today" | "all">("today");
  const [search, setSearch] = React.useState("");
  const [showCancelled, setShowCancelled] = React.useState(false);
  const [soundEnabled, setSoundEnabled] = React.useState(true);
  const [autoAcceptOrders, setAutoAcceptOrders] = React.useState(
    initialAutoAcceptOrders
  );
  const [togglingAutoAccept, setTogglingAutoAccept] = React.useState(false);
  const [realtimeState, setRealtimeState] =
    React.useState<RealtimeConnectionState>("CONNECTING");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [printToast, setPrintToast] = React.useState<string | null>(null);
  const [printError, setPrintError] = React.useState<{
    message: string;
    retryJob: KitchenPrintJob;
  } | null>(null);
  const [divergenceNotice, setDivergenceNotice] = React.useState<string | null>(
    null
  );
  const [updatingOrderId, setUpdatingOrderId] = React.useState<string | null>(
    null
  );
  const updatingOrderRef = React.useRef<string | null>(null);
  const [detailOrder, setDetailOrder] = React.useState<OrderWithItems | null>(
    null
  );
  const [posOpen, setPosOpen] = React.useState(false);
  const [settleTarget, setSettleTarget] = React.useState<OrderWithItems | null>(
    null
  );
  const [addItemsTarget, setAddItemsTarget] =
    React.useState<OrderWithItems | null>(null);
  const [editOrderTarget, setEditOrderTarget] =
    React.useState<OrderWithItems | null>(null);
  const [liveMapOrderId, setLiveMapOrderId] = React.useState<string | null>(
    null
  );
  const [autoPrintSettings, setAutoPrintSettings] =
    React.useState<KitchenAutoPrintSettings>(() => ({
      ...DEFAULT_KITCHEN_AUTO_PRINT_SETTINGS,
    }));
  const [autoPrintMenuOpen, setAutoPrintMenuOpen] = React.useState(false);
  const autoPrintBoxRef = React.useRef<HTMLDivElement>(null);
  const [nowMs, setNowMs] = React.useState(() => Date.now());
  const [openCashRegister, setOpenCashRegister] = React.useState<{
    id: string;
    opened_at: string;
    opening_balance: number;
  } | null>(null);
  const [cashRegisterLoaded, setCashRegisterLoaded] = React.useState(false);

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem(KITCHEN_AUTO_PRINT_SETTINGS_KEY);
      setAutoPrintSettings(parseKitchenAutoPrintSettings(saved));
    } catch {
      // Ignore storage errors
    }
  }, []);

  React.useEffect(() => {
    if (!autoPrintMenuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (
        autoPrintBoxRef.current &&
        !autoPrintBoxRef.current.contains(event.target as Node)
      ) {
        setAutoPrintMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [autoPrintMenuOpen]);

  const updateAutoPrintSettings = (
    updater: (prev: KitchenAutoPrintSettings) => KitchenAutoPrintSettings
  ) => {
    setAutoPrintSettings((prev) => {
      const next = updater(prev);
      try {
        window.localStorage.setItem(
          KITCHEN_AUTO_PRINT_SETTINGS_KEY,
          JSON.stringify(next)
        );
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const seenOrderIdsRef = React.useRef<Set<string> | null>(null);
  const kitchenSnapshotRef = React.useRef<KitchenPrintSnapshot | null>(null);
  const printedEventsRef = React.useRef<Record<string, number>>({});
  const soundEnabledRef = React.useRef(soundEnabled);
  const autoAcceptOrdersRef = React.useRef(autoAcceptOrders);
  const togglingAutoAcceptRef = React.useRef(false);
  const autoAcceptingOrderIdsRef = React.useRef<Set<string>>(new Set());
  const autoPrintSettingsRef = React.useRef(autoPrintSettings);
  const claimingRemoteJobIdsRef = React.useRef<Set<string>>(new Set());
  const ordersRef = React.useRef<OrderWithItems[]>(orders);
  const isCashOpenRef = React.useRef(Boolean(openCashRegister));
  const toastTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  const showPrintToast = React.useCallback((message: string) => {
    setPrintToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setPrintToast(null);
    }, 4000);
  }, []);

  const persistPrintedEvents = React.useCallback(
    (nextMap: Record<string, number>) => {
      const pruned = prunePrintedEventsMap(nextMap, Date.now());
      printedEventsRef.current = pruned;
      try {
        window.localStorage.setItem(
          KITCHEN_PRINTED_EVENTS_KEY,
          JSON.stringify(pruned)
        );
      } catch {
        // Ignore storage errors
      }
    },
    []
  );

  React.useEffect(() => {
    try {
      const raw = window.localStorage.getItem(KITCHEN_PRINTED_EVENTS_KEY);
      printedEventsRef.current = parsePrintedEventsMap(raw, Date.now());
    } catch {
      printedEventsRef.current = {};
    }
  }, []);

  const printQueueRef = React.useRef<SequentialPrintQueue<KitchenPrintJob> | null>(
    null
  );
  if (!printQueueRef.current) {
    printQueueRef.current = new SequentialPrintQueue<KitchenPrintJob>(
      async (job) => {
        const res = await printUrlViaHiddenIframe(job.url);
        if (!res.ok) {
          if (job.remotePrintJobId) {
            void fetch(`/api/admin/print-jobs/${job.remotePrintJobId}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ status: "FAILED" }),
            }).catch(() => {});
          }
          setPrintError({
            message: res.error,
            retryJob: job,
          });
        } else {
          setPrintError((prev) =>
            prev?.retryJob.eventKey === job.eventKey ? null : prev
          );
        }
      },
      {
        onJobStart: (job) => {
          showPrintToast(job.toastMessage);
        },
      }
    );
  }

  const enqueuePrintJobs = React.useCallback(
    (jobs: KitchenPrintJob[], options?: { playChime?: boolean }) => {
      if (jobs.length === 0) return;
      const updatedMap = { ...printedEventsRef.current };
      const now = Date.now();
      for (const job of jobs) {
        updatedMap[job.eventKey] = now;
      }
      persistPrintedEvents(updatedMap);
      if (options?.playChime && soundEnabledRef.current) {
        playOrderChime();
      }
      printQueueRef.current?.enqueue(jobs);
    },
    [persistPrintedEvents]
  );

  const handleManualReceiptPrint = React.useCallback(
    (order: OrderWithItems, type: "kitchen" | "delivery") => {
      setPrintError(null);
      const label =
        type === "kitchen"
          ? `Imprimindo comanda cozinha — Pedido #${order.display_number}`
          : `Imprimindo cupom cliente — Pedido #${order.display_number}`;
      printQueueRef.current?.enqueue([
        {
          eventKey: `manual:${type}:${order.id}:${Date.now()}`,
          kind: "NEW_ORDER",
          orderId: order.id,
          displayNumber: order.display_number,
          url: buildReceiptUrl(order.id, type, false),
          toastMessage: label,
        },
      ]);
    },
    []
  );

  React.useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);
  React.useEffect(() => {
    autoAcceptOrdersRef.current = autoAcceptOrders;
  }, [autoAcceptOrders]);
  React.useEffect(() => {
    autoPrintSettingsRef.current = autoPrintSettings;
  }, [autoPrintSettings]);
  React.useEffect(() => {
    ordersRef.current = orders;
  }, [orders]);
  React.useEffect(() => {
    isCashOpenRef.current = Boolean(openCashRegister);
  }, [openCashRegister]);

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

  const fetchOrdersRef = React.useRef<
    (options?: { silent?: boolean }) => Promise<void>
  >(async () => {});

  const fetchAndConsumeRemotePrintJobs = React.useCallback(async () => {
    const settings = autoPrintSettingsRef.current;
    if (!settings.enabled || !settings.printRemoteWaiterRequests) {
      return;
    }

    try {
      const res = await fetch(`/api/admin/print-jobs/pending?_t=${Date.now()}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const body = (await res.json()) as { printJobs?: PrintJob[] };
      const pendingJobs = body.printJobs ?? [];
      const nowMs = Date.now();

      for (const remoteJob of pendingJobs) {
        if (!isRemotePrintJobFresh(remoteJob, nowMs)) continue;
        if (claimingRemoteJobIdsRef.current.has(remoteJob.id)) continue;

        const queueJobs = buildRemotePrintQueueJobs(
          remoteJob,
          printedEventsRef.current,
          nowMs
        );
        if (queueJobs.length === 0) continue;

        claimingRemoteJobIdsRef.current.add(remoteJob.id);
        try {
          const claimRes = await fetch(`/api/admin/print-jobs/${remoteJob.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status: "PRINTED" }),
          });
          if (claimRes.status === 409) {
            // Already claimed by another KDS workstation
            continue;
          }
          if (!claimRes.ok) {
            continue;
          }

          enqueuePrintJobs(queueJobs);
        } finally {
          claimingRemoteJobIdsRef.current.delete(remoteJob.id);
        }
      }
    } catch {
      // Transient polling error ignored; next tick retries within 5 min window
    }
  }, [enqueuePrintJobs]);

  const fetchRemotePrintJobsRef = React.useRef(fetchAndConsumeRemotePrintJobs);
  React.useEffect(() => {
    fetchRemotePrintJobsRef.current = fetchAndConsumeRemotePrintJobs;
  }, [fetchAndConsumeRemotePrintJobs]);

  const autoAcceptPendingOrder = React.useCallback(
    async (order: OrderWithItems) => {
      if (autoAcceptingOrderIdsRef.current.has(order.id)) return;
      autoAcceptingOrderIdsRef.current.add(order.id);
      try {
        const res = await fetch(`/api/admin/orders/${order.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "PREPARING" }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          ifoodSync?: { synced: boolean; skipped: boolean; error?: string } | null;
        };
        if (!res.ok) {
          setError(
            `Falha ao aceitar automaticamente Pedido #${order.display_number}: ${
              data.error ?? "tente aceitar manualmente."
            }`
          );
          return;
        }
        if (data.ifoodSync?.error) {
          setError(
            `Pedido #${order.display_number} aceito no KDS. Aviso iFood: ${data.ifoodSync.error}`
          );
        }

        const isMarketplace =
          order.origin === "IFOOD" || order.origin === "99FOOD";
        const receiptTypes = getAutoPrintReceiptTypesForTransition(
          "PREPARING",
          order.delivery_type
        );
        const jobs = buildAcceptedOrderPrintJobs(
          order,
          receiptTypes,
          printedEventsRef.current,
          isMarketplace ? "MARKETPLACE" : "NEW_ORDER",
          `Pedido #${order.display_number} aceito e enviado para impressão (Cozinha + Cliente)`
        );
        if (jobs.length > 0) {
          enqueuePrintJobs(jobs, { playChime: true });
        } else {
          if (soundEnabledRef.current) {
            playOrderChime();
          }
          showPrintToast(
            `Pedido #${order.display_number} aceito automaticamente.`
          );
        }
        await fetchOrdersRef.current({ silent: true });
      } catch {
        setError(
          `Erro de conexão ao aceitar automaticamente Pedido #${order.display_number}.`
        );
      } finally {
        autoAcceptingOrderIdsRef.current.delete(order.id);
      }
    },
    [enqueuePrintJobs, showPrintToast]
  );

  const handleToggleAutoAccept = async () => {
    if (togglingAutoAcceptRef.current) return;
    const prevValue = autoAcceptOrdersRef.current;
    const nextValue = !prevValue;
    togglingAutoAcceptRef.current = true;
    setTogglingAutoAccept(true);
    setAutoAcceptOrders(nextValue);
    autoAcceptOrdersRef.current = nextValue;
    setError(null);

    try {
      const res = await fetch("/api/admin/kds/auto-accept", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: nextValue }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        autoAcceptOrders?: boolean;
        error?: string;
      };
      if (!res.ok) {
        setAutoAcceptOrders(prevValue);
        autoAcceptOrdersRef.current = prevValue;
        setError(body.error ?? "Não foi possível alterar o aceite automático.");
        return;
      }

      const persisted =
        typeof body.autoAcceptOrders === "boolean"
          ? body.autoAcceptOrders
          : nextValue;
      setAutoAcceptOrders(persisted);
      autoAcceptOrdersRef.current = persisted;

      if (persisted) {
        if (
          !autoPrintSettingsRef.current.enabled ||
          !autoPrintSettingsRef.current.printMarketplaceAutoAccepted
        ) {
          updateAutoPrintSettings((p) => ({
            ...p,
            enabled: true,
            printMarketplaceAutoAccepted: true,
          }));
        }
        const existingPendingCount = ordersRef.current.filter(
          (o) => o.status === "PENDING"
        ).length;
        showPrintToast(
          existingPendingCount > 0
            ? `Aceite automático ativado — novos pedidos serão aceitos e impressos (Cozinha + Cliente). Os ${existingPendingCount} pendente(s) atuais seguem para aceite manual.`
            : "Aceite automático ativado — novos pedidos serão aceitos e impressos (Cozinha + Cliente)"
        );
      } else {
        showPrintToast("Aceite automático desativado.");
      }
    } catch {
      setAutoAcceptOrders(prevValue);
      autoAcceptOrdersRef.current = prevValue;
      setError("Erro de conexão ao alterar o aceite automático.");
    } finally {
      togglingAutoAcceptRef.current = false;
      setTogglingAutoAccept(false);
    }
  };

  const fetchOrders = React.useCallback(
    async (options?: { silent?: boolean }) => {
      if (!options?.silent) {
        setLoading(true);
      }
      try {
        setError(null);
        const res = await fetch(
          `/api/admin/orders?scope=${dateScope}&_t=${Date.now()}`,
          { cache: "no-store" }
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
          autoAcceptOrders?: boolean;
          error?: string;
        };
        if (!res.ok) {
          setError(body.error ?? "Erro ao carregar pedidos.");
          return;
        }
        const nextOrders = body.orders ?? [];
        const { nextSeenIds, newlyArrivedPending, isInitialLoad } =
          detectNewOrders(seenOrderIdsRef.current, nextOrders);
        seenOrderIdsRef.current = nextSeenIds;

        const eligibleForAutoAccept = selectOrdersEligibleForAutoAccept({
          enabled: autoAcceptOrdersRef.current,
          isInitialLoad,
          newlyArrivedPending,
          inFlightOrderIds: autoAcceptingOrderIdsRef.current,
        });

        if (
          newlyArrivedPending.length > 0 &&
          eligibleForAutoAccept.length === 0 &&
          soundEnabledRef.current
        ) {
          playOrderChime();
        }

        const printDetection = detectKitchenAutoPrintJobs(
          kitchenSnapshotRef.current,
          nextOrders,
          autoPrintSettingsRef.current,
          printedEventsRef.current,
          Date.now()
        );
        kitchenSnapshotRef.current = printDetection.nextSnapshot;
        printedEventsRef.current = printDetection.prunedPrintedEvents;

        if (printDetection.jobs.length > 0) {
          enqueuePrintJobs(printDetection.jobs, { playChime: true });
        }

        setOrders(nextOrders);
        setPayLaterOrders(body.payLaterOrders ?? []);
        setPayLaterTotal(Number(body.payLaterTotal ?? 0));
        setCouriers(body.couriers ?? []);
        setCourierLocations(body.courierLocations ?? []);
        setOpenCashRegister(body.openCashRegister ?? null);
        setCashRegisterLoaded(true);
        if (
          typeof body.autoAcceptOrders === "boolean" &&
          !togglingAutoAcceptRef.current
        ) {
          setAutoAcceptOrders(body.autoAcceptOrders);
          autoAcceptOrdersRef.current = body.autoAcceptOrders;
        }

        for (const pendingOrder of eligibleForAutoAccept) {
          void autoAcceptPendingOrder(pendingOrder);
        }

        void fetchRemotePrintJobsRef.current();
      } catch {
        setError("Erro de conexão ao buscar pedidos.");
      } finally {
        setLoading(false);
      }
    },
    [dateScope, enqueuePrintJobs, autoAcceptPendingOrder]
  );

  React.useEffect(() => {
    fetchOrdersRef.current = fetchOrders;
  }, [fetchOrders]);

  React.useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  // Keyboard shortcuts: F2 or Ctrl+K / Cmd+K opens POS modal (when cash register is open)
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "F2" ||
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")
      ) {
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
          // Proceed with channel setup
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
            { event: "*", schema: "public", table: "order_items" },
            scheduleSilentRefresh
          )
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "courier_locations" },
            scheduleSilentRefresh
          )
          .on(
            "postgres_changes",
            { event: "INSERT", schema: "public", table: "print_jobs" },
            () => {
              if (!disposed) {
                void fetchRemotePrintJobsRef.current();
              }
            }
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

  const updateOrder = async (
    order: Pick<OrderWithItems, "id" | "display_number" | "delivery_type">,
    payload: { status?: OrderStatus; courier_id?: string | null }
  ) => {
    if (updatingOrderRef.current === order.id) return;
    updatingOrderRef.current = order.id;

    const autoReceiptTypes = payload.status
      ? getAutoPrintReceiptTypesForTransition(
          payload.status,
          order.delivery_type
        )
      : [];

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
        setError(data.error ?? "Não foi possível atualizar o pedido.");
        return;
      }
      if (data.ifoodSync?.error) {
        setError(`Pedido atualizado no KDS. Aviso iFood: ${data.ifoodSync.error}`);
      }
      if (autoReceiptTypes.length > 0) {
        const jobs = buildAcceptedOrderPrintJobs(
          order,
          autoReceiptTypes,
          printedEventsRef.current
        );
        if (jobs.length > 0) {
          enqueuePrintJobs(jobs);
        }
      }
      await fetchOrders({ silent: true });
    } catch {
      setError("Erro ao atualizar pedido.");
    } finally {
      updatingOrderRef.current = null;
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

  const pendingCount = orders.filter((o) => o.status === "PENDING").length;
  const operationCount = filteredOrders.filter(
    (o) =>
      o.status === "PENDING" ||
      o.status === "PREPARING" ||
      o.status === "READY"
  ).length;
  const dispatchedOrders = filteredOrders.filter(
    (o) => o.status === "DISPATCHED"
  );
  const concludedOrders = filteredOrders.filter(
    (o) => o.status === "CONCLUDED"
  );
  const cancelledOrders = filteredOrders.filter(
    (o) => o.status === "CANCELLED"
  );

  const realtimeBadge = getRealtimeBadgeMeta(realtimeState);

  const locationByCourier = React.useMemo(
    () => new Map(courierLocations.map((loc) => [loc.courier_id, loc])),
    [courierLocations]
  );

  const activeGpsCouriers = React.useMemo(() => {
    const currNow = Date.now();
    return couriers
      .map((c) => {
        const activeOrder = orders.find(
          (o) =>
            o.status === "DISPATCHED" &&
            o.delivery_type === "DELIVERY" &&
            o.courier_id === c.id
        );
        if (!activeOrder) return null;
        const loc = locationByCourier.get(c.id);
        if (!loc) return null;
        const ageMin = Math.round(
          (currNow - new Date(loc.updated_at).getTime()) / 60000
        );
        if (ageMin > 30) return null;
        return { courier: c, orderId: activeOrder.id, ageMin };
      })
      .filter(
        (
          entry
        ): entry is {
          courier: Profile;
          orderId: string;
          ageMin: number;
        } => entry !== null
      );
  }, [couriers, orders, locationByCourier]);

  return (
    <div className="space-y-4">
      {/* Compact Single-Line Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-black/10 bg-white px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-bold text-gray-900 sm:text-xl">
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

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-44 sm:w-52">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="#pedido, mesa ou cliente"
              className="h-9 pl-8 text-xs"
            />
          </div>

          <Link
            href="/garcom"
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            <Smartphone className="h-3.5 w-3.5" />
            Modo Garçom
          </Link>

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
            className="h-9 bg-zinc-900 px-3.5 text-xs font-semibold text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            Novo Pedido (F2)
          </Button>

          {/* Kitchen Auto-Print Station Control + Sound + Refresh */}
          <div ref={autoPrintBoxRef} className="relative">
            <button
              type="button"
              onClick={() => setAutoPrintMenuOpen((prev) => !prev)}
              data-testid="kitchen-autoprint-trigger"
              title="Configurar Impressão Automática da Cozinha (PC da impressora)"
              className={`inline-flex h-9 items-center gap-1.5 rounded-md border px-2.5 text-xs font-semibold transition cursor-pointer ${
                autoPrintSettings.enabled
                  ? "border-emerald-400 bg-emerald-50 text-emerald-800"
                  : "border-black/12 bg-white text-gray-600 hover:bg-gray-50"
              }`}
            >
              <Printer className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Impressão auto. cozinha</span>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                  autoPrintSettings.enabled
                    ? "bg-emerald-600 text-white"
                    : "bg-gray-200 text-gray-600"
                }`}
              >
                {autoPrintSettings.enabled ? "ON" : "OFF"}
              </span>
              <ChevronDown className="h-3 w-3 opacity-60" />
            </button>

            {autoPrintMenuOpen ? (
              <div className="absolute right-0 top-11 z-40 w-80 rounded-xl border border-black/15 bg-white p-3.5 shadow-xl space-y-3 text-xs">
                <div className="flex items-center justify-between border-b border-gray-100 pb-2.5">
                  <div>
                    <p className="font-bold text-gray-900">
                      Impressão Automática (80mm)
                    </p>
                    <p className="text-[11px] text-gray-500">
                      Ative apenas no PC ligado à impressora térmica.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    aria-label="Ativar impressão automática da cozinha"
                    checked={autoPrintSettings.enabled}
                    onChange={(e) =>
                      updateAutoPrintSettings((p) => ({
                        ...p,
                        enabled: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 cursor-pointer"
                  />
                </div>

                <div className="space-y-2">
                  {(
                    [
                      [
                        "printNewWaiterOrders",
                        "Pedidos novos do Garçom / Balcão",
                      ],
                      ["printAdditions", "Acréscimos em pedidos abertos"],
                      ["printEdits", "Alterações em pedidos Em Preparo"],
                      [
                        "printMarketplaceAutoAccepted",
                        "Pedidos aceitos / auto-aceitos (Site, iFood, 99Food)",
                      ],
                      [
                        "printRemoteWaiterRequests",
                        "Reimpressões solicitadas pelo Garçom (celular)",
                      ],
                    ] as const
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="flex items-center justify-between gap-2 text-gray-700 cursor-pointer"
                    >
                      <span>{label}</span>
                      <input
                        type="checkbox"
                        checked={autoPrintSettings[key]}
                        onChange={(e) =>
                          updateAutoPrintSettings((p) => ({
                            ...p,
                            [key]: e.target.checked,
                          }))
                        }
                        className="h-4 w-4 shrink-0"
                      />
                    </label>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          <button
            type="button"
            disabled={togglingAutoAccept}
            onClick={handleToggleAutoAccept}
            data-testid="kds-auto-accept-toggle"
            aria-pressed={autoAcceptOrders}
            title="Aceita e imprime automaticamente todos os pedidos novos do Site e iFood/99Food"
            className={`inline-flex h-9 items-center gap-1.5 rounded-md border px-2.5 text-xs font-semibold transition cursor-pointer disabled:cursor-wait disabled:opacity-70 ${
              autoAcceptOrders
                ? "border-emerald-400 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                : "border-black/12 bg-white text-gray-600 hover:bg-gray-50"
            }`}
          >
            <Zap
              className={`h-3.5 w-3.5 ${
                autoAcceptOrders ? "text-emerald-600" : "text-gray-500"
              }`}
            />
            <span className="hidden sm:inline">Aceite auto:</span>
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                autoAcceptOrders
                  ? "bg-emerald-600 text-white"
                  : "bg-gray-200 text-gray-600"
              }`}
            >
              {autoAcceptOrders ? "ON" : "OFF"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !soundEnabled;
              setSoundEnabled(next);
              if (next) playOrderChime();
            }}
            title={
              soundEnabled
                ? "Alerta sonoro ativo (clique para silenciar)"
                : "Alerta sonoro silenciado (clique para ativar)"
            }
            aria-label="Alternar alerta sonoro"
            className={`flex h-9 w-9 items-center justify-center rounded-md border transition cursor-pointer ${
              soundEnabled
                ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                : "border-black/12 bg-white text-gray-500 hover:bg-gray-50"
            }`}
          >
            {soundEnabled ? (
              <Volume2 className="h-4 w-4" />
            ) : (
              <VolumeX className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => fetchOrders()}
            title="Atualizar pedidos agora"
            aria-label="Atualizar pedidos"
            className="flex h-9 w-9 items-center justify-center rounded-md border border-black/12 bg-white text-gray-700 transition hover:bg-gray-50 cursor-pointer"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Tabs + Discrete Hoje/Todos Switch */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-black/10 bg-white p-1 shadow-xs">
          {(
            [
              { id: "operation", label: "Operação", count: operationCount },
              {
                id: "dispatched",
                label: "Em Rota",
                count: dispatchedOrders.length,
              },
              {
                id: "pay_later",
                label: "Comandas Abertas",
                count: payLaterOrders.length,
                highlight: payLaterOrders.length > 0,
              },
              {
                id: "concluded",
                label: "Concluídos",
                count: concludedOrders.length,
              },
            ] as const
          ).map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  isActive
                    ? "bg-zinc-900 text-white shadow-xs"
                    : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                    isActive
                      ? "bg-white/20 text-white"
                      : "highlight" in tab && tab.highlight
                      ? "bg-amber-500 text-white"
                      : "bg-gray-200 text-gray-700"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex rounded-md border border-black/10 bg-white p-0.5 text-xs font-medium shadow-xs">
          <button
            type="button"
            onClick={() => setDateScope("today")}
            className={`rounded px-2.5 py-1 cursor-pointer ${
              dateScope === "today"
                ? "bg-zinc-900 text-white"
                : "text-gray-500 hover:text-gray-800"
            }`}
          >
            Hoje
          </button>
          <button
            type="button"
            onClick={() => setDateScope("all")}
            className={`rounded px-2.5 py-1 cursor-pointer ${
              dateScope === "all"
                ? "bg-zinc-900 text-white"
                : "text-gray-500 hover:text-gray-800"
            }`}
          >
            Todos
          </button>
        </div>
      </div>

      {/* Closed Cash Register Notice */}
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

      {printToast ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-900 shadow-xs"
        >
          <Printer className="h-4 w-4 shrink-0 text-emerald-700" />
          <span>{printToast}</span>
        </div>
      ) : null}

      {printError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-900 shadow-xs"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
            <span>Erro na impressão: {printError.message}</span>
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                const job = printError.retryJob;
                setPrintError(null);
                printQueueRef.current?.enqueue([job]);
              }}
              className="h-7 border-rose-300 bg-white px-2.5 text-[11px] font-semibold text-rose-800 hover:bg-rose-100"
            >
              Tentar novamente
            </Button>
            <button
              type="button"
              onClick={() => setPrintError(null)}
              className="text-[11px] underline text-rose-700 cursor-pointer"
            >
              Fechar
            </button>
          </div>
        </div>
      ) : null}

      {divergenceNotice ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-950"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            {divergenceNotice}
          </span>
          <button
            type="button"
            onClick={() => setDivergenceNotice(null)}
            className="text-[11px] font-bold underline cursor-pointer"
          >
            Dispensar
          </button>
        </div>
      ) : null}

      {activeGpsCouriers.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800">
            <MapPin className="h-3.5 w-3.5" />
            Motoboys em rota (GPS):
          </span>
          {activeGpsCouriers.map(({ courier, orderId, ageMin }) => (
            <button
              key={courier.id}
              type="button"
              onClick={() => setLiveMapOrderId(orderId)}
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-white px-2.5 py-0.5 font-medium text-emerald-900 hover:bg-emerald-100 cursor-pointer"
            >
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              {courier.full_name}
              <span className="text-[10px] text-emerald-700">
                ({ageMin <= 0 ? "agora" : `${ageMin}m`}) • Ver mapa
              </span>
            </button>
          ))}
        </div>
      ) : null}

      {/* Main Views */}
      {loading ? (
        <div className="rounded-xl border border-black/10 bg-white p-10 text-center text-sm text-gray-500">
          Carregando pedidos...
        </div>
      ) : activeTab === "operation" ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {OPERATION_COLUMNS.map((col) => {
            const colOrders = filteredOrders.filter((o) =>
              col.statuses.includes(o.status)
            );

            return (
              <section
                key={col.id}
                className={`flex min-h-[420px] flex-col rounded-xl border border-black/10 border-t-4 ${col.accent} bg-gray-50/70`}
              >
                <div className="flex items-center justify-between border-b border-black/[0.06] bg-white px-4 py-3 rounded-t-lg">
                  <h2 className="text-sm font-bold text-gray-900">
                    {col.title}
                  </h2>
                  <Badge variant="neutral">{colOrders.length}</Badge>
                </div>

                <div className="flex-1 grid grid-cols-1 gap-3 p-3.5 content-start xl:grid-cols-2">
                  {colOrders.length === 0 ? (
                    <p className="col-span-full py-12 text-center text-xs text-gray-400">
                      Nenhum pedido em {col.title.toLowerCase()}
                    </p>
                  ) : (
                    colOrders.map((order) => (
                      <KdsOrderCard
                        key={order.id}
                        order={order}
                        couriers={couriers}
                        locationByCourier={locationByCourier}
                        isUpdating={updatingOrderId === order.id}
                        isOverdue={isOrderPendingOverdue(order, nowMs)}
                        isCashOpen={
                          !cashRegisterLoaded || Boolean(openCashRegister)
                        }
                        requireCourierOnDispatch={requireCourierOnDispatch}
                        enableWaiterReadyAlert={enableWaiterReadyAlert}
                        onUpdateOrder={updateOrder}
                        onOpenDetail={setDetailOrder}
                        onOpenSettle={setSettleTarget}
                        onOpenAddItems={setAddItemsTarget}
                        onOpenEditOrder={setEditOrderTarget}
                        onOpenLiveMap={setLiveMapOrderId}
                        onPrintReceipt={handleManualReceiptPrint}
                      />
                    ))
                  )}
                </div>
              </section>
            );
          })}
        </div>
      ) : activeTab === "dispatched" ? (
        dispatchedOrders.length === 0 ? (
          <div className="rounded-xl border border-black/10 bg-white p-10 text-center text-sm text-gray-500">
            Nenhum pedido em rota no momento.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {dispatchedOrders.map((order) => (
              <KdsOrderCard
                key={order.id}
                order={order}
                couriers={couriers}
                locationByCourier={locationByCourier}
                isUpdating={updatingOrderId === order.id}
                isOverdue={false}
                isCashOpen={!cashRegisterLoaded || Boolean(openCashRegister)}
                requireCourierOnDispatch={requireCourierOnDispatch}
                enableWaiterReadyAlert={enableWaiterReadyAlert}
                onUpdateOrder={updateOrder}
                onOpenDetail={setDetailOrder}
                onOpenSettle={setSettleTarget}
                onOpenAddItems={setAddItemsTarget}
                onOpenEditOrder={setEditOrderTarget}
                onOpenLiveMap={setLiveMapOrderId}
                        onPrintReceipt={handleManualReceiptPrint}
              />
            ))}
          </div>
        )
      ) : activeTab === "pay_later" ? (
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
                  {payLaterOrders.length} comanda(s) em aberto aguardando
                  fechamento no caixa.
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
                <KdsOrderCard
                  key={order.id}
                  order={order}
                  couriers={couriers}
                  locationByCourier={locationByCourier}
                  isUpdating={updatingOrderId === order.id}
                  isOverdue={false}
                  isCashOpen={!cashRegisterLoaded || Boolean(openCashRegister)}
                  requireCourierOnDispatch={requireCourierOnDispatch}
                  enableWaiterReadyAlert={enableWaiterReadyAlert}
                  showFullDate
                  onUpdateOrder={updateOrder}
                  onOpenDetail={setDetailOrder}
                  onOpenSettle={setSettleTarget}
                  onOpenAddItems={setAddItemsTarget}
                  onOpenEditOrder={setEditOrderTarget}
                  onOpenLiveMap={setLiveMapOrderId}
                        onPrintReceipt={handleManualReceiptPrint}
                />
              ))}
            </div>
          )}
        </section>
      ) : concludedOrders.length === 0 ? (
        <div className="rounded-xl border border-black/10 bg-white p-10 text-center text-sm text-gray-500">
          Nenhum pedido concluído neste período.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {concludedOrders.map((order) => (
            <KdsOrderCard
              key={order.id}
              order={order}
              couriers={couriers}
              locationByCourier={locationByCourier}
              isUpdating={updatingOrderId === order.id}
              isOverdue={false}
              isCashOpen={!cashRegisterLoaded || Boolean(openCashRegister)}
              requireCourierOnDispatch={requireCourierOnDispatch}
              enableWaiterReadyAlert={enableWaiterReadyAlert}
              showFullDate={dateScope === "all"}
              onUpdateOrder={updateOrder}
              onOpenDetail={setDetailOrder}
              onOpenSettle={setSettleTarget}
              onOpenAddItems={setAddItemsTarget}
              onOpenEditOrder={setEditOrderTarget}
              onOpenLiveMap={setLiveMapOrderId}
                        onPrintReceipt={handleManualReceiptPrint}
            />
          ))}
        </div>
      )}

      {/* Optional Cancelled Section */}
      {activeTab !== "pay_later" && cancelledOrders.length > 0 ? (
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
                          + {addon.group_name}:{" "}
                          {formatSelectedAddonLabel(addon, item.addons_json)}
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
              {detailOrder.status === "PENDING" ||
              detailOrder.status === "PREPARING" ||
              detailOrder.status === "READY" ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const target = detailOrder;
                    setDetailOrder(null);
                    setEditOrderTarget(target);
                  }}
                  className="min-h-[44px] w-full border-black/20 text-sm font-semibold text-gray-800 hover:bg-gray-50"
                >
                  <Pencil className="h-4 w-4" />
                  Editar Observações / Opcionais
                </Button>
              ) : null}

              {isOrderOpenForItemAppend(detailOrder) ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={cashRegisterLoaded && !openCashRegister}
                  onClick={() => {
                    const target = detailOrder;
                    setDetailOrder(null);
                    setAddItemsTarget(target);
                  }}
                  className="min-h-[44px] w-full border-zinc-900 text-sm font-semibold text-zinc-900 hover:bg-zinc-50"
                >
                  <Plus className="h-4 w-4" />
                  Adicionar Itens ao Pedido
                </Button>
              ) : null}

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
                <button
                  type="button"
                  onClick={() =>
                    handleManualReceiptPrint(detailOrder, "kitchen")
                  }
                  className="flex min-h-[44px] items-center justify-center gap-2 rounded-md border border-zinc-900 bg-white px-3 text-xs font-semibold text-zinc-900 hover:bg-zinc-50 cursor-pointer"
                >
                  <Printer className="h-4 w-4" />
                  Comanda Cozinha
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleManualReceiptPrint(detailOrder, "delivery")
                  }
                  className="flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-zinc-900 px-3 text-xs font-semibold text-white hover:bg-zinc-800 cursor-pointer"
                >
                  <Printer className="h-4 w-4" />
                  Cupom Cliente/Motoboy
                </button>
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
        onPrintKitchenOrder={(orderId, displayNumber) => {
          enqueuePrintJobs([
            {
              eventKey: buildOrderPrintEventKey(orderId, "kitchen"),
              kind: "NEW_ORDER",
              orderId,
              displayNumber: displayNumber ?? 0,
              url: buildReceiptUrl(orderId, "kitchen", false),
              toastMessage: displayNumber
                ? `Imprimindo cozinha — Pedido #${displayNumber}`
                : "Imprimindo cozinha...",
            },
          ]);
        }}
      />

      {/* Append Items Modal */}
      <AddOrderItemsModal
        order={addItemsTarget}
        open={Boolean(addItemsTarget)}
        onOpenChange={(open) => {
          if (!open) setAddItemsTarget(null);
        }}
        isCashRegisterOpen={!cashRegisterLoaded || Boolean(openCashRegister)}
        onAdditionSubmitted={(payload) => {
          const key = buildAdditionPrintEventKey(
            payload.orderId,
            payload.addedItemIds
          );
          if (payload.forcePrint) {
            enqueuePrintJobs([
              {
                eventKey: key,
                kind: "ADDITION",
                orderId: payload.orderId,
                displayNumber: payload.displayNumber,
                url: buildReceiptUrl(
                  payload.orderId,
                  "kitchen",
                  false,
                  payload.addedItemIds,
                  "addition"
                ),
                toastMessage: `Imprimindo ACRÉSCIMO — #${payload.displayNumber}`,
              },
            ]);
          } else {
            // Operator explicitly chose "Enviar sem imprimir": mark as seen so Realtime does not double-print
            persistPrintedEvents({
              ...printedEventsRef.current,
              [key]: Date.now(),
            });
          }
        }}
        onItemsAdded={() => fetchOrders({ silent: true })}
      />

      {/* Edit Order Item Modal */}
      <EditOrderItemModal
        order={editOrderTarget}
        open={Boolean(editOrderTarget)}
        onOpenChange={(open) => {
          if (!open) setEditOrderTarget(null);
        }}
        onSaved={async (payload) => {
          if (payload.paymentDivergenceAlert && payload.divergenceMessage) {
            setDivergenceNotice(
              `Pedido #${payload.displayNumber}: ${payload.divergenceMessage}`
            );
          }

          // Update snapshot entry synchronously so subsequent fetchOrders doesn't re-print or double-print
          const snapEntry = kitchenSnapshotRef.current?.orders.get(
            payload.orderId
          );
          if (snapEntry) {
            if (payload.updatedItem) {
              snapEntry.itemFingerprints.set(
                payload.itemId,
                buildOrderItemFingerprint(payload.updatedItem)
              );
            }
            if (payload.updatedOrderNotes !== undefined) {
              snapEntry.paymentNotes = (payload.updatedOrderNotes ?? "").trim();
            }
          }

          if (payload.forcePrint && payload.shouldPrintKitchenEdit) {
            enqueuePrintJobs([
              {
                eventKey: `edit-manual:${payload.orderId}:${payload.itemId}:${Date.now()}`,
                kind: "EDIT",
                orderId: payload.orderId,
                displayNumber: payload.displayNumber,
                url: buildReceiptUrl(
                  payload.orderId,
                  "kitchen",
                  false,
                  [payload.itemId],
                  "edit"
                ),
                toastMessage: `Imprimindo ALTERAÇÃO — #${payload.displayNumber}`,
              },
            ]);
          }
          await fetchOrders({ silent: true });
        }}
      />

      {/* Settle Payment Modal */}
      <SettlePaymentModal
        order={settleTarget}
        onOpenChange={(open) => {
          if (!open) setSettleTarget(null);
        }}
        onSettled={() => fetchOrders({ silent: true })}
      />

      {/* Live Courier Map Modal */}
      <CourierLiveMapModal
        open={Boolean(liveMapOrderId)}
        onOpenChange={(open) => {
          if (!open) setLiveMapOrderId(null);
        }}
        orderId={liveMapOrderId}
      />
    </div>
  );
}
