"use client";

import * as React from "react";
import {
  Banknote,
  BellRing,
  CheckCircle2,
  ChefHat,
  Clock3,
  CreditCard,
  DollarSign,
  Flame,
  LayoutDashboard,
  Lock,
  Minus,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShoppingBag,
  Smartphone,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
} from "lucide-react";
import Link from "next/link";
import type { OrderWithItems } from "@/app/api/admin/orders/route";
import { AddOrderItemsModal } from "@/components/admin/add-order-items-modal";
import { AdminAddonGroupsPicker } from "@/components/admin/admin-addon-groups-picker";
import { EditOrderItemModal } from "@/components/admin/edit-order-item-modal";
import { playOrderReadyChime } from "@/components/admin/order-sound";
import { SettlePaymentModal } from "@/components/admin/settle-payment-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BottomSheetModal } from "@/components/ui/modal-sheet";
import {
  calculateItemPrice,
  expandSelectedAddonIds,
  formatSelectedAddonLabel,
  getProductDisplayPrice,
  normalizeAddonGroupPricingRule,
  validateAddonSelections,
  type AddonSelectionsMap,
} from "@/lib/domain/addons";
import {
  detectWaiterReadyAlerts,
  getRealtimeBadgeMeta,
  mapSupabaseChannelStatus,
  WAITER_READY_ALERT_WINDOW_MS,
  type RealtimeConnectionState,
  type WaiterReadyTrackerState,
} from "@/lib/domain/kds-realtime";
import { resolveProductPricing } from "@/lib/domain/nightly-offer";
import {
  formatMaceioTime,
  formatOrderType,
  getOrderStatusLabel,
  isOrderOpenForItemAppend,
} from "@/lib/domain/order-status";
import { createClient } from "@/lib/supabase/client";
import { hasPublicSupabaseEnv } from "@/lib/supabase/config";
import { formatBRL, roundCurrency } from "@/lib/utils/currency";
import type {
  AddonGroup,
  AddonGroupWithItems,
  AddonItem,
  Category,
  NightlyOfferConfig,
  OrderPaymentMethod,
  PaymentMethod,
  PrintJobReceiptType,
  Product,
  ProductWithAddons,
  SelectedAddon,
} from "@/types/database";

interface WaiterAppProps {
  storeName: string;
  storeLogoUrl?: string;
  operatorName: string;
  enableWaiterReadyAlert?: boolean;
}

type WaiterTab = "new_order" | "orders";

interface WaiterCartLine {
  lineId: string;
  product: ProductWithAddons;
  quantity: number;
  selectedAddons: SelectedAddon[];
  unitPrice: number;
  totalPrice: number;
  notes: string;
}

interface WaiterReadyBannerAlert {
  alertKey: string;
  order: OrderWithItems;
  alertedAtMs: number;
}

