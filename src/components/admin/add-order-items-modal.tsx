"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Check, Lock, Minus, Plus, Printer, Search, Trash2, X } from "lucide-react";
import type { OrderWithItems } from "@/app/api/admin/orders/route";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  calculateItemPrice,
  validateAddonSelections,
  type AddonSelectionsMap,
} from "@/lib/domain/addons";
import { buildReceiptUrl } from "@/lib/domain/receipt";
import { formatBRL, roundCurrency } from "@/lib/utils/currency";
import type {
  AddonGroup,
  AddonGroupWithItems,
  AddonItem,
  Category,
  Product,
  ProductWithAddons,
  SelectedAddon,
} from "@/types/database";

interface AddOrderItemsModalProps {
  order: OrderWithItems | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isCashRegisterOpen?: boolean;
  onItemsAdded: () => Promise<void> | void;
}

interface AppendCartLine {
  lineId: string;
  product: ProductWithAddons;
  quantity: number;
  selectedAddons: SelectedAddon[];
  unitPrice: number;
  totalPrice: number;
  notes: string;
}

export function AddOrderItemsModal({
  order,
  open,
  onOpenChange,
  isCashRegisterOpen = true,
  onItemsAdded,
}: AddOrderItemsModalProps) {
  const [loadingCatalog, setLoadingCatalog] = React.useState(false);
  const [catalogLoaded, setCatalogLoaded] = React.useState(false);
  const [categories, setCategories] = React.useState<Category[]>([]);
  const [products, setProducts] = React.useState<ProductWithAddons[]>([]);

  const [search, setSearch] = React.useState("");
  const [selectedCategoryId, setSelectedCategoryId] = React.useState("ALL");
  const [cart, setCart] = React.useState<AppendCartLine[]>([]);

  const [addonModalProduct, setAddonModalProduct] =
    React.useState<ProductWithAddons | null>(null);
  const [addonSelections, setAddonSelections] =
    React.useState<AddonSelectionsMap>({});
  const [addonQty, setAddonQty] = React.useState(1);
  const [addonNotes, setAddonNotes] = React.useState("");

  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const loadCatalog = React.useCallback(async () => {
    setLoadingCatalog(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/menu", { cache: "no-store" });
      if (!res.ok) throw new Error("Erro ao carregar cardápio.");
      const body = (await res.json()) as {
        categories?: Category[];
        products?: Product[];
        addonGroups?: AddonGroup[];
        addonItems?: AddonItem[];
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
      setCatalogLoaded(true);
    } catch {
      setError("Não foi possível carregar o cardápio.");
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  React.useEffect(() => {
    if (!open) return;
    setCart([]);
    setAddonModalProduct(null);
    setError(null);
    if (!catalogLoaded) {
      void loadCatalog();
    }
  }, [open, catalogLoaded, loadCatalog]);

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

  const toggleAddonOption = (group: AddonGroupWithItems, item: AddonItem) => {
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
        .filter((line): line is AppendCartLine => line !== null)
    );
  };

  const addedSubtotal = roundCurrency(
    cart.reduce((sum, l) => sum + l.totalPrice, 0)
  );
  const addonValidation = addonModalProduct
    ? validateAddonSelections(addonModalProduct.addon_groups, addonSelections)
    : null;

  const submitAddition = async (printAddition: boolean) => {
    if (!order) return;
    if (!isCashRegisterOpen) {
      setError("Abra o caixa antes de adicionar itens.");
      return;
    }
    if (cart.length === 0) {
      setError("Selecione ao menos 1 item para adicionar.");
      return;
    }

    const popup = printAddition
      ? window.open("", "_blank", "width=420,height=680")
      : null;

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/orders/${order.id}/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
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

      const body = (await res.json().catch(() => ({}))) as {
        addedItemIds?: string[];
        error?: string;
      };

      if (!res.ok) {
        popup?.close();
        setError(body.error ?? "Erro ao adicionar itens ao pedido.");
        return;
      }

      if (popup && body.addedItemIds && body.addedItemIds.length > 0) {
        popup.location.href = buildReceiptUrl(
          order.id,
          "kitchen",
          true,
          body.addedItemIds
        );
      } else {
        popup?.close();
      }

      await onItemsAdded();
      setCart([]);
      onOpenChange(false);
    } catch {
      popup?.close();
      setError("Erro de conexão ao enviar acréscimo.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[1px]" />
        <DialogPrimitive.Content className="fixed left-1/2 top-1/2 z-50 flex h-[90dvh] w-[96vw] max-w-5xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-black/10 bg-gray-50 shadow-2xl focus:outline-none">
          <div className="flex items-center justify-between border-b border-black/10 bg-white px-4 py-3">
            <div>
              <DialogPrimitive.Title className="text-base font-bold text-gray-900">
                Adicionar Itens — Pedido #{order?.display_number ?? ""}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="text-xs text-gray-500">
                {order?.customer_name ?? ""} • Os novos itens retornam o pedido
                para a fila Em Preparo.
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close
              aria-label="Fechar"
              className="flex h-9 w-9 items-center justify-center rounded-full text-gray-600 hover:bg-gray-100 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </DialogPrimitive.Close>
          </div>

          <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
            {/* Catalog */}
            <div className="relative flex min-h-0 flex-col border-b border-black/10 bg-gray-50 lg:col-span-7 lg:border-b-0 lg:border-r">
              <div className="space-y-2 border-b border-black/[0.06] bg-white p-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar produto..."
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
                        : "bg-gray-100 text-gray-700"
                    }`}
                  >
                    Todos
                  </button>
                  {categories.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedCategoryId(c.id)}
                      className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
                        selectedCategoryId === c.id
                          ? "bg-zinc-900 text-white"
                          : "bg-gray-100 text-gray-700"
                      }`}
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-3">
                {loadingCatalog ? (
                  <p className="py-10 text-center text-sm text-gray-500">
                    Carregando cardápio...
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {filteredProducts.map((product) => (
                      <button
                        key={product.id}
                        type="button"
                        onClick={() => handleProductClick(product)}
                        className="flex flex-col justify-between rounded-lg border border-black/10 bg-white p-3 text-left shadow-xs hover:border-zinc-900 cursor-pointer"
                      >
                        <p className="line-clamp-2 text-xs font-semibold text-gray-900">
                          {product.name}
                        </p>
                        <div className="mt-2 flex items-center justify-between">
                          <span className="text-sm font-bold text-zinc-900">
                            {formatBRL(product.base_price)}
                          </span>
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-100 text-zinc-800">
                            <Plus className="h-3.5 w-3.5" />
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {addonModalProduct ? (
                <div className="absolute inset-0 z-20 flex flex-col bg-white">
                  <div className="flex items-center justify-between border-b border-black/10 px-4 py-3">
                    <div>
                      <h4 className="text-sm font-bold text-gray-900">
                        {addonModalProduct.name}
                      </h4>
                      <p className="text-xs text-gray-500">
                        {formatBRL(addonModalProduct.base_price)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAddonModalProduct(null)}
                      className="rounded-md border border-black/12 px-2.5 py-1 text-xs font-medium cursor-pointer"
                    >
                      Voltar
                    </button>
                  </div>

                  <div className="flex-1 space-y-3 overflow-y-auto p-4">
                    {addonModalProduct.addon_groups.map((group) => {
                      const status = addonValidation?.groupStatus[group.id];
                      return (
                        <div
                          key={group.id}
                          className="rounded-lg border border-black/10 p-3"
                        >
                          <div className="mb-2 flex items-center justify-between">
                            <p className="text-xs font-bold text-gray-900">
                              {group.name}
                            </p>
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
                                      ? "border-zinc-900 bg-zinc-900/5 font-semibold"
                                      : "border-gray-200 bg-white"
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

                    <Input
                      value={addonNotes}
                      onChange={(e) => setAddonNotes(e.target.value)}
                      placeholder="Observação do item (opcional)"
                      className="h-9 text-xs"
                    />
                  </div>

                  <div className="flex items-center gap-3 border-t border-black/10 bg-gray-50 px-4 py-3">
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
                      className="flex-1 bg-zinc-900 text-white"
                    >
                      Incluir Acréscimo
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Selected additions */}
            <div className="flex min-h-0 flex-col bg-white lg:col-span-5">
              <div className="flex-1 space-y-3 overflow-y-auto p-4">
                <h3 className="text-xs font-bold uppercase tracking-wide text-gray-700">
                  Novos Itens ({cart.reduce((s, l) => s + l.quantity, 0)})
                </h3>

                {cart.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 p-4 text-center text-xs text-gray-500">
                    Selecione ao lado os novos itens para acrescentar ao pedido.
                  </div>
                ) : (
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
                                  .map((a) => `+ ${a.item_name}`)
                                  .join(", ")}
                              </p>
                            ) : null}
                            {line.notes ? (
                              <p className="italic text-[11px] text-gray-500">
                                Obs: {line.notes}
                              </p>
                            ) : null}
                          </div>
                          <span className="font-bold text-gray-900">
                            {formatBRL(line.totalPrice)}
                          </span>
                        </div>
                        <div className="mt-2 flex items-center justify-between">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => updateCartLineQty(line.lineId, -1)}
                              className="flex h-7 w-7 items-center justify-center rounded border border-gray-300 bg-white cursor-pointer"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="w-6 text-center font-semibold">
                              {line.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateCartLineQty(line.lineId, 1)}
                              className="flex h-7 w-7 items-center justify-center rounded border border-gray-300 bg-white cursor-pointer"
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

                {error ? (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                    {error}
                  </div>
                ) : null}

                {!isCashRegisterOpen ? (
                  <div className="flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                    Abra o caixa antes de adicionar itens.
                  </div>
                ) : null}
              </div>

              <div className="space-y-3 border-t border-black/10 bg-gray-50 p-4 text-xs">
                <div className="flex justify-between text-gray-600">
                  <span>Valor atual do pedido</span>
                  <span>{formatBRL(order?.total ?? 0)}</span>
                </div>
                <div className="flex justify-between font-semibold text-gray-900">
                  <span>Acréscimo</span>
                  <span>+ {formatBRL(addedSubtotal)}</span>
                </div>
                <div className="flex justify-between border-t border-gray-200 pt-1.5 text-sm font-bold text-gray-900">
                  <span>Novo Total Estimado</span>
                  <span>{formatBRL((order?.total ?? 0) + addedSubtotal)}</span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Button
                    type="button"
                    disabled={submitting || cart.length === 0 || !isCashRegisterOpen}
                    onClick={() => submitAddition(false)}
                    className="min-h-[42px] bg-zinc-900 text-xs text-white hover:bg-zinc-800"
                  >
                    {submitting ? "Enviando..." : "Enviar p/ Cozinha"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={submitting || cart.length === 0 || !isCashRegisterOpen}
                    onClick={() => submitAddition(true)}
                    className="min-h-[42px] border-zinc-900 text-xs text-zinc-900 hover:bg-zinc-100"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Enviar + Imprimir Acréscimo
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
