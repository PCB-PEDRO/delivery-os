"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
  Check,
  Clock3,
  CreditCard,
  Lock,
  Minus,
  Plus,
  Printer,
  Search,
  ShoppingBag,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  calculateItemPrice,
  validateAddonSelections,
  type AddonSelectionsMap,
} from "@/lib/domain/addons";
import { formatPhoneDisplay } from "@/lib/domain/customers";
import { buildReceiptUrl } from "@/lib/domain/receipt";
import { formatBRL, roundCurrency } from "@/lib/utils/currency";
import type {
  AddonGroup,
  AddonGroupWithItems,
  AddonItem,
  Category,
  Customer,
  Neighborhood,
  OrderPaymentMethod,
  PaymentMethod,
  Product,
  ProductWithAddons,
  SelectedAddon,
} from "@/types/database";

interface PosOrderModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isCashRegisterOpen?: boolean;
  onOrderCreated: () => Promise<void> | void;
}

interface PosCartLine {
  lineId: string;
  product: ProductWithAddons;
  quantity: number;
  selectedAddons: SelectedAddon[];
  unitPrice: number;
  totalPrice: number;
  notes: string;
}

type PosDeliveryMode = "COUNTER" | "TABLE" | "PICKUP" | "DELIVERY";

export function PosOrderModal({
  open,
  onOpenChange,
  isCashRegisterOpen = true,
  onOrderCreated,
}: PosOrderModalProps) {
  const [loadingCatalog, setLoadingCatalog] = React.useState(false);
  const [catalogLoaded, setCatalogLoaded] = React.useState(false);
  const [categories, setCategories] = React.useState<Category[]>([]);
  const [products, setProducts] = React.useState<ProductWithAddons[]>([]);
  const [neighborhoods, setNeighborhoods] = React.useState<Neighborhood[]>([]);

  const [search, setSearch] = React.useState("");
  const [selectedCategoryId, setSelectedCategoryId] = React.useState<string>("ALL");
  const [cart, setCart] = React.useState<PosCartLine[]>([]);

  // Inline addon selector state when a product has addon_groups
  const [addonModalProduct, setAddonModalProduct] =
    React.useState<ProductWithAddons | null>(null);
  const [addonSelections, setAddonSelections] =
    React.useState<AddonSelectionsMap>({});
  const [addonQty, setAddonQty] = React.useState(1);
  const [addonNotes, setAddonNotes] = React.useState("");

  // Order metadata & payment state
  const [deliveryType, setDeliveryType] =
    React.useState<PosDeliveryMode>("COUNTER");
  const [tableNumber, setTableNumber] = React.useState("");
  const [customerName, setCustomerName] = React.useState("");
  const [customerPhone, setCustomerPhone] = React.useState("");
  const [neighborhoodId, setNeighborhoodId] = React.useState("");
  const [street, setStreet] = React.useState("");
  const [addressNumber, setAddressNumber] = React.useState("");
  const [complement, setComplement] = React.useState("");
  const [reference, setReference] = React.useState("");
  const [manualDiscountStr, setManualDiscountStr] = React.useState("");
  const [payLater, setPayLater] = React.useState(false);
  const [paymentMethod, setPaymentMethod] =
    React.useState<PaymentMethod>("PIX");
  const [changeForStr, setChangeForStr] = React.useState("");
  const [paymentNotes, setPaymentNotes] = React.useState("");

  // Customer autocomplete state
  const [customerQuery, setCustomerQuery] = React.useState("");
  const [customerSuggestions, setCustomerSuggestions] = React.useState<
    Customer[]
  >([]);
  const [searchingCustomers, setSearchingCustomers] = React.useState(false);
  const [showSuggestions, setShowSuggestions] = React.useState(false);
  const [selectedCustomerHint, setSelectedCustomerHint] = React.useState<
    string | null
  >(null);

  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const customerBoxRef = React.useRef<HTMLDivElement>(null);
  const suppressSearchRef = React.useRef(false);

  const loadCatalog = React.useCallback(async () => {
    setLoadingCatalog(true);
    setError(null);
    try {
      const [menuRes, neighRes] = await Promise.all([
        fetch("/api/admin/menu", { cache: "no-store" }),
        fetch("/api/admin/neighborhoods", { cache: "no-store" }),
      ]);

      if (!menuRes.ok) {
        throw new Error("Erro ao carregar cardápio.");
      }

      const menuBody = (await menuRes.json()) as {
        categories?: Category[];
        products?: Product[];
        addonGroups?: AddonGroup[];
        addonItems?: AddonItem[];
      };
      const neighBody = neighRes.ok
        ? ((await neighRes.json()) as { neighborhoods?: Neighborhood[] })
        : { neighborhoods: [] };

      const activeCategories = (menuBody.categories ?? []).filter((c) => c.active);
      const activeCatIds = new Set(activeCategories.map((c) => c.id));
      const allGroups = menuBody.addonGroups ?? [];
      const allAddonItems = (menuBody.addonItems ?? []).filter((i) => i.available);

      const composedProducts: ProductWithAddons[] = (menuBody.products ?? [])
        .filter((p) => p.available && activeCatIds.has(p.category_id))
        .map((product) => {
          const groups: AddonGroupWithItems[] = allGroups
            .filter((g) => g.product_id === product.id)
            .sort((a, b) => a.sort_order - b.sort_order)
            .map((g) => ({
              ...g,
              items: allAddonItems.filter((item) => item.group_id === g.id),
            }));
          return {
            ...product,
            addon_groups: groups,
          };
        });

      const activeNeighborhoods = (neighBody.neighborhoods ?? []).filter(
        (n) => n.active
      );

      setCategories(activeCategories);
      setProducts(composedProducts);
      setNeighborhoods(activeNeighborhoods);
      if (activeNeighborhoods.length > 0) {
        setNeighborhoodId((prev) => prev || activeNeighborhoods[0].id);
      }
      setCatalogLoaded(true);
    } catch {
      setError("Não foi possível carregar os produtos para o PDV.");
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  React.useEffect(() => {
    if (!open) return;
    if (!catalogLoaded) {
      loadCatalog();
    }
    const t = setTimeout(() => {
      searchInputRef.current?.focus();
    }, 60);
    return () => clearTimeout(t);
  }, [open, catalogLoaded, loadCatalog]);

  // Debounced customer autocomplete lookup (250ms)
  React.useEffect(() => {
    if (suppressSearchRef.current) {
      suppressSearchRef.current = false;
      return;
    }

    const q = customerQuery.trim();
    if (q.length < 2) {
      setCustomerSuggestions([]);
      setShowSuggestions(false);
      setSearchingCustomers(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearchingCustomers(true);
      try {
        const res = await fetch(
          `/api/admin/customers?q=${encodeURIComponent(q)}`,
          { cache: "no-store", signal: controller.signal }
        );
        if (!res.ok) return;
        const body = (await res.json()) as { customers?: Customer[] };
        const found = body.customers ?? [];
        setCustomerSuggestions(found);
        setShowSuggestions(found.length > 0);
      } catch {
        // Ignore aborted or transient autocomplete errors
      } finally {
        setSearchingCustomers(false);
      }
    }, 250);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [customerQuery]);

  // Close customer suggestions dropdown on outside click
  React.useEffect(() => {
    if (!showSuggestions) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        customerBoxRef.current &&
        !customerBoxRef.current.contains(event.target as Node)
      ) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [showSuggestions]);

  const handleSelectCustomer = (customer: Customer) => {
    suppressSearchRef.current = true;
    setCustomerName(customer.full_name);
    setCustomerPhone(formatPhoneDisplay(customer.phone));
    if (
      customer.neighborhood_id &&
      neighborhoods.some((n) => n.id === customer.neighborhood_id)
    ) {
      setNeighborhoodId(customer.neighborhood_id);
    }
    setStreet(customer.street ?? "");
    setAddressNumber(customer.address_number ?? "");
    setComplement(customer.complement ?? "");
    setReference(customer.reference ?? "");
    setCustomerSuggestions([]);
    setShowSuggestions(false);
    setSelectedCustomerHint(
      `Cliente carregado (${customer.orders_count} pedido${
        customer.orders_count === 1 ? "" : "s"
      }) • você pode editar os dados`
    );
  };

  const resetForm = () => {
    setCart([]);
    setAddonModalProduct(null);
    setDeliveryType("COUNTER");
    setTableNumber("");
    setCustomerName("");
    setCustomerPhone("");
    setCustomerQuery("");
    setCustomerSuggestions([]);
    setShowSuggestions(false);
    setSelectedCustomerHint(null);
    setStreet("");
    setAddressNumber("");
    setComplement("");
    setReference("");
    setManualDiscountStr("");
    setPayLater(false);
    setPaymentMethod("PIX");
    setChangeForStr("");
    setPaymentNotes("");
    setError(null);
  };

  const filteredProducts = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const matchCat =
        selectedCategoryId === "ALL" || p.category_id === selectedCategoryId;
      const matchSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q);
      return matchCat && matchSearch;
    });
  }, [products, selectedCategoryId, search]);

  const handleProductClick = (product: ProductWithAddons) => {
    setError(null);
    const hasGroups = product.addon_groups.some((g) => g.items.length > 0);
    if (!hasGroups) {
      setCart((prev) => {
        const existingIndex = prev.findIndex(
          (line) =>
            line.product.id === product.id &&
            line.selectedAddons.length === 0 &&
            !line.notes
        );
        if (existingIndex >= 0) {
          return prev.map((line, idx) => {
            if (idx !== existingIndex) return line;
            const nextQty = line.quantity + 1;
            return {
              ...line,
              quantity: nextQty,
              totalPrice: roundCurrency(line.unitPrice * nextQty),
            };
          });
        }
        return [
          ...prev,
          {
            lineId: `${product.id}-${Date.now()}-${Math.random()}`,
            product,
            quantity: 1,
            selectedAddons: [],
            unitPrice: Number(product.base_price),
            totalPrice: Number(product.base_price),
            notes: "",
          },
        ];
      });
      return;
    }

    setAddonModalProduct(product);
    setAddonSelections({});
    setAddonQty(1);
    setAddonNotes("");
  };

  const toggleAddonOption = (
    group: AddonGroupWithItems,
    item: AddonItem
  ) => {
    setAddonSelections((prev) => {
      const groupMap = { ...(prev[group.id] ?? {}) };
      const currentQty = groupMap[item.id] ?? 0;

      if (group.max_select === 1) {
        if (currentQty > 0 && group.min_select === 0) {
          return { ...prev, [group.id]: {} };
        }
        return { ...prev, [group.id]: { [item.id]: 1 } };
      }

      if (currentQty > 0) {
        delete groupMap[item.id];
        return { ...prev, [group.id]: groupMap };
      }

      const totalSelected = Object.values(groupMap).reduce((s, q) => s + q, 0);
      if (group.max_select > 0 && totalSelected >= group.max_select) {
        return prev;
      }

      groupMap[item.id] = 1;
      return { ...prev, [group.id]: groupMap };
    });
  };

  const confirmAddonProduct = () => {
    if (!addonModalProduct) return;
    const validation = validateAddonSelections(
      addonModalProduct.addon_groups,
      addonSelections
    );
    if (!validation.isValid) return;

    const selectedAddons: SelectedAddon[] = [];
    for (const group of addonModalProduct.addon_groups) {
      const groupSel = addonSelections[group.id] ?? {};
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
          });
        }
      }
    }

    const { unitPrice, totalPrice } = calculateItemPrice({
      basePrice: Number(addonModalProduct.base_price),
      selectedAddons,
      quantity: addonQty,
    });

    setCart((prev) => [
      ...prev,
      {
        lineId: `${addonModalProduct.id}-${Date.now()}-${Math.random()}`,
        product: addonModalProduct,
        quantity: addonQty,
        selectedAddons,
        unitPrice,
        totalPrice,
        notes: addonNotes.trim(),
      },
    ]);
    setAddonModalProduct(null);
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
        .filter((line): line is PosCartLine => line !== null)
    );
  };

  const subtotal = roundCurrency(
    cart.reduce((sum, line) => sum + line.totalPrice, 0)
  );
  const parsedDiscount = Math.max(
    0,
    Number(manualDiscountStr.replace(",", ".")) || 0
  );
  const effectiveDiscount = roundCurrency(Math.min(parsedDiscount, subtotal));
  const selectedNeighborhood =
    deliveryType === "DELIVERY"
      ? neighborhoods.find((n) => n.id === neighborhoodId) ?? null
      : null;
  const deliveryFee = selectedNeighborhood
    ? roundCurrency(selectedNeighborhood.delivery_fee)
    : 0;
  const total = roundCurrency(
    Math.max(0, subtotal - effectiveDiscount) + deliveryFee
  );

  const addonValidation = addonModalProduct
    ? validateAddonSelections(addonModalProduct.addon_groups, addonSelections)
    : null;

  const canUseOpenTab =
    deliveryType === "TABLE" || deliveryType === "COUNTER";
  const effectivePayLater = canUseOpenTab && payLater;

  React.useEffect(() => {
    if (!canUseOpenTab && payLater) {
      setPayLater(false);
    }
  }, [canUseOpenTab, payLater]);

  const submitOrder = async (printAfter: boolean) => {
    if (!isCashRegisterOpen) {
      setError("Abra o caixa antes de lançar pedidos.");
      return;
    }

    if (cart.length === 0) {
      setError("Adicione ao menos 1 item para lançar o pedido.");
      return;
    }

    if (effectivePayLater && customerName.trim().length < 2) {
      setError(
        "Para 'Comanda Aberta (Pagar ao final)', informe o nome do cliente."
      );
      return;
    }

    if (deliveryType === "TABLE" && !tableNumber.trim()) {
      setError("Informe o número da mesa.");
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const effectivePaymentMethod: OrderPaymentMethod = effectivePayLater
        ? "PAY_LATER"
        : paymentMethod;
      const parsedChangeFor =
        !effectivePayLater && paymentMethod === "CASH" && changeForStr.trim()
          ? Number(changeForStr.replace(",", "."))
          : null;

      const response = await fetch("/api/admin/orders/pos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deliveryType,
          tableNumber: deliveryType === "TABLE" ? tableNumber.trim() : undefined,
          customerName: customerName.trim() || undefined,
          customerPhone: customerPhone.trim() || undefined,
          neighborhoodId:
            deliveryType === "DELIVERY" ? neighborhoodId : undefined,
          address:
            deliveryType === "DELIVERY"
              ? {
                  street: street.trim(),
                  number: addressNumber.trim(),
                  complement: complement.trim() || undefined,
                  reference: reference.trim() || undefined,
                }
              : undefined,
          manualDiscount: effectiveDiscount,
          paymentMethod: effectivePaymentMethod,
          paymentStatus: effectivePayLater ? "PAY_LATER" : "PAID",
          changeFor: parsedChangeFor,
          paymentNotes: paymentNotes.trim() || undefined,
          items: cart.map((line) => ({
            productId: line.product.id,
            quantity: line.quantity,
            selectedAddonItemIds: line.selectedAddons.flatMap((a) =>
              Array.from({ length: a.quantity }, () => a.item_id)
            ),
            notes: line.notes || undefined,
          })),
        }),
      });

      const body = (await response.json().catch(() => ({}))) as {
        orderId?: string;
        error?: string;
      };

      if (!response.ok || !body.orderId) {
        setError(body.error ?? "Não foi possível lançar o pedido.");
        return;
      }

      await onOrderCreated();

      if (printAfter) {
        window.open(
          buildReceiptUrl(body.orderId, "kitchen", true),
          "_blank",
          "width=420,height=680"
        );
      }

      resetForm();
      onOpenChange(false);
    } catch {
      setError("Erro de conexão ao lançar pedido de balcão.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[1px]" />
        <DialogPrimitive.Content className="fixed left-1/2 top-1/2 z-50 flex h-[92dvh] w-[96vw] max-w-6xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-black/10 bg-gray-50 shadow-2xl focus:outline-none">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-black/10 bg-white px-5 py-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-zinc-900 text-white">
                <ShoppingBag className="h-4 w-4" />
              </div>
              <div>
                <DialogPrimitive.Title className="text-base font-bold text-gray-900">
                  Novo Pedido de Balcão / PDV
                </DialogPrimitive.Title>
                <DialogPrimitive.Description className="text-xs text-gray-500">
                  Lançamento rápido direto na cozinha (entra automaticamente Em Preparo).
                </DialogPrimitive.Description>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {cart.length > 0 ? (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs font-medium text-gray-500 hover:text-rose-600 cursor-pointer"
                >
                  Limpar tudo
                </button>
              ) : null}
              <DialogPrimitive.Close
                aria-label="Fechar PDV"
                className="flex h-9 w-9 items-center justify-center rounded-full text-gray-600 hover:bg-gray-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </DialogPrimitive.Close>
            </div>
          </div>

          {/* 2-Column Body */}
          <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
            {/* Left: Catalog */}
            <div className="relative flex min-h-0 flex-col border-b border-black/10 bg-gray-50 lg:col-span-7 lg:border-b-0 lg:border-r">
              <div className="space-y-2.5 border-b border-black/[0.06] bg-white p-3.5">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                  <Input
                    ref={searchInputRef}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar produto por nome ou descrição..."
                    className="h-10 pl-9 text-sm"
                  />
                </div>

                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  <button
                    type="button"
                    onClick={() => setSelectedCategoryId("ALL")}
                    className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
                      selectedCategoryId === "ALL"
                        ? "bg-zinc-900 text-white"
                        : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                    }`}
                  >
                    Todos ({products.length})
                  </button>
                  {categories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCategoryId(cat.id)}
                      className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
                        selectedCategoryId === cat.id
                          ? "bg-zinc-900 text-white"
                          : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                      }`}
                    >
                      {cat.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-3.5">
                {loadingCatalog ? (
                  <p className="py-12 text-center text-sm text-gray-500">
                    Carregando cardápio...
                  </p>
                ) : filteredProducts.length === 0 ? (
                  <p className="py-12 text-center text-sm text-gray-500">
                    Nenhum produto ativo encontrado.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {filteredProducts.map((product) => {
                      const hasAddons = product.addon_groups.some(
                        (g) => g.items.length > 0
                      );
                      return (
                        <button
                          key={product.id}
                          type="button"
                          onClick={() => handleProductClick(product)}
                          className="flex flex-col justify-between rounded-lg border border-black/10 bg-white p-3 text-left shadow-xs transition hover:border-zinc-900 hover:bg-amber-50/40 active:scale-[0.99] cursor-pointer"
                        >
                          <div>
                            <p className="line-clamp-2 text-xs font-semibold text-gray-900">
                              {product.name}
                            </p>
                            {hasAddons ? (
                              <span className="mt-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                                + Adicionais
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-2.5 flex items-center justify-between">
                            <span className="text-sm font-bold text-zinc-900">
                              {formatBRL(product.base_price)}
                            </span>
                            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-100 text-zinc-800">
                              <Plus className="h-3.5 w-3.5" />
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Nested Addon Selector Overlay inside Left Pane */}
              {addonModalProduct ? (
                <div className="absolute inset-0 z-20 flex flex-col bg-white">
                  <div className="flex items-center justify-between border-b border-black/10 px-4 py-3">
                    <div>
                      <h4 className="text-sm font-bold text-gray-900">
                        {addonModalProduct.name}
                      </h4>
                      <p className="text-xs text-gray-500">
                        Base: {formatBRL(addonModalProduct.base_price)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAddonModalProduct(null)}
                      className="rounded-md border border-black/12 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
                    >
                      Voltar
                    </button>
                  </div>

                  <div className="flex-1 space-y-4 overflow-y-auto p-4">
                    {addonModalProduct.addon_groups.map((group) => {
                      const status = addonValidation?.groupStatus[group.id];
                      return (
                        <div
                          key={group.id}
                          className="rounded-lg border border-black/10 p-3"
                        >
                          <div className="mb-2 flex items-center justify-between">
                            <div>
                              <p className="text-xs font-bold text-gray-900">
                                {group.name}
                              </p>
                              <p className="text-[11px] text-gray-500">
                                {group.min_select > 0
                                  ? `Obrigatório (mín. ${group.min_select}`
                                  : "Opcional ("}
                                {group.max_select > 0
                                  ? `${group.min_select > 0 ? ", " : ""}máx. ${group.max_select})`
                                  : ")"}
                              </p>
                            </div>
                            {group.min_select > 0 ? (
                              <Badge
                                variant={
                                  status?.isSatisfied ? "success" : "danger"
                                }
                              >
                                {status?.isSatisfied ? "OK" : "Obrigatório"}
                              </Badge>
                            ) : null}
                          </div>

                          <div className="space-y-1.5">
                            {group.items.map((item) => {
                              const checked =
                                (addonSelections[group.id]?.[item.id] ?? 0) > 0;
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  onClick={() => toggleAddonOption(group, item)}
                                  className={`flex w-full items-center justify-between rounded-md border px-3 py-2 text-xs cursor-pointer ${
                                    checked
                                      ? "border-zinc-900 bg-zinc-900/5 font-semibold text-gray-900"
                                      : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                                  }`}
                                >
                                  <span className="flex items-center gap-2">
                                    <span
                                      className={`flex h-4 w-4 items-center justify-center rounded border ${
                                        checked
                                          ? "border-zinc-900 bg-zinc-900 text-white"
                                          : "border-gray-300"
                                      }`}
                                    >
                                      {checked ? (
                                        <Check className="h-3 w-3" />
                                      ) : null}
                                    </span>
                                    {item.name}
                                  </span>
                                  <span>
                                    {item.price > 0
                                      ? `+ ${formatBRL(item.price)}`
                                      : "Grátis"}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}

                    <div>
                      <label className="mb-1 block text-xs font-medium text-gray-700">
                        Observação do item (opcional)
                      </label>
                      <Input
                        value={addonNotes}
                        onChange={(e) => setAddonNotes(e.target.value)}
                        placeholder="Ex: Sem cebola, ponto da carne..."
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 border-t border-black/10 bg-gray-50 px-4 py-3">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setAddonQty((q) => Math.max(1, q - 1))}
                        className="flex h-9 w-9 items-center justify-center rounded-md border border-black/15 bg-white cursor-pointer"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-6 text-center text-sm font-bold">
                        {addonQty}
                      </span>
                      <button
                        type="button"
                        onClick={() => setAddonQty((q) => q + 1)}
                        className="flex h-9 w-9 items-center justify-center rounded-md border border-black/15 bg-white cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <Button
                      type="button"
                      disabled={!addonValidation?.isValid}
                      onClick={confirmAddonProduct}
                      className="flex-1 bg-zinc-900 text-white hover:bg-zinc-800"
                    >
                      Adicionar ao Pedido
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Right: Cart & Payment */}
            <div className="flex min-h-0 flex-col bg-white lg:col-span-5">
              <div className="flex-1 space-y-4 overflow-y-auto p-4">
                {/* Cart Items */}
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-gray-700">
                      Itens do Pedido ({cart.reduce((s, l) => s + l.quantity, 0)})
                    </h3>
                  </div>

                  {cart.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 p-4 text-center text-xs text-gray-500">
                      Clique nos produtos à esquerda para adicionar rapidamente.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {cart.map((line) => (
                        <div
                          key={line.lineId}
                          className="rounded-lg border border-gray-200 bg-gray-50/70 p-2.5 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold text-gray-900">
                                {line.product.name}
                              </p>
                              {line.selectedAddons.length > 0 ? (
                                <p className="mt-0.5 text-[11px] text-gray-600">
                                  {line.selectedAddons
                                    .map((a) => `+ ${a.item_name}`)
                                    .join(", ")}
                                </p>
                              ) : null}
                              {line.notes ? (
                                <p className="mt-0.5 italic text-[11px] text-gray-500">
                                  Obs: {line.notes}
                                </p>
                              ) : null}
                            </div>
                            <span className="shrink-0 font-bold text-gray-900">
                              {formatBRL(line.totalPrice)}
                            </span>
                          </div>

                          <div className="mt-2 flex items-center justify-between">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => updateCartLineQty(line.lineId, -1)}
                                className="flex h-7 w-7 items-center justify-center rounded border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 cursor-pointer"
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                              <span className="w-6 text-center font-semibold">
                                {line.quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() => updateCartLineQty(line.lineId, 1)}
                                className="flex h-7 w-7 items-center justify-center rounded border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 cursor-pointer"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={() =>
                                setCart((prev) =>
                                  prev.filter((l) => l.lineId !== line.lineId)
                                )
                              }
                              className="inline-flex items-center gap-1 text-[11px] text-rose-600 hover:underline cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                              Remover
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Delivery Mode */}
                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-gray-700">
                    Modalidade
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: "COUNTER", label: "Balcão" },
                        { id: "TABLE", label: "Mesa" },
                        { id: "PICKUP", label: "Retirada" },
                        { id: "DELIVERY", label: "Delivery" },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setDeliveryType(mode.id)}
                        className={`rounded-md border px-2 py-2 text-xs font-semibold cursor-pointer ${
                          deliveryType === mode.id
                            ? "border-zinc-900 bg-zinc-900 text-white"
                            : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>

                  {deliveryType === "TABLE" ? (
                    <div className="mt-2.5">
                      <label className="mb-1 block text-xs font-medium text-gray-700">
                        Número / Identificação da Mesa *
                      </label>
                      <Input
                        value={tableNumber}
                        onChange={(e) => setTableNumber(e.target.value)}
                        placeholder="Ex: 04, Varanda 2"
                        className="h-9 text-xs"
                      />
                    </div>
                  ) : null}

                  {deliveryType === "DELIVERY" ? (
                    <div className="mt-2.5 space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-2.5">
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-gray-700">
                          Bairro *
                        </label>
                        <select
                          value={neighborhoodId}
                          onChange={(e) => setNeighborhoodId(e.target.value)}
                          className="h-9 w-full rounded-md border border-black/12 bg-white px-2 text-xs"
                        >
                          {neighborhoods.map((n) => (
                            <option key={n.id} value={n.id}>
                              {n.name} ({formatBRL(n.delivery_fee)})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div className="col-span-2">
                          <Input
                            value={street}
                            onChange={(e) => setStreet(e.target.value)}
                            placeholder="Rua *"
                            className="h-9 text-xs"
                          />
                        </div>
                        <Input
                          value={addressNumber}
                          onChange={(e) => setAddressNumber(e.target.value)}
                          placeholder="Nº *"
                          className="h-9 text-xs"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <Input
                          value={complement}
                          onChange={(e) => setComplement(e.target.value)}
                          placeholder="Complemento (opcional)"
                          className="h-9 text-xs"
                        />
                        <Input
                          value={reference}
                          onChange={(e) => setReference(e.target.value)}
                          placeholder="Referência (opcional)"
                          className="h-9 text-xs"
                        />
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* Customer Info with Autocomplete */}
                <div ref={customerBoxRef} className="relative space-y-1.5">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-gray-700">
                        Cliente {effectivePayLater ? "*" : "(opcional)"}
                      </label>
                      <Input
                        value={customerName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCustomerName(val);
                          setCustomerQuery(val);
                          setSelectedCustomerHint(null);
                        }}
                        onFocus={() => {
                          if (customerSuggestions.length > 0) {
                            setShowSuggestions(true);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") setShowSuggestions(false);
                        }}
                        placeholder={
                          effectivePayLater
                            ? "Nome completo *"
                            : "Buscar por nome..."
                        }
                        className="h-9 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 flex items-center justify-between text-xs font-medium text-gray-700">
                        <span>Telefone (opcional)</span>
                        {searchingCustomers ? (
                          <span className="text-[10px] text-gray-400">
                            buscando...
                          </span>
                        ) : null}
                      </label>
                      <Input
                        value={customerPhone}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCustomerPhone(val);
                          setCustomerQuery(val);
                          setSelectedCustomerHint(null);
                        }}
                        onFocus={() => {
                          if (customerSuggestions.length > 0) {
                            setShowSuggestions(true);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") setShowSuggestions(false);
                        }}
                        placeholder="(82) 9..."
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>

                  {selectedCustomerHint ? (
                    <p className="flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                      <UserCheck className="h-3.5 w-3.5" />
                      {selectedCustomerHint}
                    </p>
                  ) : null}

                  {showSuggestions && customerSuggestions.length > 0 ? (
                    <div
                      role="listbox"
                      aria-label="Clientes encontrados"
                      className="absolute left-0 right-0 top-[62px] z-30 max-h-56 overflow-y-auto rounded-lg border border-black/15 bg-white shadow-xl divide-y divide-gray-100"
                    >
                      {customerSuggestions.map((customer) => (
                        <button
                          key={customer.id}
                          type="button"
                          onClick={() => handleSelectCustomer(customer)}
                          className="flex w-full items-start justify-between gap-2 px-3 py-2 text-left text-xs transition hover:bg-amber-50 cursor-pointer"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold text-gray-900">
                              {customer.full_name}
                            </p>
                            <p className="truncate text-[11px] text-gray-500">
                              {formatPhoneDisplay(customer.phone)}
                              {customer.neighborhood_name
                                ? ` • ${customer.neighborhood_name}`
                                : ""}
                              {customer.street
                                ? ` — ${customer.street}${
                                    customer.address_number
                                      ? `, ${customer.address_number}`
                                      : ""
                                  }`
                                : ""}
                            </p>
                          </div>
                          <span className="shrink-0 rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-700">
                            {customer.orders_count} ped.
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>

                {/* Discount + Payment */}
                <div className="space-y-2.5 border-t border-gray-200 pt-3">
                  <div className="flex items-center justify-between gap-3">
                    <label className="text-xs font-medium text-gray-700">
                      Desconto manual (R$)
                    </label>
                    <Input
                      type="number"
                      min="0"
                      step="0.50"
                      value={manualDiscountStr}
                      onChange={(e) => setManualDiscountStr(e.target.value)}
                      placeholder="0,00"
                      className="h-8 w-28 text-right text-xs"
                    />
                  </div>

                  {/* Open Tab Toggle (Consumption on-site only: Mesa or Balcão) */}
                  {canUseOpenTab ? (
                    <button
                      type="button"
                      onClick={() => setPayLater((prev) => !prev)}
                      className={`flex w-full items-center justify-between rounded-lg border px-3 py-2.5 text-xs font-semibold transition cursor-pointer ${
                        effectivePayLater
                          ? "border-amber-500 bg-amber-50 text-amber-900 ring-1 ring-amber-400"
                          : "border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100"
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <Clock3 className="h-4 w-4 text-amber-600" />
                        Comanda Aberta (Pagar ao final)
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          effectivePayLater
                            ? "bg-amber-600 text-white"
                            : "bg-gray-200 text-gray-600"
                        }`}
                      >
                        {effectivePayLater ? "Ativo" : "Não"}
                      </span>
                    </button>
                  ) : (
                    <p className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-[11px] text-gray-500">
                      Comanda Aberta disponível apenas para consumo no local (Mesa ou Balcão).
                    </p>
                  )}

                  {effectivePayLater ? (
                    <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 text-xs">
                      <p className="text-[11px] font-medium text-amber-900">
                        Este pedido ficará em <strong>Comandas Abertas</strong>{" "}
                        até o fechamento no caixa. Nome do cliente obrigatório.
                      </p>
                      <Input
                        value={paymentNotes}
                        onChange={(e) => setPaymentNotes(e.target.value)}
                        placeholder="Obs. da comanda (ex: Mesa 04, fechamento ao sair)"
                        className="h-8 bg-white text-xs"
                      />
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-gray-700">
                        <CreditCard className="h-3.5 w-3.5" />
                        Pagamento no ato
                      </label>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: "PIX", label: "PIX" },
                            { id: "CARD_ON_DELIVERY", label: "Cartão" },
                            { id: "CASH", label: "Dinheiro" },
                          ] as const
                        ).map((pm) => (
                          <button
                            key={pm.id}
                            type="button"
                            onClick={() => setPaymentMethod(pm.id)}
                            className={`rounded-md border px-2 py-2 text-xs font-semibold cursor-pointer ${
                              paymentMethod === pm.id
                                ? "border-emerald-700 bg-emerald-700 text-white"
                                : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                            }`}
                          >
                            {pm.label}
                          </button>
                        ))}
                      </div>

                      {paymentMethod === "CASH" ? (
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-xs text-gray-600">
                            Troco para (R$):
                          </label>
                          <Input
                            type="number"
                            min="0"
                            step="1"
                            value={changeForStr}
                            onChange={(e) => setChangeForStr(e.target.value)}
                            placeholder="Opcional"
                            className="h-8 w-28 text-right text-xs"
                          />
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>

                {error ? (
                  <div
                    role="alert"
                    className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
                  >
                    {error}
                  </div>
                ) : null}
              </div>

              {/* Totals + CTAs */}
              <div className="border-t border-black/10 bg-gray-50 p-4 space-y-3">
                <div className="space-y-1 text-xs">
                  <div className="flex justify-between text-gray-600">
                    <span>Subtotal</span>
                    <span>{formatBRL(subtotal)}</span>
                  </div>
                  {effectiveDiscount > 0 ? (
                    <div className="flex justify-between text-emerald-700">
                      <span>Desconto manual</span>
                      <span>-{formatBRL(effectiveDiscount)}</span>
                    </div>
                  ) : null}
                  {deliveryFee > 0 ? (
                    <div className="flex justify-between text-gray-600">
                      <span>Taxa de entrega</span>
                      <span>{formatBRL(deliveryFee)}</span>
                    </div>
                  ) : null}
                  <div className="flex justify-between border-t border-gray-200 pt-1.5 text-base font-bold text-gray-900">
                    <span>Total</span>
                    <span>{formatBRL(total)}</span>
                  </div>
                </div>

                {!isCashRegisterOpen ? (
                  <div
                    role="alert"
                    className="flex items-center justify-between gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
                  >
                    <span className="flex items-center gap-1.5">
                      <Lock className="h-3.5 w-3.5 shrink-0" />
                      Abra o caixa antes de lançar pedidos.
                    </span>
                    <Link
                      href="/admin/caixa"
                      onClick={() => onOpenChange(false)}
                      className="shrink-0 font-bold underline"
                    >
                      Abrir Caixa
                    </Link>
                  </div>
                ) : null}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Button
                    type="button"
                    disabled={submitting || cart.length === 0 || !isCashRegisterOpen}
                    onClick={() => submitOrder(false)}
                    className="min-h-[42px] bg-zinc-900 text-xs font-semibold text-white hover:bg-zinc-800"
                  >
                    {submitting ? "Lançando..." : "Lançar Pedido"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={submitting || cart.length === 0 || !isCashRegisterOpen}
                    onClick={() => submitOrder(true)}
                    className="min-h-[42px] border-zinc-900 text-xs font-semibold text-zinc-900 hover:bg-zinc-100"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Lançar e Imprimir 80mm
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