export function WaiterApp({
  storeName,
  storeLogoUrl,
  operatorName,
  enableWaiterReadyAlert = false,
}: WaiterAppProps) {
  const [activeTab, setActiveTab] = React.useState<WaiterTab>("new_order");
  const [orders, setOrders] = React.useState<OrderWithItems[]>([]);
  const [payLaterOrders, setPayLaterOrders] = React.useState<OrderWithItems[]>(
    []
  );
  const [openCashRegister, setOpenCashRegister] = React.useState<{
    id: string;
    opened_at: string;
    opening_balance: number;
  } | null>(null);
  const [cashLoaded, setCashLoaded] = React.useState(false);
  const [realtimeState, setRealtimeState] =
    React.useState<RealtimeConnectionState>("CONNECTING");
  const [soundEnabled, setSoundEnabled] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);
  const [activeReadyAlerts, setActiveReadyAlerts] = React.useState<
    WaiterReadyBannerAlert[]
  >([]);

  // Catalog state
  const [categories, setCategories] = React.useState<Category[]>([]);
  const [products, setProducts] = React.useState<ProductWithAddons[]>([]);
  const [nightlyOffer, setNightlyOffer] =
    React.useState<NightlyOfferConfig | null>(null);
  const [loadingMenu, setLoadingMenu] = React.useState(true);
  const [search, setSearch] = React.useState("");
  const [selectedCategoryId, setSelectedCategoryId] = React.useState("ALL");

  // New Order state (default: Comanda Aberta ON + COUNTER -> PREPARING)
  const [customerName, setCustomerName] = React.useState("");
  const [paymentNotes, setPaymentNotes] = React.useState("");
  const [payLater, setPayLater] = React.useState(true);
  const [paymentOption, setPaymentOption] = React.useState<
    "PIX" | "CASH" | "CARD_CREDIT" | "CARD_DEBIT"
  >("PIX");
  const [cashReceivedStr, setCashReceivedStr] = React.useState("");
  const [cart, setCart] = React.useState<WaiterCartLine[]>([]);
  const [submitting, setSubmitting] = React.useState(false);

  // Addon picker state
  const [addonProduct, setAddonProduct] =
    React.useState<ProductWithAddons | null>(null);
  const [addonSelections, setAddonSelections] =
    React.useState<AddonSelectionsMap>({});
  const [addonQty, setAddonQty] = React.useState(1);
  const [addonNotes, setAddonNotes] = React.useState("");

  // Append items, edit, settle payment & remote print modals state
  const [appendTarget, setAppendTarget] = React.useState<OrderWithItems | null>(
    null
  );
  const [editTarget, setEditTarget] = React.useState<OrderWithItems | null>(
    null
  );
  const [settleTarget, setSettleTarget] = React.useState<OrderWithItems | null>(
    null
  );
  const [concludingOrderId, setConcludingOrderId] = React.useState<
    string | null
  >(null);
  const [printTarget, setPrintTarget] = React.useState<OrderWithItems | null>(
    null
  );
  const [requestingPrint, setRequestingPrint] = React.useState(false);
  const [printRequestError, setPrintRequestError] = React.useState<
    string | null
  >(null);
  const [lastPrintType, setLastPrintType] =
    React.useState<PrintJobReceiptType | null>(null);
  const [printCooldownUntilByOrder, setPrintCooldownUntilByOrder] =
    React.useState<Record<string, number>>({});
  const [cooldownTick, setCooldownTick] = React.useState(() => Date.now());

  const readyTrackerRef = React.useRef<WaiterReadyTrackerState | null>(null);
  const soundEnabledRef = React.useRef(soundEnabled);
  const enableWaiterReadyAlertRef = React.useRef(enableWaiterReadyAlert);
  React.useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);
  React.useEffect(() => {
    enableWaiterReadyAlertRef.current = enableWaiterReadyAlert;
    if (!enableWaiterReadyAlert) {
      setActiveReadyAlerts([]);
    }
  }, [enableWaiterReadyAlert]);

  // Auto-expire ready banners after 5 minutes
  React.useEffect(() => {
    const timer = setInterval(() => {
      const cutoff = Date.now() - WAITER_READY_ALERT_WINDOW_MS;
      setActiveReadyAlerts((prev) =>
        prev.filter((item) => item.alertedAtMs >= cutoff)
      );
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  const loadMenu = React.useCallback(async () => {
    setLoadingMenu(true);
    try {
      const res = await fetch("/api/admin/menu", { cache: "no-store" });
      if (!res.ok) return;
      const body = (await res.json()) as {
        categories?: Category[];
        products?: Product[];
        addonGroups?: AddonGroup[];
        addonItems?: AddonItem[];
        nightlyOffer?: NightlyOfferConfig | null;
      };

      const activeCats = (body.categories ?? []).filter((c) => c.active);
      const activeCatIds = new Set(activeCats.map((c) => c.id));
      const allGroups = body.addonGroups ?? [];
      const activeItems = (body.addonItems ?? []).filter((i) => i.available);

      const composed: ProductWithAddons[] = (body.products ?? [])
        .filter((p) => p.available && activeCatIds.has(p.category_id))
        .map((prod) => ({
          ...prod,
          addon_groups: allGroups
            .filter((g) => g.product_id === prod.id)
            .sort((a, b) => a.sort_order - b.sort_order)
            .map((g): AddonGroupWithItems => ({
              ...g,
              items: activeItems.filter((i) => i.group_id === g.id),
            })),
        }));

      setCategories(activeCats);
      setProducts(composed);
      setNightlyOffer(body.nightlyOffer ?? null);
    } finally {
      setLoadingMenu(false);
    }
  }, []);

  const fetchOrders = React.useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/orders?scope=today&_t=${Date.now()}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const body = (await res.json()) as {
        orders?: OrderWithItems[];
        payLaterOrders?: OrderWithItems[];
        openCashRegister?: {
          id: string;
          opened_at: string;
          opening_balance: number;
        } | null;
      };

      const nextOrders = body.orders ?? [];
      if (enableWaiterReadyAlertRef.current) {
        const nowMs = Date.now();
        const { nextStatusById, nextAlertedKeys, newlyAlertedOrders } =
          detectWaiterReadyAlerts(readyTrackerRef.current, nextOrders, nowMs);

        readyTrackerRef.current = {
          statusById: nextStatusById,
          alertedKeys: nextAlertedKeys,
        };

        if (newlyAlertedOrders.length > 0) {
          if (soundEnabledRef.current) {
            playOrderReadyChime();
            if (typeof navigator !== "undefined" && "vibrate" in navigator) {
              try {
                navigator.vibrate([200, 100, 200]);
              } catch {
                // Ignore vibration failures
              }
            }
          }

          setActiveReadyAlerts((prev) => {
            const newOrderIds = new Set(
              newlyAlertedOrders.map((a) => a.order.id)
            );
            const remaining = prev.filter((p) => !newOrderIds.has(p.order.id));
            const added = newlyAlertedOrders.map((a) => ({
              alertKey: a.alertKey,
              order: a.order,
              alertedAtMs: nowMs,
            }));
            return [...added, ...remaining];
          });
        }
      }

      setOrders(nextOrders);
      setPayLaterOrders(body.payLaterOrders ?? []);
      setOpenCashRegister(body.openCashRegister ?? null);
      setCashLoaded(true);
    } catch {
      // Transient polling failure ignored; next tick recovers
    }
  }, []);

  React.useEffect(() => {
    void loadMenu();
    void fetchOrders();
  }, [loadMenu, fetchOrders]);

  // Authenticated Realtime + 10s safety polling + visibilitychange
  React.useEffect(() => {
    let disposed = false;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let channel: ReturnType<ReturnType<typeof createClient>["channel"]> | null =
      null;
    let authUnsubscribe: (() => void) | null = null;

    const scheduleRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (!disposed) void fetchOrders();
      }, 200);
    };

    if (hasPublicSupabaseEnv()) {
      const supabase = createClient();

      const setup = async () => {
        try {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          if (session?.access_token) {
            supabase.realtime.setAuth(session.access_token);
          }
        } catch {
          // Proceed
        }
        if (disposed) return;

        const {
          data: { subscription },
        } = supabase.auth.onAuthStateChange((_ev, nextSession) => {
          if (nextSession?.access_token) {
            supabase.realtime.setAuth(nextSession.access_token);
          }
        });
        authUnsubscribe = () => subscription.unsubscribe();

        channel = supabase
          .channel("waiter-orders-live")
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "orders" },
            scheduleRefresh
          )
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "order_items" },
            scheduleRefresh
          )
          .subscribe((status) => {
            if (!disposed) {
              setRealtimeState(mapSupabaseChannelStatus(status));
            }
          });
      };

      void setup();
    } else {
      setRealtimeState("RECONNECTING");
    }

    const polling = setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchOrders();
      }
    }, 10000);

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void fetchOrders();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);

    return () => {
      disposed = true;
      if (debounceTimer) clearTimeout(debounceTimer);
      clearInterval(polling);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      authUnsubscribe?.();
      if (channel && hasPublicSupabaseEnv()) {
        const supabase = createClient();
        void supabase.removeChannel(channel);
      }
    };
  }, [fetchOrders]);

  const isCashOpen = !cashLoaded || Boolean(openCashRegister);

  const filteredProducts = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const matchCat =
        selectedCategoryId === "ALL" || p.category_id === selectedCategoryId;
      const matchQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q);
      return matchCat && matchQuery;
    });
  }, [products, selectedCategoryId, search]);

  const handleProductClick = (product: ProductWithAddons) => {
    setError(null);
    const hasGroups = product.addon_groups.some((g) => g.items.length > 0);
    if (!hasGroups) {
      setCart((prev) => {
        const idx = prev.findIndex(
          (l) =>
            l.product.id === product.id &&
            l.selectedAddons.length === 0 &&
            !l.notes
        );
        if (idx >= 0) {
          return prev.map((line, i) => {
            if (i !== idx) return line;
            const nextQty = line.quantity + 1;
            return {
              ...line,
              quantity: nextQty,
              totalPrice: roundCurrency(line.unitPrice * nextQty),
            };
          });
        }
        const pricing = resolveProductPricing(product, nightlyOffer);
        return [
          ...prev,
          {
            lineId: `${product.id}-${Date.now()}-${Math.random()}`,
            product,
            quantity: 1,
            selectedAddons: [],
            unitPrice: pricing.effectiveBasePrice,
            totalPrice: pricing.effectiveBasePrice,
            notes: "",
          },
        ];
      });
      return;
    }

    setAddonProduct(product);
    setAddonSelections({});
    setAddonQty(1);
    setAddonNotes("");
  };

  const confirmAddonProduct = () => {
    if (!addonProduct) return;
    const validation = validateAddonSelections(
      addonProduct.addon_groups,
      addonSelections
    );
    if (!validation.isValid) return;

    const selectedAddons: SelectedAddon[] = [];
    for (const group of addonProduct.addon_groups) {
      const groupSel = addonSelections[group.id] ?? {};
      const groupRule = normalizeAddonGroupPricingRule(group.pricing_rule);
      for (const item of group.items) {
        const qty = groupSel[item.id] ?? 0;
        if (qty > 0) {
          selectedAddons.push({
            group_id: group.id,
            group_name: group.name,
            item_id: item.id,
            item_name: item.name,
            price: Number(item.price),
            quantity: qty,
            pricing_rule: groupRule,
          });
        }
      }
    }

    const pricing = resolveProductPricing(addonProduct, nightlyOffer);
    const { unitPrice, totalPrice } = calculateItemPrice({
      basePrice: pricing.effectiveBasePrice,
      selectedAddons,
      quantity: addonQty,
      addonGroups: addonProduct.addon_groups,
    });

    setCart((prev) => [
      ...prev,
      {
        lineId: `${addonProduct.id}-${Date.now()}-${Math.random()}`,
        product: addonProduct,
        quantity: addonQty,
        selectedAddons,
        unitPrice,
        totalPrice,
        notes: addonNotes.trim(),
      },
    ]);
    setAddonProduct(null);
  };

  const updateCartLineQty = (lineId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((line) => {
          if (line.lineId !== lineId) return line;
          const nextQty = line.quantity + delta;
          if (nextQty <= 0) return null;
          return {
            ...line,
            quantity: nextQty,
            totalPrice: roundCurrency(line.unitPrice * nextQty),
          };
        })
        .filter((line): line is WaiterCartLine => line !== null)
    );
  };

  const cartTotal = roundCurrency(
    cart.reduce((sum, line) => sum + line.totalPrice, 0)
  );
  const paymentMethod: PaymentMethod =
    paymentOption === "PIX"
      ? "PIX"
      : paymentOption === "CASH"
      ? "CASH"
      : "CARD_ON_DELIVERY";
  const parsedCashReceived = React.useMemo(() => {
    const trimmed = cashReceivedStr.trim().replace(",", ".");
    if (!trimmed) return null;
    const val = Number(trimmed);
    if (!Number.isFinite(val) || val <= 0) return Number.NaN;
    return roundCurrency(val);
  }, [cashReceivedStr]);
  const newOrderCashInvalid =
    !payLater &&
    paymentMethod === "CASH" &&
    parsedCashReceived !== null &&
    (Number.isNaN(parsedCashReceived) || parsedCashReceived < cartTotal);
  const newOrderChangeAmount =
    !payLater &&
    paymentMethod === "CASH" &&
    parsedCashReceived !== null &&
    !Number.isNaN(parsedCashReceived) &&
    parsedCashReceived >= cartTotal
      ? roundCurrency(parsedCashReceived - cartTotal)
      : 0;
  const addonValidation = addonProduct
    ? validateAddonSelections(addonProduct.addon_groups, addonSelections)
    : null;

  const formatWaiterPaymentLabel = (method: OrderPaymentMethod): string => {
    if (method === "PIX") return "PIX";
    if (method === "CARD_ON_DELIVERY") return "Cartão";
    if (method === "CASH") return "Dinheiro";
    return "Em aberto";
  };

  const handleConcludePaidOrder = async (order: OrderWithItems) => {
    if (concludingOrderId) return;
    setConcludingOrderId(order.id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "CONCLUDED" }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(body.error ?? "Não foi possível liberar a mesa.");
        return;
      }
      setSuccessMsg(`Mesa #${order.display_number} liberada!`);
      setTimeout(() => setSuccessMsg(null), 4000);
      await fetchOrders();
    } catch {
      setError("Erro de conexão ao liberar a mesa.");
    } finally {
      setConcludingOrderId(null);
    }
  };

  const handleSendToKitchen = async () => {
    if (submitting) return;
    setError(null);
    setSuccessMsg(null);

    if (!isCashOpen) {
      setError("Caixa fechado. Abra o caixa antes de enviar pedidos.");
      return;
    }

    if (cart.length === 0) {
      setError("Adicione ao menos 1 item para enviar à cozinha.");
      return;
    }

    if (payLater && customerName.trim().length < 2) {
      setError("Informe o nome do cliente / identificação da comanda.");
      return;
    }

    if (newOrderCashInvalid) {
      setError(
        `Valor recebido em dinheiro menor que o total (${formatBRL(cartTotal)}).`
      );
      return;
    }

    setSubmitting(true);
    try {
      const effectiveMethod: OrderPaymentMethod = payLater
        ? "PAY_LATER"
        : paymentMethod;

      const res = await fetch("/api/admin/orders/pos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deliveryType: "COUNTER",
          customerName: customerName.trim() || undefined,
          paymentMethod: effectiveMethod,
          paymentStatus: payLater ? "PAY_LATER" : "PAID",
          changeFor:
            !payLater && paymentMethod === "CASH" && parsedCashReceived !== null
              ? parsedCashReceived
              : null,
          paymentNotes: paymentNotes.trim() || undefined,
          items: cart.map((line) => ({
            productId: line.product.id,
            quantity: line.quantity,
            selectedAddonItemIds: expandSelectedAddonIds(line.selectedAddons),
            notes: line.notes || undefined,
          })),
        }),
      });

      const body = (await res.json().catch(() => ({}))) as {
        displayNumber?: number;
        error?: string;
      };

      if (!res.ok) {
        setError(body.error ?? "Erro ao enviar pedido para a cozinha.");
        return;
      }

      setCart([]);
      setCustomerName("");
      setPaymentNotes("");
      setCashReceivedStr("");
      setSuccessMsg(
        `Pedido #${body.displayNumber ?? ""} enviado à cozinha e impresso no balcão`
      );
      await fetchOrders();
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch {
      setError("Erro de conexão ao enviar pedido.");
    } finally {
      setSubmitting(false);
    }
  };

  const dismissReadyAlert = (alertKey: string) => {
    setActiveReadyAlerts((prev) => prev.filter((a) => a.alertKey !== alertKey));
  };

  React.useEffect(() => {
    const activeEntries = Object.values(printCooldownUntilByOrder).some(
      (until) => until > Date.now()
    );
    if (!activeEntries) return;
    const timer = setInterval(() => {
      setCooldownTick(Date.now());
    }, 500);
    return () => clearInterval(timer);
  }, [printCooldownUntilByOrder]);

  const requestRemotePrint = async (
    order: OrderWithItems,
    receiptType: PrintJobReceiptType
  ) => {
    if (requestingPrint) return;
    setRequestingPrint(true);
    setPrintRequestError(null);
    setLastPrintType(receiptType);
    try {
      const res = await fetch("/api/admin/print-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id, receiptType }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setPrintRequestError(
          body.error ?? "Não foi possível enviar para a impressora do caixa."
        );
        return;
      }

      const until = Date.now() + 3000;
      setPrintCooldownUntilByOrder((prev) => ({
        ...prev,
        [order.id]: until,
      }));
      setCooldownTick(Date.now());
      setPrintTarget(null);
      setPrintRequestError(null);
      setSuccessMsg("Enviado para a impressora do caixa");
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch {
      setPrintRequestError(
        "Sem conexão ao solicitar impressão. Verifique a internet e tente novamente."
      );
    } finally {
      setRequestingPrint(false);
    }
  };

  // Merge active local orders + all non-cancelled PAY_LATER open tabs + recently concluded local orders (30m)
  const waiterOrders = React.useMemo(() => {
    const map = new Map<string, OrderWithItems>();
    const recentConcludedCutoffMs = Date.now() - 30 * 60 * 1000;
    for (const o of orders) {
      if (o.delivery_type !== "DELIVERY") {
        if (
          o.status === "PREPARING" ||
          o.status === "PENDING" ||
          o.status === "READY"
        ) {
          map.set(o.id, o);
        } else if (o.status === "CONCLUDED") {
          const refTs = new Date(o.delivered_at ?? o.created_at).getTime();
          if (!Number.isNaN(refTs) && refTs >= recentConcludedCutoffMs) {
            map.set(o.id, o);
          }
        }
      }
    }
    for (const o of payLaterOrders) {
      if (o.status !== "CANCELLED") {
        map.set(o.id, o);
      }
    }
    const list = Array.from(map.values());
    const priority = (o: OrderWithItems) =>
      o.status === "READY"
        ? 0
        : o.status === "PREPARING"
        ? 1
        : o.status === "PENDING"
        ? 2
        : 3;
    return list.sort((a, b) => {
      const pDiff = priority(a) - priority(b);
      if (pDiff !== 0) return pDiff;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [orders, payLaterOrders]);

  const realtimeBadge = getRealtimeBadgeMeta(realtimeState);

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-[#F4F5F7] text-gray-900">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-black/10 bg-zinc-950 px-3.5 py-3 text-white">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {storeLogoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={storeLogoUrl}
                alt={storeName}
                className="h-8 w-8 shrink-0 rounded-full border border-white/15 bg-white object-cover"
              />
            ) : null}
            <div className="min-w-0">
              <p className="truncate text-sm font-bold">{storeName}</p>
              <p className="truncate text-[11px] text-zinc-400">
                Garçom • {operatorName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                realtimeBadge.tone === "live"
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "bg-amber-500/20 text-amber-300"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  realtimeBadge.tone === "live"
                    ? "bg-emerald-400"
                    : "animate-pulse bg-amber-400"
                }`}
              />
              {realtimeBadge.label}
            </span>

            {enableWaiterReadyAlert ? (
              <button
                type="button"
                onClick={() => {
                  const next = !soundEnabled;
                  setSoundEnabled(next);
                  if (next) playOrderReadyChime();
                }}
                aria-label="Alternar som de pronto"
                className={`flex h-9 w-9 items-center justify-center rounded-lg border cursor-pointer ${
                  soundEnabled
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    : "border-white/15 bg-white/5 text-zinc-400"
                }`}
              >
                {soundEnabled ? (
                  <Volume2 className="h-4 w-4" />
                ) : (
                  <VolumeX className="h-4 w-4" />
                )}
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => fetchOrders()}
              aria-label="Atualizar pedidos"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-zinc-200 cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
            </button>

            <Link
              href="/admin"
              aria-label="Voltar ao KDS"
              title="Abrir KDS"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-zinc-200"
            >
              <LayoutDashboard className="h-4 w-4" />
            </Link>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-lg bg-white/10 p-1">
          <button
            type="button"
            onClick={() => setActiveTab("new_order")}
            className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-md text-xs font-semibold transition cursor-pointer ${
              activeTab === "new_order"
                ? "bg-amber-500 text-zinc-950"
                : "text-zinc-200"
            }`}
          >
            <ShoppingBag className="h-4 w-4" />
            Novo Pedido
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("orders")}
            className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-md text-xs font-semibold transition cursor-pointer ${
              activeTab === "orders"
                ? "bg-amber-500 text-zinc-950"
                : "text-zinc-200"
            }`}
          >
            <ChefHat className="h-4 w-4" />
            Pedidos ({waiterOrders.length})
            {enableWaiterReadyAlert && activeReadyAlerts.length > 0 ? (
              <span className="rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {activeReadyAlerts.length} pronto
              </span>
            ) : null}
          </button>
        </div>
      </header>

      {/* Informational Local Ready Notification Banner (only when kitchen uses KDS ready alert) */}
      {enableWaiterReadyAlert && activeReadyAlerts.length > 0 ? (
        <div
          role="status"
          className="border-b border-emerald-400 bg-emerald-600 px-3.5 py-3 text-white shadow-sm space-y-2"
        >
          {activeReadyAlerts.map(({ alertKey, order }) => (
            <div
              key={alertKey}
              className="flex items-center justify-between gap-2 rounded-lg bg-white/15 px-3 py-2"
            >
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wide">
                  <BellRing className="h-3.5 w-3.5 animate-bounce shrink-0" />
                  Pedido #{order.display_number} pronto para retirar
                </p>
                <p className="mt-0.5 truncate text-sm font-bold">
                  {order.customer_name}
                </p>
                <p className="truncate text-[11px] text-emerald-100">
                  {order.items
                    .map((it) => `${it.quantity}x ${it.product_name}`)
                    .join(", ")}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => dismissReadyAlert(alertKey)}
                className="min-h-[38px] shrink-0 bg-white px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-50"
              >
                OK
              </Button>
            </div>
          ))}
        </div>
      ) : null}

      {/* Cash Closed Lock Warning */}
      {cashLoaded && !openCashRegister ? (
        <div
          role="alert"
          className="mx-3 mt-3 flex items-center justify-between gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2.5 text-xs text-rose-900"
        >
          <span className="flex items-center gap-1.5 font-medium">
            <Lock className="h-4 w-4 shrink-0 text-rose-600" />
            Caixa fechado. Abra o caixa para lançar pedidos.
          </span>
          <Link href="/admin/caixa" className="shrink-0 font-bold underline">
            Caixa
          </Link>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="mx-3 mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
        >
          {error}
        </div>
      ) : null}

      {successMsg ? (
        <div
          role="status"
          className="mx-3 mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800"
        >
          {successMsg}
        </div>
      ) : null}

      {/* Tab Content */}
      <main className="flex-1 p-3 pb-28">
        {activeTab === "new_order" ? (
          <div className="space-y-3">
            {/* Customer + Comanda Aberta */}
            <section className="rounded-xl border border-black/10 bg-white p-3.5 shadow-xs space-y-2.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-700">
                  Cliente / Identificação da Comanda{" "}
                  {payLater ? "*" : "(opcional)"}
                </label>
                <Input
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Ex: João Silva, Mesa Varanda..."
                  className="h-11 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPayLater(true)}
                  className={`flex min-h-[46px] flex-col items-center justify-center rounded-xl border px-2 py-2 text-center text-xs font-semibold transition cursor-pointer ${
                    payLater
                      ? "border-amber-500 bg-amber-50 text-amber-950 ring-1 ring-amber-400"
                      : "border-gray-200 bg-gray-50 text-gray-600"
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <Clock3 className="h-3.5 w-3.5 text-amber-600" />
                    Conta da Mesa
                  </span>
                  <span className="text-[10px] font-normal text-gray-500">
                    Pagar depois
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setPayLater(false)}
                  className={`flex min-h-[46px] flex-col items-center justify-center rounded-xl border px-2 py-2 text-center text-xs font-semibold transition cursor-pointer ${
                    !payLater
                      ? "border-emerald-600 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-500"
                      : "border-gray-200 bg-gray-50 text-gray-600"
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <DollarSign className="h-3.5 w-3.5 text-emerald-700" />
                    Receber agora
                  </span>
                  <span className="text-[10px] font-normal text-gray-500">
                    Já pago
                  </span>
                </button>
              </div>

              {!payLater ? (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: "PIX", label: "PIX", icon: Smartphone },
                        { id: "CASH", label: "Dinheiro", icon: Banknote },
                        {
                          id: "CARD_CREDIT",
                          label: "Crédito",
                          icon: CreditCard,
                        },
                        {
                          id: "CARD_DEBIT",
                          label: "Débito",
                          icon: CreditCard,
                        },
                      ] as const
                    ).map((pm) => {
                      const Icon = pm.icon;
                      return (
                        <button
                          key={pm.id}
                          type="button"
                          onClick={() => setPaymentOption(pm.id)}
                          className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                            paymentOption === pm.id
                              ? "border-emerald-700 bg-emerald-700 text-white"
                              : "border-gray-200 bg-white text-gray-700"
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5 shrink-0" />
                          {pm.label}
                        </button>
                      );
                    })}
                  </div>

                  {paymentMethod === "CASH" ? (
                    <div className="space-y-2 rounded-xl border border-gray-200 bg-gray-50 p-2.5">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setCashReceivedStr(
                              cartTotal > 0 ? cartTotal.toFixed(2) : ""
                            )
                          }
                          className="min-h-[32px] rounded-md border border-black/15 bg-white px-2 text-[11px] font-semibold text-gray-800 cursor-pointer"
                        >
                          Exato
                        </button>
                        {[20, 50, 100].map((bill) => (
                          <button
                            key={bill}
                            type="button"
                            onClick={() => setCashReceivedStr(bill.toFixed(2))}
                            className="min-h-[32px] rounded-md border border-black/15 bg-white px-2 text-[11px] font-semibold text-gray-800 cursor-pointer"
                          >
                            {formatBRL(bill)}
                          </button>
                        ))}
                      </div>
                      <Input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        value={cashReceivedStr}
                        onChange={(e) => setCashReceivedStr(e.target.value)}
                        placeholder={`Valor recebido (ex: ${Math.max(50, cartTotal).toFixed(2)})`}
                        className="h-10 bg-white text-xs font-semibold"
                      />
                      {newOrderCashInvalid ? (
                        <p className="text-[11px] font-semibold text-rose-700">
                          Valor menor que o total ({formatBRL(cartTotal)}).
                        </p>
                      ) : parsedCashReceived !== null && cartTotal > 0 ? (
                        <div className="flex items-center justify-between rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-900">
                          <span className="font-semibold">Troco</span>
                          <span className="font-bold">
                            {formatBRL(newOrderChangeAmount)}
                          </span>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              <Input
                value={paymentNotes}
                onChange={(e) => setPaymentNotes(e.target.value)}
                placeholder="Observação geral (opcional)"
                className="h-10 text-xs"
              />
            </section>

            {/* Cart Preview */}
            {cart.length > 0 ? (
              <section className="rounded-xl border border-black/10 bg-white p-3.5 shadow-xs space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold uppercase text-gray-700">
                    Itens Selecionados ({cart.reduce((s, l) => s + l.quantity, 0)})
                  </p>
                  <button
                    type="button"
                    onClick={() => setCart([])}
                    className="text-xs font-medium text-rose-600 cursor-pointer"
                  >
                    Limpar
                  </button>
                </div>
                <div className="space-y-2">
                  {cart.map((line) => (
                    <div
                      key={line.lineId}
                      className="rounded-lg border border-gray-200 bg-gray-50 p-2.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-gray-900">
                            {line.product.name}
                          </p>
                          {line.selectedAddons.length > 0 ? (
                            <p className="text-[11px] text-gray-600">
                              {line.selectedAddons
                                .map(
                                  (a) =>
                                    `+ ${formatSelectedAddonLabel(
                                      a,
                                      line.selectedAddons
                                    )}`
                                )
                                .join(", ")}
                            </p>
                          ) : null}
                          {line.notes ? (
                            <p className="italic text-[11px] text-gray-500">
                              Obs: {line.notes}
                            </p>
                          ) : null}
                        </div>
                        <span className="font-bold">
                          {formatBRL(line.totalPrice)}
                        </span>
                      </div>
                      <div className="mt-2 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => updateCartLineQty(line.lineId, -1)}
                            className="flex h-8 w-8 items-center justify-center rounded border border-gray-300 bg-white cursor-pointer"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="w-6 text-center font-bold">
                            {line.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateCartLineQty(line.lineId, 1)}
                            className="flex h-8 w-8 items-center justify-center rounded border border-gray-300 bg-white cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setCart((prev) =>
                              prev.filter((l) => l.lineId !== line.lineId)
                            )
                          }
                          className="inline-flex items-center gap-1 text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {/* Search & Categories */}
            <section className="space-y-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar produto..."
                  className="h-11 bg-white pl-9 text-sm"
                />
              </div>

              <div className="flex gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setSelectedCategoryId("ALL")}
                  className={`min-h-[36px] shrink-0 rounded-full px-3.5 text-xs font-semibold cursor-pointer ${
                    selectedCategoryId === "ALL"
                      ? "bg-zinc-900 text-white"
                      : "bg-white text-gray-700 border border-black/10"
                  }`}
                >
                  Todos
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategoryId(cat.id)}
                    className={`min-h-[36px] shrink-0 rounded-full px-3.5 text-xs font-semibold cursor-pointer ${
                      selectedCategoryId === cat.id
                        ? "bg-zinc-900 text-white"
                        : "bg-white text-gray-700 border border-black/10"
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            </section>

            {/* Products Grid */}
            {loadingMenu ? (
              <p className="py-8 text-center text-sm text-gray-500">
                Carregando produtos...
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                {filteredProducts.map((product) => {
                  const pricing = resolveProductPricing(product, nightlyOffer);
                  return (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => handleProductClick(product)}
                      className={`flex min-h-[88px] flex-col justify-between rounded-xl border bg-white p-3 text-left shadow-xs active:scale-[0.98] cursor-pointer ${
                        pricing.isNightlyOffer
                          ? "border-emerald-400 ring-1 ring-emerald-200"
                          : "border-black/10"
                      }`}
                    >
                      <div>
                        <p className="line-clamp-2 text-xs font-bold text-gray-900">
                          {product.name}
                        </p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {pricing.isNightlyOffer ? (
                            <span className="inline-flex items-center gap-0.5 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                              <Flame className="h-2.5 w-2.5" />-
                              {pricing.discountPercent}%
                            </span>
                          ) : null}
                          {product.in_stock === false ? (
                            <span className="inline-block rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                              Esgotado (0)
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <div className="mt-2 flex items-center justify-between">
                        {pricing.isNightlyOffer ? (
                          <div className="flex flex-col leading-tight">
                            <span className="text-[10px] text-zinc-400 line-through">
                              {formatBRL(pricing.originalBasePrice)}
                            </span>
                            <span className="text-sm font-bold text-emerald-600">
                              {formatBRL(pricing.effectiveBasePrice)}
                            </span>
                          </div>
                        ) : (
                          (() => {
                            const display = getProductDisplayPrice(product);
                            return (
                              <span className="text-sm font-bold text-zinc-900">
                                {display.isStartingFrom
                                  ? `A partir de ${formatBRL(display.price)}`
                                  : formatBRL(display.price)}
                              </span>
                            );
                          })()
                        )}
                        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-zinc-900 text-white">
                          <Plus className="h-4 w-4" />
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* Tab 2: Active Orders & Open Tabs */
          <div className="space-y-3">
            {waiterOrders.length === 0 ? (
              <div className="rounded-xl border border-black/10 bg-white p-8 text-center text-sm text-gray-500">
                Nenhum pedido ativo ou comanda aberta no momento.
              </div>
            ) : (
              waiterOrders.map((order) => {
                const isConcludedOrReady =
                  order.status === "CONCLUDED" || order.status === "READY";
                const isPaid = order.payment_status === "PAID";
                const canReceivePayment =
                  !isPaid && order.status !== "CANCELLED";
                const canReleaseTable =
                  isPaid &&
                  order.delivery_type !== "DELIVERY" &&
                  (order.status === "PREPARING" || order.status === "READY");
                return (
                  <article
                    key={order.id}
                    className={`rounded-xl border bg-white p-3.5 shadow-xs space-y-2.5 ${
                      isConcludedOrReady
                        ? "border-emerald-300 bg-emerald-50/20"
                        : "border-black/10"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-base font-bold text-gray-900">
                            #{order.display_number}
                          </span>
                          <Badge
                            variant={
                              isConcludedOrReady
                                ? "success"
                                : order.status === "PREPARING"
                                ? "secondary"
                                : "neutral"
                            }
                          >
                            {order.status === "CONCLUDED"
                              ? "Pronto"
                              : getOrderStatusLabel(order.status)}
                          </Badge>
                          {!isPaid ? (
                            <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                              Em aberto (A pagar)
                            </span>
                          ) : (
                            <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                              Pago • {formatWaiterPaymentLabel(order.payment_method)}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-sm font-semibold text-gray-800">
                          {order.customer_name}
                        </p>
                        <p className="text-[11px] text-gray-500">
                          {formatMaceioTime(order.created_at)} •{" "}
                          {formatOrderType(
                            order.delivery_type,
                            order.table_number
                          )}
                        </p>
                      </div>
                      <span className="text-sm font-bold text-gray-900">
                        {formatBRL(order.total)}
                      </span>
                    </div>

                    <ul className="space-y-1 rounded-lg bg-gray-50 p-2.5 text-xs text-gray-700">
                      {order.items.map((item) => (
                        <li key={item.id}>
                          <strong>{item.quantity}x</strong> {item.product_name}
                          {item.addons_json.length > 0 ? (
                            <span className="text-gray-500">
                              {" "}
                              (
                              {item.addons_json
                                .map((a) =>
                                  formatSelectedAddonLabel(a, item.addons_json)
                                )
                                .join(", ")}
                              )
                            </span>
                          ) : null}
                          {item.notes ? (
                            <span className="block italic text-[11px] text-gray-500">
                              Obs: {item.notes}
                            </span>
                          ) : null}
                        </li>
                      ))}
                    </ul>

                    {(() => {
                      const canEditOrder =
                        order.status === "PENDING" ||
                        order.status === "PREPARING" ||
                        order.status === "READY";
                      const canAppend = isOrderOpenForItemAppend(order);
                      const isInPrintCooldown =
                        (printCooldownUntilByOrder[order.id] ?? 0) >
                        cooldownTick;

                      return (
                        <div className="space-y-2">
                          {canReceivePayment ? (
                            <Button
                              type="button"
                              disabled={!isCashOpen}
                              onClick={() => setSettleTarget(order)}
                              data-testid={`waiter-pay-order-${order.display_number}`}
                              className="min-h-[44px] w-full bg-emerald-700 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                            >
                              <DollarSign className="h-4 w-4" />
                              Receber pagamento
                            </Button>
                          ) : canReleaseTable ? (
                            <Button
                              type="button"
                              variant="outline"
                              disabled={concludingOrderId === order.id}
                              onClick={() => void handleConcludePaidOrder(order)}
                              className="min-h-[40px] w-full border-emerald-300 bg-emerald-50 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {concludingOrderId === order.id
                                ? "Liberando..."
                                : "Entregue / Liberar mesa"}
                            </Button>
                          ) : null}
                          <div className="flex flex-wrap gap-2">
                            {canEditOrder ? (
                              <Button
                                type="button"
                                variant="outline"
                                disabled={!isCashOpen}
                                onClick={() => setEditTarget(order)}
                                className="min-h-[44px] flex-1 border-black/15 text-xs font-semibold"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                Editar
                              </Button>
                            ) : null}
                            {canAppend ? (
                              <Button
                                type="button"
                                variant="outline"
                                disabled={!isCashOpen}
                                onClick={() => setAppendTarget(order)}
                                className="min-h-[44px] flex-1 border-black/15 text-xs font-semibold"
                              >
                                <Plus className="h-4 w-4" />
                                Acréscimo
                              </Button>
                            ) : null}
                            <Button
                              type="button"
                              variant="outline"
                              disabled={isInPrintCooldown || requestingPrint}
                              onClick={() => {
                                setPrintRequestError(null);
                                setLastPrintType(null);
                                setPrintTarget(order);
                              }}
                              data-testid={`waiter-print-order-${order.display_number}`}
                              className="min-h-[44px] border-black/15 px-3 text-xs font-semibold"
                            >
                              <Printer className="h-3.5 w-3.5" />
                              {isInPrintCooldown ? "Enviado!" : "Imprimir"}
                            </Button>
                          </div>
                        </div>
                      );
                    })()}
                  </article>
                );
              })
            )}
          </div>
        )}
      </main>

      {/* Sticky Footer CTA on New Order Tab */}
      {activeTab === "new_order" ? (
        <div className="fixed bottom-0 left-1/2 z-20 w-full max-w-md -translate-x-1/2 border-t border-black/10 bg-white px-3.5 py-3 shadow-lg">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="text-gray-600">
              {cart.reduce((s, l) => s + l.quantity, 0)} item(ns) •{" "}
              {payLater
                ? "Conta da Mesa"
                : formatWaiterPaymentLabel(paymentMethod)}
            </span>
            <span className="text-base font-bold text-gray-900">
              {formatBRL(cartTotal)}
            </span>
          </div>
          <Button
            type="button"
            disabled={
              submitting ||
              cart.length === 0 ||
              !isCashOpen ||
              newOrderCashInvalid
            }
            onClick={handleSendToKitchen}
            className="min-h-[46px] w-full bg-zinc-900 text-sm font-bold text-white hover:bg-zinc-800 disabled:opacity-50"
          >
            {submitting ? "Enviando..." : "Enviar para Cozinha"}
          </Button>
        </div>
      ) : null}

      {/* Inline Addon Picker Drawer for New Order */}
      {addonProduct ? (
        <div className="fixed inset-0 z-40 mx-auto flex max-w-md flex-col bg-white">
          <div className="flex items-center justify-between border-b border-black/10 px-4 py-3">
            <div>
              <h3 className="text-sm font-bold text-gray-900">
                {addonProduct.name}
              </h3>
              <p className="text-xs text-gray-500">
                {(() => {
                  const pricing = resolveProductPricing(addonProduct, nightlyOffer);
                  if (pricing.isNightlyOffer) {
                    return (
                      <span className="flex items-baseline gap-1.5">
                        <span className="text-zinc-400 line-through">
                          {formatBRL(pricing.originalBasePrice)}
                        </span>
                        <span className="font-bold text-emerald-600">
                          {formatBRL(pricing.effectiveBasePrice)}
                        </span>
                      </span>
                    );
                  }
                  const display = getProductDisplayPrice(addonProduct);
                  return display.isStartingFrom
                    ? `A partir de ${formatBRL(display.price)}`
                    : formatBRL(display.price);
                })()}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAddonProduct(null)}
              className="min-h-[38px] rounded-lg border border-black/15 px-3 text-xs font-semibold cursor-pointer"
            >
              Cancelar
            </button>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            <AdminAddonGroupsPicker
              groups={addonProduct.addon_groups}
              selections={addonSelections}
              validation={addonValidation}
              onChange={setAddonSelections}
              touchSize="md"
              productBasePrice={
                resolveProductPricing(addonProduct, nightlyOffer)
                  .effectiveBasePrice
              }
            />

            <Input
              value={addonNotes}
              onChange={(e) => setAddonNotes(e.target.value)}
              placeholder="Observação do item (opcional)"
              className="h-11 text-xs"
            />
          </div>

          <div className="flex items-center gap-3 border-t border-black/10 bg-gray-50 p-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAddonQty((q) => Math.max(1, q - 1))}
                className="flex h-11 w-11 items-center justify-center rounded-lg border border-black/15 bg-white cursor-pointer"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="w-6 text-center text-sm font-bold">
                {addonQty}
              </span>
              <button
                type="button"
                onClick={() => setAddonQty((q) => q + 1)}
                className="flex h-11 w-11 items-center justify-center rounded-lg border border-black/15 bg-white cursor-pointer"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
            <Button
              type="button"
              disabled={!addonValidation?.isValid}
              onClick={confirmAddonProduct}
              className="min-h-[44px] flex-1 bg-zinc-900 text-sm font-bold text-white"
            >
              Incluir Item
            </Button>
          </div>
        </div>
      ) : null}

      {/* Shared Append Items Modal */}
      <AddOrderItemsModal
        order={appendTarget}
        open={Boolean(appendTarget)}
        onOpenChange={(open) => {
          if (!open) setAppendTarget(null);
        }}
        isCashRegisterOpen={isCashOpen}
        isWaiterMode
        onAdditionSubmitted={(payload) => {
          setSuccessMsg(
            `Acréscimo enviado para a cozinha! Pedido #${payload.displayNumber}`
          );
          setTimeout(() => setSuccessMsg(null), 4000);
        }}
        onItemsAdded={fetchOrders}
      />

      {/* Shared Edit Order Item Modal */}
      <EditOrderItemModal
        order={editTarget}
        open={Boolean(editTarget)}
        onOpenChange={(open) => {
          if (!open) setEditTarget(null);
        }}
        isWaiterMode
        onSaved={async (payload) => {
          setSuccessMsg(
            payload.divergenceMessage
              ? `Alteração enviada para a cozinha! (${payload.divergenceMessage})`
              : `Alteração enviada para a cozinha! Pedido #${payload.displayNumber}`
          );
          setTimeout(() => setSuccessMsg(null), 5000);
          await fetchOrders();
        }}
      />

      {/* Shared Settle Payment Modal (Independent Waiter Checkout) */}
      <SettlePaymentModal
        order={settleTarget}
        isWaiterMode
        onOpenChange={(open) => {
          if (!open) setSettleTarget(null);
        }}
        onSettled={async (result) => {
          setSuccessMsg(
            result?.printQueued
              ? "Pagamento recebido! Comprovante enviado para a impressora do balcão"
              : "Pagamento recebido com sucesso!"
          );
          setTimeout(() => setSuccessMsg(null), 5000);
          await fetchOrders();
        }}
      />

      {/* Remote Print Sheet Modal */}
      <BottomSheetModal
        open={Boolean(printTarget)}
        onOpenChange={(open) => {
          if (!open && !requestingPrint) {
            setPrintTarget(null);
            setPrintRequestError(null);
          }
        }}
        title={
          printTarget ? `Imprimir Pedido #${printTarget.display_number}` : "Imprimir"
        }
        description="Escolha qual via enviar para a impressora térmica do caixa."
        className="sm:max-w-md"
      >
        {printTarget ? (
          <div className="p-5 space-y-3">
            <div className="pr-8">
              <h3 className="text-base font-bold text-gray-900">
                Imprimir Pedido #{printTarget.display_number}
              </h3>
              <p className="text-xs text-gray-500">
                {printTarget.customer_name} • {formatBRL(printTarget.total)}
              </p>
            </div>

            {printRequestError ? (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700 space-y-2"
              >
                <p className="font-medium">{printRequestError}</p>
                {lastPrintType ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={requestingPrint}
                    onClick={() => requestRemotePrint(printTarget, lastPrintType)}
                    className="h-8 border-rose-300 bg-white text-rose-800 hover:bg-rose-100"
                  >
                    Tentar novamente
                  </Button>
                ) : null}
              </div>
            ) : null}

            <div className="space-y-2">
              <button
                type="button"
                disabled={requestingPrint}
                onClick={() => requestRemotePrint(printTarget, "customer")}
                className="flex min-h-[52px] w-full items-center justify-between rounded-xl border border-black/15 bg-white px-4 text-left text-sm font-semibold text-gray-900 transition hover:bg-gray-50 active:scale-[0.99] disabled:opacity-60 cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Printer className="h-4 w-4 text-emerald-700" />
                  <span>
                    <span className="block">Via do Cliente / Conta</span>
                    <span className="block text-[11px] font-normal text-gray-500">
                      Conferência com preços e total
                    </span>
                  </span>
                </span>
              </button>

              <button
                type="button"
                disabled={requestingPrint}
                onClick={() => requestRemotePrint(printTarget, "kitchen")}
                className="flex min-h-[52px] w-full items-center justify-between rounded-xl border border-black/15 bg-white px-4 text-left text-sm font-semibold text-gray-900 transition hover:bg-gray-50 active:scale-[0.99] disabled:opacity-60 cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Printer className="h-4 w-4 text-amber-700" />
                  <span>
                    <span className="block">Via da Cozinha</span>
                    <span className="block text-[11px] font-normal text-gray-500">
                      Comanda de produção sem valores
                    </span>
                  </span>
                </span>
              </button>

              <button
                type="button"
                disabled={requestingPrint}
                onClick={() => requestRemotePrint(printTarget, "both")}
                className="flex min-h-[52px] w-full items-center justify-between rounded-xl bg-zinc-900 px-4 text-left text-sm font-semibold text-white transition hover:bg-zinc-800 active:scale-[0.99] disabled:opacity-60 cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Printer className="h-4 w-4 text-amber-400" />
                  <span>
                    <span className="block">Ambas (Cozinha + Cliente)</span>
                    <span className="block text-[11px] font-normal text-zinc-300">
                      Imprime as duas vias em sequência
                    </span>
                  </span>
                </span>
              </button>
            </div>
          </div>
        ) : null}
      </BottomSheetModal>

      {!isCashOpen ? (
        <span className="sr-only">
          <Unlock className="hidden" />
        </span>
      ) : null}
    </div>
  );
}
