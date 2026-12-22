"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { AlertTriangle, Pencil, Printer, X } from "lucide-react";
import type { OrderWithItems } from "@/app/api/admin/orders/route";
import { AdminAddonGroupsPicker } from "@/components/admin/admin-addon-groups-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  calculateAddonsTotalForSelectedAddons,
  calculateItemPrice,
  expandSelectedAddonIds,
  normalizeAddonGroupPricingRule,
  selectedAddonsToSelectionsMap,
  validateAddonSelections,
  type AddonSelectionsMap,
} from "@/lib/domain/addons";
import { formatBRL, roundCurrency } from "@/lib/utils/currency";
import type {
  AddonGroup,
  AddonGroupWithItems,
  AddonItem,
  OrderItem,
  Product,
  ProductWithAddons,
  SelectedAddon,
} from "@/types/database";

export interface OrderItemEditedPayload {
  orderId: string;
  displayNumber: number;
  itemId: string;
  updatedItem?: OrderItem;
  updatedOrderNotes?: string | null;
  priceDelta: number;
  shouldPrintKitchenEdit: boolean;
  paymentDivergenceAlert: boolean;
  divergenceMessage: string | null;
  forcePrint?: boolean;
}

interface EditOrderItemModalProps {
  order: OrderWithItems | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isWaiterMode?: boolean;
  onSaved: (payload: OrderItemEditedPayload) => Promise<void> | void;
}

export function EditOrderItemModal({
  order,
  open,
  onOpenChange,
  isWaiterMode = false,
  onSaved,
}: EditOrderItemModalProps) {
  const [loadingMenu, setLoadingMenu] = React.useState(false);
  const [productsById, setProductsById] = React.useState<
    Map<string, ProductWithAddons>
  >(new Map());
  const [menuLoaded, setMenuLoaded] = React.useState(false);

  const [selectedItemId, setSelectedItemId] = React.useState<string>("");
  const [selections, setSelections] = React.useState<AddonSelectionsMap>({});
  const [itemNotes, setItemNotes] = React.useState("");
  const [orderNotes, setOrderNotes] = React.useState("");

  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const loadMenu = React.useCallback(async () => {
    setLoadingMenu(true);
    try {
      const res = await fetch("/api/admin/menu", { cache: "no-store" });
      if (!res.ok) return;
      const body = (await res.json()) as {
        products?: Product[];
        addonGroups?: AddonGroup[];
        addonItems?: AddonItem[];
      };
      const groups = body.addonGroups ?? [];
      const addonItems = body.addonItems ?? [];
      const map = new Map<string, ProductWithAddons>();
      for (const p of body.products ?? []) {
        map.set(p.id, {
          ...p,
          addon_groups: groups
            .filter((g) => g.product_id === p.id)
            .sort((a, b) => a.sort_order - b.sort_order)
            .map((g): AddonGroupWithItems => ({
              ...g,
              items: addonItems.filter((it) => it.group_id === g.id),
            })),
        });
      }
      setProductsById(map);
      setMenuLoaded(true);
    } finally {
      setLoadingMenu(false);
    }
  }, []);

  const hydrateFromItem = React.useCallback(
    (item: OrderItem, currentOrder: OrderWithItems) => {
      setSelectedItemId(item.id);
      setSelections(selectedAddonsToSelectionsMap(item.addons_json));
      setItemNotes(item.notes ?? "");
      setOrderNotes(currentOrder.payment_notes ?? "");
      setError(null);
    },
    []
  );

  React.useEffect(() => {
    if (!open || !order) return;
    if (!menuLoaded) {
      void loadMenu();
    }
    const firstItem = order.items[0];
    if (firstItem) {
      hydrateFromItem(firstItem, order);
    } else {
      setSelectedItemId("");
      setSelections({});
      setItemNotes("");
      setOrderNotes(order.payment_notes ?? "");
    }
  }, [open, order, menuLoaded, loadMenu, hydrateFromItem]);

  const selectedItem = React.useMemo(
    () => order?.items.find((it) => it.id === selectedItemId) ?? order?.items[0] ?? null,
    [order, selectedItemId]
  );

  const catalogProduct = React.useMemo(() => {
    if (!selectedItem?.product_id) return null;
    return productsById.get(selectedItem.product_id) ?? null;
  }, [productsById, selectedItem]);

  // Filter catalog groups so unavailable options only show if already selected on this item
  const editableGroups: AddonGroupWithItems[] = React.useMemo(() => {
    if (!catalogProduct || !selectedItem) return [];
    const existingIds = new Set(selectedItem.addons_json.map((a) => a.item_id));
    return catalogProduct.addon_groups
      .map((grp) => ({
        ...grp,
        items: grp.items.filter((it) => it.available || existingIds.has(it.id)),
      }))
      .filter((grp) => grp.items.length > 0);
  }, [catalogProduct, selectedItem]);

  const validation = React.useMemo(() => {
    if (editableGroups.length === 0) return null;
    return validateAddonSelections(editableGroups, selections);
  }, [editableGroups, selections]);

  const previewAddons: SelectedAddon[] = React.useMemo(() => {
    if (!selectedItem) return [];
    if (editableGroups.length === 0) return selectedItem.addons_json;

    const result: SelectedAddon[] = [];
    for (const grp of editableGroups) {
      const grpSel = selections[grp.id] ?? {};
      const grpRule = normalizeAddonGroupPricingRule(grp.pricing_rule);
      for (const opt of grp.items) {
        const qty = grpSel[opt.id] ?? 0;
        if (qty > 0) {
          result.push({
            group_id: grp.id,
            group_name: grp.name,
            item_id: opt.id,
            item_name: opt.name,
            price: Number(opt.price),
            quantity: qty,
            pricing_rule: grpRule,
          });
        }
      }
    }
    return result;
  }, [editableGroups, selections, selectedItem]);

  const previewUnitPrice = React.useMemo(() => {
    if (!selectedItem) return 0;
    if (editableGroups.length === 0) return Number(selectedItem.unit_price);
    const oldAddonsTotal = calculateAddonsTotalForSelectedAddons(
      selectedItem.addons_json,
      editableGroups
    );
    const basePreserved = Math.max(
      0,
      roundCurrency(Number(selectedItem.unit_price) - oldAddonsTotal)
    );
    return calculateItemPrice({
      basePrice: basePreserved,
      selectedAddons: previewAddons,
      quantity: selectedItem.quantity,
      addonGroups: editableGroups,
    }).unitPrice;
  }, [editableGroups, previewAddons, selectedItem]);

  const estimatedOrderDelta = React.useMemo(() => {
    if (!selectedItem) return 0;
    const oldLineTotal = Number(selectedItem.unit_price) * selectedItem.quantity;
    const newLineTotal = previewUnitPrice * selectedItem.quantity;
    return roundCurrency(newLineTotal - oldLineTotal);
  }, [previewUnitPrice, selectedItem]);

  const estimatedNewTotal = order
    ? roundCurrency(Math.max(0, Number(order.total) + estimatedOrderDelta))
    : 0;

  const isPreparing = order?.status === "PREPARING";
  const canSubmit =
    Boolean(order && selectedItem) &&
    !saving &&
    (validation === null || validation.isValid);

  const handleSave = async (forcePrint: boolean) => {
    if (!order || !selectedItem || !canSubmit) return;
    setSaving(true);
    setError(null);
    try {
      const bodyPayload: {
        notes: string | null;
        orderNotes: string | null;
        selectedAddonItemIds?: string[];
      } = {
        notes: itemNotes.trim() || null,
        orderNotes: orderNotes.trim() || null,
      };

      if (editableGroups.length > 0) {
        bodyPayload.selectedAddonItemIds = expandSelectedAddonIds(previewAddons);
      }

      const res = await fetch(
        `/api/admin/orders/${order.id}/items/${selectedItem.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(bodyPayload),
        }
      );

      const data = (await res.json().catch(() => ({}))) as {
        order?: { payment_notes?: string | null };
        item?: OrderItem;
        priceDelta?: number;
        shouldPrintKitchenEdit?: boolean;
        paymentDivergenceAlert?: boolean;
        divergenceMessage?: string | null;
        error?: string;
      };

      if (!res.ok) {
        setError(data.error ?? "Não foi possível salvar a alteração.");
        return;
      }

      await onSaved({
        orderId: order.id,
        displayNumber: order.display_number,
        itemId: selectedItem.id,
        updatedItem: data.item,
        updatedOrderNotes: data.order?.payment_notes ?? null,
        priceDelta: Number(data.priceDelta ?? 0),
        shouldPrintKitchenEdit: Boolean(data.shouldPrintKitchenEdit),
        paymentDivergenceAlert: Boolean(data.paymentDivergenceAlert),
        divergenceMessage: data.divergenceMessage ?? null,
        forcePrint,
      });

      onOpenChange(false);
    } catch {
      setError("Erro de conexão ao salvar edição.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[1px]" />
        <DialogPrimitive.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[95vw] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-black/10 bg-white shadow-2xl focus:outline-none">
          <div className="flex items-center justify-between border-b border-black/10 px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-900 text-white">
                <Pencil className="h-4 w-4" />
              </div>
              <div>
                <DialogPrimitive.Title className="text-base font-bold text-gray-900">
                  Editar Pedido #{order?.display_number ?? ""}
                </DialogPrimitive.Title>
                <DialogPrimitive.Description className="text-xs text-gray-500">
                  {order?.customer_name ?? ""} • Ajuste opcionais e observações
                  {isPreparing ? " (Em Preparo na cozinha)" : ""}
                </DialogPrimitive.Description>
              </div>
            </div>
            <DialogPrimitive.Close
              aria-label="Fechar edição"
              className="flex h-9 w-9 items-center justify-center rounded-full text-gray-600 hover:bg-gray-100 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </DialogPrimitive.Close>
          </div>

          {order && selectedItem ? (
            <>
              <div className="flex-1 space-y-4 overflow-y-auto p-5">
                {order.items.length > 1 ? (
                  <div>
                    <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-gray-700">
                      Item a editar
                    </label>
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {order.items.map((item) => {
                        const active = item.id === selectedItem.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => hydrateFromItem(item, order)}
                            className={`rounded-lg border px-3 py-2 text-left text-xs transition cursor-pointer ${
                              active
                                ? "border-zinc-900 bg-zinc-900/5 font-semibold text-gray-900"
                                : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                            }`}
                          >
                            <span className="font-bold">{item.quantity}x</span>{" "}
                            {item.product_name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg border border-black/10 bg-gray-50 px-3.5 py-2.5 text-xs">
                    <span className="font-bold text-gray-900">
                      {selectedItem.quantity}x {selectedItem.product_name}
                    </span>
                  </div>
                )}

                {loadingMenu ? (
                  <p className="py-4 text-center text-xs text-gray-500">
                    Carregando opcionais do catálogo...
                  </p>
                ) : editableGroups.length > 0 ? (
                  <div>
                    <p className="mb-2 text-xs font-bold uppercase tracking-wide text-gray-700">
                      Opcionais / Adicionais
                    </p>
                    <AdminAddonGroupsPicker
                      groups={editableGroups}
                      selections={selections}
                      validation={validation}
                      onChange={setSelections}
                      touchSize="md"
                      productBasePrice={catalogProduct ? Number(catalogProduct.base_price) : undefined}
                    />
                  </div>
                ) : (
                  <p className="rounded-lg border border-dashed border-gray-300 bg-gray-50 p-3 text-xs text-gray-500">
                    Este item não possui grupos de adicionais editáveis no
                    catálogo. Você ainda pode editar as observações abaixo.
                  </p>
                )}

                <div className="space-y-3 border-t border-gray-200 pt-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-gray-700">
                      Observação do item ({selectedItem.product_name})
                    </label>
                    <Input
                      value={itemNotes}
                      onChange={(e) => setItemNotes(e.target.value)}
                      maxLength={300}
                      placeholder="Ex: Sem cebola, ponto da carne, molho à parte..."
                      className="h-10 text-xs"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-gray-700">
                      Observação geral do pedido
                    </label>
                    <Input
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      maxLength={300}
                      placeholder="Ex: Entregar sem talheres, cliente na varanda..."
                      className="h-10 text-xs"
                    />
                  </div>
                </div>

                {order.payment_status === "PAID" && estimatedOrderDelta !== 0 ? (
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-950"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <span>
                      Este pedido já está <strong>PAGO</strong>. A alteração
                      gera diferença de{" "}
                      <strong>
                        {estimatedOrderDelta > 0
                          ? `+${formatBRL(estimatedOrderDelta)}`
                          : `-${formatBRL(Math.abs(estimatedOrderDelta))}`}
                      </strong>
                      .
                    </span>
                  </div>
                ) : null}

                {error ? (
                  <div
                    role="alert"
                    className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
                  >
                    {error}
                  </div>
                ) : null}
              </div>

              <div className="space-y-3 border-t border-black/10 bg-gray-50 px-5 py-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-gray-600">
                    Total anterior: <strong>{formatBRL(order.total)}</strong>
                  </span>
                  <span className="text-sm font-bold text-gray-900">
                    Novo total estimado: {formatBRL(estimatedNewTotal)}
                    {estimatedOrderDelta !== 0 ? (
                      <span
                        className={`ml-1.5 text-xs ${
                          estimatedOrderDelta > 0
                            ? "text-emerald-700"
                            : "text-rose-700"
                        }`}
                      >
                        ({estimatedOrderDelta > 0 ? "+" : "-"}
                        {formatBRL(Math.abs(estimatedOrderDelta))})
                      </span>
                    ) : null}
                  </span>
                </div>

                <div
                  className={
                    !isWaiterMode && isPreparing
                      ? "grid grid-cols-1 gap-2 sm:grid-cols-2"
                      : "grid grid-cols-1 gap-2"
                  }
                >
                  <Button
                    type="button"
                    disabled={!canSubmit}
                    onClick={() => handleSave(!isWaiterMode && isPreparing)}
                    className="min-h-[44px] bg-zinc-900 text-xs font-semibold text-white hover:bg-zinc-800"
                  >
                    {!isWaiterMode && isPreparing ? (
                      <Printer className="h-3.5 w-3.5" />
                    ) : null}
                    {saving
                      ? "Salvando..."
                      : !isWaiterMode && isPreparing
                      ? "Salvar + Imprimir Alteração"
                      : "Salvar Alteração"}
                  </Button>
                  {!isWaiterMode && isPreparing ? (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!canSubmit}
                      onClick={() => handleSave(false)}
                      className="min-h-[44px] border-zinc-900 text-xs font-semibold text-zinc-900 hover:bg-zinc-100"
                    >
                      Salvar sem imprimir
                    </Button>
                  ) : null}
                </div>
              </div>
            </>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
