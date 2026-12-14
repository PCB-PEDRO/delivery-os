"use client";

import * as React from "react";
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Edit2,
  History,
  Layers,
  Loader2,
  Package,
  PackageX,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BottomSheetModal } from "@/components/ui/modal-sheet";
import type { InventorySyncPlan } from "@/lib/domain/inventory-from-menu";
import {
  calculateAvailablePortions,
  formatInventoryBalance,
  getInventoryStatus,
  kgToGrams,
  type InventoryMovementInputUnit,
} from "@/lib/domain/inventory";
import { formatMaceioDateTime } from "@/lib/domain/order-status";
import type {
  AddonInventoryRecipe,
  InventoryItem,
  InventoryMovement,
  InventoryMovementType,
  InventoryUnitType,
  ProductInventoryRecipe,
} from "@/types/database";

interface InventorySummary {
  total: number;
  lowCount: number;
  outOfStockCount: number;
}

interface RecipeProduct {
  id: string;
  name: string;
  category_id: string;
  available: boolean;
}

interface RecipeAddonGroup {
  id: string;
  product_id: string;
  name: string;
}

interface RecipeAddonItem {
  id: string;
  group_id: string;
  name: string;
  available: boolean;
  linked_product_id: string | null;
}

interface RecipesPayload {
  productRecipes: ProductInventoryRecipe[];
  addonRecipes: AddonInventoryRecipe[];
  products: RecipeProduct[];
  addonGroups: RecipeAddonGroup[];
  addonItems: RecipeAddonItem[];
  inventoryItems: InventoryItem[];
}

interface RecipeRowDraft {
  inventory_item_id: string;
  quantity_consumed: string;
}

interface SyncItemDraft {
  temp_key: string;
  name: string;
  unit_type: InventoryUnitType;
  portion_weight_grams: string;
  action: "CREATE" | "REUSE";
  existing_inventory_item_id: string | null;
  source_products: string[];
  included: boolean;
}

interface SyncRecipeLineDraft {
  temp_key: string;
  inventory_name: string;
  quantity_consumed: string;
  already_linked: boolean;
  included: boolean;
}

interface SyncProductRecipeDraft {
  product_id: string;
  product_name: string;
  category_name: string | null;
  description: string;
  lines: SyncRecipeLineDraft[];
}

interface SyncAddonLinkDraft {
  addon_item_id: string;
  addon_item_name: string;
  parent_product_name: string;
  suggested_product_id: string;
  suggested_product_name: string;
  already_linked: boolean;
  included: boolean;
}

const MOVEMENT_TYPE_LABELS: Record<InventoryMovementType, string> = {
  RESTOCK: "Entrada",
  SALE: "Venda",
  CANCEL_RESTORE: "Estorno Cancelamento",
  ADJUSTMENT: "Ajuste",
  WASTE: "Perda / Quebra",
};

function getMovementBadgeVariant(
  type: InventoryMovementType
): "brand" | "secondary" | "soft" | "success" | "danger" | "neutral" {
  switch (type) {
    case "RESTOCK":
    case "CANCEL_RESTORE":
      return "success";
    case "WASTE":
      return "danger";
    case "SALE":
      return "secondary";
    case "ADJUSTMENT":
      return "neutral";
  }
}

export function InventoryManager() {
  const [activeTab, setActiveTab] = React.useState<"ITEMS" | "RECIPES">("ITEMS");
  const [items, setItems] = React.useState<InventoryItem[]>([]);
  const [summary, setSummary] = React.useState<InventorySummary>({
    total: 0,
    lowCount: 0,
    outOfStockCount: 0,
  });
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<
    "ALL" | "ALERT" | "OUT_OF_STOCK"
  >("ALL");

  // Create / Edit item modal
  const [itemModalOpen, setItemModalOpen] = React.useState(false);
  const [editingItem, setEditingItem] = React.useState<InventoryItem | null>(
    null
  );
  const [formName, setFormName] = React.useState("");
  const [formUnitType, setFormUnitType] =
    React.useState<InventoryUnitType>("UNIT");
  const [formInitialQty, setFormInitialQty] = React.useState("0");
  const [formInitialInputUnit, setFormInitialInputUnit] =
    React.useState<InventoryMovementInputUnit>("KG");
  const [formPortionGrams, setFormPortionGrams] = React.useState("150");
  const [formMinQty, setFormMinQty] = React.useState("0");
  const [formActive, setFormActive] = React.useState(true);
  const [savingItem, setSavingItem] = React.useState(false);

  // Movement modal
  const [movementItem, setMovementItem] = React.useState<InventoryItem | null>(
    null
  );
  const [movementType, setMovementType] = React.useState<
    "RESTOCK" | "ADJUSTMENT" | "WASTE"
  >("RESTOCK");
  const [movementInputUnit, setMovementInputUnit] =
    React.useState<InventoryMovementInputUnit>("UNIT");
  const [movementQty, setMovementQty] = React.useState("");
  const [movementReason, setMovementReason] = React.useState("");
  const [savingMovement, setSavingMovement] = React.useState(false);

  // History modal
  const [historyItem, setHistoryItem] = React.useState<InventoryItem | null>(
    null
  );
  const [historyMovements, setHistoryMovements] = React.useState<
    InventoryMovement[]
  >([]);
  const [loadingHistory, setLoadingHistory] = React.useState(false);

  // Sync from menu modal
  const [syncModalOpen, setSyncModalOpen] = React.useState(false);
  const [syncTab, setSyncTab] = React.useState<"ITEMS" | "RECIPES" | "COMBOS">(
    "ITEMS"
  );
  const [loadingSyncPreview, setLoadingSyncPreview] = React.useState(false);
  const [applyingSync, setApplyingSync] = React.useState(false);
  const [syncError, setSyncError] = React.useState<string | null>(null);
  const [syncItemsDraft, setSyncItemsDraft] = React.useState<SyncItemDraft[]>(
    []
  );
  const [syncRecipesDraft, setSyncRecipesDraft] = React.useState<
    SyncProductRecipeDraft[]
  >([]);
  const [syncAddonLinksDraft, setSyncAddonLinksDraft] = React.useState<
    SyncAddonLinkDraft[]
  >([]);

  // Recipes tab
  const [recipesData, setRecipesData] = React.useState<RecipesPayload | null>(
    null
  );
  const [loadingRecipes, setLoadingRecipes] = React.useState(false);
  const [recipeTargetType, setRecipeTargetType] = React.useState<
    "PRODUCT" | "ADDON_ITEM"
  >("PRODUCT");
  const [recipeSearch, setRecipeSearch] = React.useState("");
  const [selectedTargetId, setSelectedTargetId] = React.useState<string>("");
  const [recipeRows, setRecipeRows] = React.useState<RecipeRowDraft[]>([]);
  const [savingRecipe, setSavingRecipe] = React.useState(false);

  const loadInventory = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/inventory", { cache: "no-store" });
      const data = (await res.json()) as {
        items?: InventoryItem[];
        summary?: InventorySummary;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Erro ao carregar estoque.");
        return;
      }
      setItems(data.items ?? []);
      setSummary(
        data.summary ?? {
          total: (data.items ?? []).length,
          lowCount: 0,
          outOfStockCount: 0,
        }
      );
    } catch {
      setError("Falha de conexão ao carregar estoque.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadRecipes = React.useCallback(async () => {
    setLoadingRecipes(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/inventory/recipes", {
        cache: "no-store",
      });
      const data = (await res.json()) as RecipesPayload & { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Erro ao carregar fichas técnicas.");
        return;
      }
      setRecipesData(data);
    } catch {
      setError("Falha de conexão ao carregar fichas técnicas.");
    } finally {
      setLoadingRecipes(false);
    }
  }, []);

  React.useEffect(() => {
    void loadInventory();
  }, [loadInventory]);

  React.useEffect(() => {
    if (activeTab === "RECIPES" && !recipesData) {
      void loadRecipes();
    }
  }, [activeTab, recipesData, loadRecipes]);

  React.useEffect(() => {
    if (!recipesData || !selectedTargetId) {
      setRecipeRows([]);
      return;
    }
    if (recipeTargetType === "PRODUCT") {
      const rows = recipesData.productRecipes
        .filter((r) => r.product_id === selectedTargetId)
        .map((r) => ({
          inventory_item_id: r.inventory_item_id,
          quantity_consumed: String(r.quantity_consumed),
        }));
      setRecipeRows(rows);
    } else {
      const rows = recipesData.addonRecipes
        .filter((r) => r.addon_item_id === selectedTargetId)
        .map((r) => ({
          inventory_item_id: r.inventory_item_id,
          quantity_consumed: String(r.quantity_consumed),
        }));
      setRecipeRows(rows);
    }
  }, [recipesData, recipeTargetType, selectedTargetId]);

  const openSyncFromMenuModal = async () => {
    setSyncModalOpen(true);
    setSyncTab("ITEMS");
    setLoadingSyncPreview(true);
    setSyncError(null);
    try {
      const res = await fetch("/api/admin/inventory/sync-from-menu", {
        cache: "no-store",
      });
      const data = (await res.json()) as InventorySyncPlan & { error?: string };
      if (!res.ok) {
        setSyncError(data.error ?? "Erro ao analisar cardápio.");
        return;
      }

      setSyncItemsDraft(
        (data.inventoryItems ?? []).map((item) => ({
          temp_key: item.temp_key,
          name: item.name,
          unit_type: item.unit_type,
          portion_weight_grams: item.portion_weight_grams
            ? String(item.portion_weight_grams)
            : "150",
          action: item.action,
          existing_inventory_item_id: item.existing_inventory_item_id,
          source_products: item.source_products,
          included: true,
        }))
      );

      setSyncRecipesDraft(
        (data.productRecipes ?? []).map((pr) => ({
          product_id: pr.product_id,
          product_name: pr.product_name,
          category_name: pr.category_name,
          description: pr.description,
          lines: pr.lines.map((line) => ({
            temp_key: line.temp_key,
            inventory_name: line.inventory_name,
            quantity_consumed: String(line.quantity_consumed),
            already_linked: line.already_linked,
            included: true,
          })),
        }))
      );

      setSyncAddonLinksDraft(
        (data.addonLinks ?? []).map((link) => ({
          addon_item_id: link.addon_item_id,
          addon_item_name: link.addon_item_name,
          parent_product_name: link.parent_product_name,
          suggested_product_id: link.suggested_product_id,
          suggested_product_name: link.suggested_product_name,
          already_linked: link.already_linked,
          included: !link.already_linked,
        }))
      );
    } catch {
      setSyncError("Falha de conexão ao analisar cardápio.");
    } finally {
      setLoadingSyncPreview(false);
    }
  };

  const handleConfirmSyncFromMenu = async () => {
    setApplyingSync(true);
    setSyncError(null);
    setSuccessMsg(null);
    try {
      const payload = {
        inventoryItems: syncItemsDraft.map((item) => ({
          temp_key: item.temp_key,
          name: item.name.trim(),
          unit_type: item.unit_type,
          portion_weight_grams:
            item.unit_type === "WEIGHT_PORTION"
              ? Math.max(
                  1,
                  Number(item.portion_weight_grams.replace(",", ".")) || 100
                )
              : null,
          existing_inventory_item_id: item.existing_inventory_item_id,
          included: item.included,
        })),
        productRecipes: syncRecipesDraft.map((pr) => ({
          product_id: pr.product_id,
          lines: pr.lines
            .map((line) => ({
              temp_key: line.temp_key,
              quantity_consumed:
                Number(line.quantity_consumed.replace(",", ".")) || 1,
              included: line.included,
            }))
            .filter((line) => line.quantity_consumed > 0),
        })),
        addonLinks: syncAddonLinksDraft
          .filter((link) => !link.already_linked)
          .map((link) => ({
            addon_item_id: link.addon_item_id,
            suggested_product_id: link.suggested_product_id,
            included: link.included,
          })),
      };

      const res = await fetch("/api/admin/inventory/sync-from-menu", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = (await res.json()) as {
        createdItemsCount?: number;
        reusedItemsCount?: number;
        linkedRecipesCount?: number;
        linkedAddonsCount?: number;
        error?: string;
      };
      if (!res.ok) {
        setSyncError(result.error ?? "Erro ao confirmar sincronização.");
        return;
      }

      setSyncModalOpen(false);
      setSuccessMsg(
        `Sincronização concluída: ${result.createdItemsCount ?? 0} insumo(s) criado(s), ${result.reusedItemsCount ?? 0} reaproveitado(s), ${result.linkedRecipesCount ?? 0} vínculo(s) de receita e ${result.linkedAddonsCount ?? 0} vínculo(s) de combo.`
      );
      await loadInventory();
      await loadRecipes();
    } catch {
      setSyncError("Falha de conexão ao salvar insumos do cardápio.");
    } finally {
      setApplyingSync(false);
    }
  };

  const openCreateModal = () => {
    setEditingItem(null);
    setFormName("");
    setFormUnitType("UNIT");
    setFormInitialQty("0");
    setFormInitialInputUnit("KG");
    setFormPortionGrams("150");
    setFormMinQty("0");
    setFormActive(true);
    setError(null);
    setItemModalOpen(true);
  };

  const openEditModal = (item: InventoryItem) => {
    setEditingItem(item);
    setFormName(item.name);
    setFormUnitType(item.unit_type);
    setFormPortionGrams(
      item.portion_weight_grams ? String(item.portion_weight_grams) : "150"
    );
    setFormMinQty(String(item.min_quantity));
    setFormActive(item.active);
    setError(null);
    setItemModalOpen(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingItem(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const parsedPortion =
        formUnitType === "WEIGHT_PORTION"
          ? Number(formPortionGrams.replace(",", "."))
          : null;
      const parsedMin = Number(formMinQty.replace(",", ".")) || 0;

      if (editingItem) {
        const res = await fetch(`/api/admin/inventory/${editingItem.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: formName.trim(),
            unit_type: formUnitType,
            portion_weight_grams: parsedPortion,
            min_quantity: parsedMin,
            active: formActive,
          }),
        });
        const data = (await res.json()) as { error?: string };
        if (!res.ok) {
          setError(data.error ?? "Erro ao atualizar insumo.");
          return;
        }
        setSuccessMsg("Insumo atualizado com sucesso.");
      } else {
        const rawInitial = Number(formInitialQty.replace(",", ".")) || 0;
        let currentQuantityBase = rawInitial;
        if (formUnitType === "WEIGHT_PORTION") {
          if (formInitialInputUnit === "KG") {
            currentQuantityBase = kgToGrams(rawInitial);
          } else if (formInitialInputUnit === "PORTION") {
            currentQuantityBase = rawInitial * (parsedPortion ?? 0);
          }
        }

        const res = await fetch("/api/admin/inventory", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: formName.trim(),
            unit_type: formUnitType,
            current_quantity: currentQuantityBase,
            portion_weight_grams: parsedPortion,
            min_quantity: parsedMin,
            active: formActive,
          }),
        });
        const data = (await res.json()) as { error?: string };
        if (!res.ok) {
          setError(data.error ?? "Erro ao criar insumo.");
          return;
        }
        setSuccessMsg("Insumo criado com sucesso.");
      }

      setItemModalOpen(false);
      await loadInventory();
      if (recipesData) await loadRecipes();
    } finally {
      setSavingItem(false);
    }
  };

  const handleDeleteItem = async (item: InventoryItem) => {
    if (
      !window.confirm(
        `Deseja excluir o insumo "${item.name}"? Esta ação também remove seu histórico e vínculos de ficha técnica.`
      )
    ) {
      return;
    }
    setError(null);
    const res = await fetch(`/api/admin/inventory/${item.id}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setError(body.error ?? "Erro ao excluir insumo.");
      return;
    }
    setSuccessMsg(`Insumo "${item.name}" excluído.`);
    await loadInventory();
    if (recipesData) await loadRecipes();
  };

  const openMovementModal = (
    item: InventoryItem,
    type: "RESTOCK" | "ADJUSTMENT" | "WASTE"
  ) => {
    setMovementItem(item);
    setMovementType(type);
    setMovementInputUnit(item.unit_type === "UNIT" ? "UNIT" : "KG");
    setMovementQty("");
    setMovementReason("");
    setError(null);
  };

  const handleSaveMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!movementItem) return;
    setSavingMovement(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const parsedQty = Number(movementQty.replace(",", "."));
      if (!Number.isFinite(parsedQty) || parsedQty === 0) {
        setError("Informe uma quantidade válida diferente de zero.");
        return;
      }

      const res = await fetch(
        `/api/admin/inventory/${movementItem.id}/movements`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: movementType,
            inputUnit: movementInputUnit,
            quantity: parsedQty,
            reason: movementReason.trim() || undefined,
          }),
        }
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Erro ao registrar movimentação.");
        return;
      }

      setMovementItem(null);
      setSuccessMsg("Movimentação de estoque registrada.");
      await loadInventory();
    } finally {
      setSavingMovement(false);
    }
  };

  const openHistoryModal = async (item: InventoryItem) => {
    setHistoryItem(item);
    setHistoryMovements([]);
    setLoadingHistory(true);
    try {
      const res = await fetch(`/api/admin/inventory/${item.id}`, {
        cache: "no-store",
      });
      const data = (await res.json()) as {
        movements?: InventoryMovement[];
      };
      if (res.ok) {
        setHistoryMovements(data.movements ?? []);
      }
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleSaveRecipe = async () => {
    if (!selectedTargetId) return;
    setSavingRecipe(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const validRows = recipeRows
        .map((r) => ({
          inventory_item_id: r.inventory_item_id,
          quantity_consumed: Number(r.quantity_consumed.replace(",", ".")),
        }))
        .filter(
          (r) =>
            Boolean(r.inventory_item_id) &&
            Number.isFinite(r.quantity_consumed) &&
            r.quantity_consumed > 0
        );

      const res = await fetch("/api/admin/inventory/recipes", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetType: recipeTargetType,
          targetId: selectedTargetId,
          items: validRows,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Erro ao salvar ficha técnica.");
        return;
      }
      setSuccessMsg("Ficha técnica atualizada com sucesso.");
      await loadRecipes();
    } finally {
      setSavingRecipe(false);
    }
  };

  const filteredItems = items.filter((item) => {
    const matchesSearch = item.name
      .toLowerCase()
      .includes(search.trim().toLowerCase());
    if (!matchesSearch) return false;
    if (statusFilter === "ALL") return true;
    const status = getInventoryStatus(item.current_quantity, item.min_quantity);
    if (statusFilter === "OUT_OF_STOCK") return status === "OUT_OF_STOCK";
    return status === "LOW" || status === "OUT_OF_STOCK";
  });

  const selectedAddonItem =
    recipesData && recipeTargetType === "ADDON_ITEM"
      ? recipesData.addonItems.find((a) => a.id === selectedTargetId) ?? null
      : null;

  const inheritedLinkedProduct =
    selectedAddonItem?.linked_product_id && recipesData
      ? recipesData.products.find(
          (p) => p.id === selectedAddonItem.linked_product_id
        ) ?? null
      : null;

  const movementPreviewText = React.useMemo(() => {
    if (!movementItem) return null;
    const raw = Number(movementQty.replace(",", "."));
    if (!Number.isFinite(raw) || raw === 0) return null;
    if (movementItem.unit_type === "UNIT") {
      const delta =
        movementType === "WASTE"
          ? -Math.abs(raw)
          : movementType === "RESTOCK"
            ? Math.abs(raw)
            : raw;
      return `Alteração: ${delta > 0 ? `+${delta}` : delta} un`;
    }
    const portionGrams = Number(movementItem.portion_weight_grams ?? 0);
    let grams = raw;
    if (movementInputUnit === "KG") grams = kgToGrams(raw);
    else if (movementInputUnit === "PORTION") grams = raw * portionGrams;
    const signedGrams =
      movementType === "WASTE"
        ? -Math.abs(grams)
        : movementType === "RESTOCK"
          ? Math.abs(grams)
          : grams;
    const { portions } = calculateAvailablePortions(
      Math.abs(signedGrams),
      portionGrams
    );
    return `Alteração: ${signedGrams > 0 ? `+${signedGrams}` : signedGrams}g (${portions} porções de ${portionGrams}g)`;
  }, [movementItem, movementQty, movementType, movementInputUnit]);

  const syncSummaryCounts = React.useMemo(() => {
    const createCount = syncItemsDraft.filter(
      (i) => i.included && i.action === "CREATE"
    ).length;
    const reuseCount = syncItemsDraft.filter(
      (i) => i.included && i.action === "REUSE"
    ).length;
    const recipeCount = syncRecipesDraft.reduce(
      (acc, pr) => acc + pr.lines.filter((l) => l.included).length,
      0
    );
    const comboCount = syncAddonLinksDraft.filter(
      (c) => !c.already_linked && c.included
    ).length;
    return { createCount, reuseCount, recipeCount, comboCount };
  }, [syncItemsDraft, syncRecipesDraft, syncAddonLinksDraft]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">
            Controle de Estoque
          </h1>
          <p className="text-xs text-gray-500">
            Gerencie insumos por unidade ou peso/porção e vincule às fichas
            técnicas.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void loadInventory();
              if (activeTab === "RECIPES") void loadRecipes();
            }}
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Atualizar
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={openSyncFromMenuModal}
            className="border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
          >
            <Sparkles className="mr-1.5 h-4 w-4 text-amber-600" />
            Gerar Insumos do Cardápio
          </Button>
          <Button type="button" size="sm" onClick={openCreateModal}>
            <Plus className="mr-1.5 h-4 w-4" />
            Novo Insumo
          </Button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-black/10 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-gray-500">
            <span>Total de Insumos</span>
            <Package className="h-4 w-4 text-gray-400" />
          </div>
          <p className="mt-1 text-2xl font-bold text-gray-900">
            {summary.total}
          </p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-amber-800">
            <span>Estoque Baixo</span>
            <AlertTriangle className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-1 text-2xl font-bold text-amber-900">
            {summary.lowCount}
          </p>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-rose-800">
            <span>Esgotados</span>
            <PackageX className="h-4 w-4 text-rose-600" />
          </div>
          <p className="mt-1 text-2xl font-bold text-rose-900">
            {summary.outOfStockCount}
          </p>
        </div>
      </div>

      {error ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {error}
        </div>
      ) : null}

      {successMsg ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
          {successMsg}
        </div>
      ) : null}

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-black/10 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab("ITEMS")}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
            activeTab === "ITEMS"
              ? "bg-zinc-900 text-white"
              : "bg-white text-gray-600 hover:bg-gray-100 border border-black/10"
          }`}
        >
          <Package className="h-3.5 w-3.5" />
          Insumos ({items.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("RECIPES")}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
            activeTab === "RECIPES"
              ? "bg-zinc-900 text-white"
              : "bg-white text-gray-600 hover:bg-gray-100 border border-black/10"
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          Ficha Técnica
        </button>
      </div>

      {activeTab === "ITEMS" ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              placeholder="Buscar insumo por nome..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="max-w-xs bg-white text-sm"
            />
            <div className="flex gap-1.5">
              {(
                [
                  { id: "ALL", label: "Todos" },
                  { id: "ALERT", label: "Baixo / Esgotado" },
                  { id: "OUT_OF_STOCK", label: "Somente Esgotados" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                    statusFilter === opt.id
                      ? "border-zinc-900 bg-zinc-900 text-white"
                      : "border-black/10 bg-white text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="flex items-center justify-center rounded-xl border border-black/10 bg-white py-12 text-sm text-gray-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Carregando insumos...
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="rounded-xl border border-dashed border-black/15 bg-white py-12 text-center text-sm text-gray-500 space-y-3 px-4">
              <p>
                Nenhum insumo encontrado. Clique em{" "}
                <strong>+ Novo Insumo</strong> ou use{" "}
                <strong>Gerar Insumos do Cardápio</strong> para preencher
                automaticamente a partir das descrições.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-black/10 bg-white shadow-sm">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="border-b border-black/10 bg-gray-50 text-[11px] uppercase text-gray-500">
                  <tr>
                    <th className="px-4 py-3">Insumo</th>
                    <th className="px-4 py-3">Tipo</th>
                    <th className="px-4 py-3">Saldo Atual</th>
                    <th className="px-4 py-3">Mínimo</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredItems.map((item) => {
                    const status = getInventoryStatus(
                      item.current_quantity,
                      item.min_quantity
                    );
                    const minLabel =
                      item.unit_type === "UNIT"
                        ? `${item.min_quantity} un`
                        : `${item.min_quantity}g`;

                    return (
                      <tr key={item.id} className="hover:bg-gray-50/70">
                        <td className="px-4 py-3 font-medium text-gray-900">
                          <div className="flex items-center gap-2">
                            <span>{item.name}</span>
                            {!item.active ? (
                              <Badge variant="neutral">Inativo</Badge>
                            ) : null}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-gray-600">
                          {item.unit_type === "UNIT"
                            ? "Unidade"
                            : `Peso / Porção (${item.portion_weight_grams ?? 0}g)`}
                        </td>
                        <td className="px-4 py-3 font-semibold text-gray-900">
                          {formatInventoryBalance(item)}
                        </td>
                        <td className="px-4 py-3 text-gray-600">{minLabel}</td>
                        <td className="px-4 py-3">
                          {status === "OUT_OF_STOCK" ? (
                            <Badge variant="danger">Esgotado</Badge>
                          ) : status === "LOW" ? (
                            <Badge className="bg-amber-100 text-amber-900 hover:bg-amber-100">
                              Baixo
                            </Badge>
                          ) : (
                            <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">
                              OK
                            </Badge>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => openMovementModal(item, "RESTOCK")}
                              className="h-7 px-2 text-[11px] text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                            >
                              <ArrowUpCircle className="mr-1 h-3.5 w-3.5" />
                              Entrada
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                openMovementModal(item, "ADJUSTMENT")
                              }
                              className="h-7 px-2 text-[11px]"
                            >
                              <SlidersHorizontal className="mr-1 h-3.5 w-3.5" />
                              Ajuste / Perda
                            </Button>
                            <button
                              type="button"
                              title="Histórico"
                              onClick={() => openHistoryModal(item)}
                              className="rounded p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-800 cursor-pointer"
                            >
                              <History className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              title="Editar"
                              onClick={() => openEditModal(item)}
                              className="rounded p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-800 cursor-pointer"
                            >
                              <Edit2 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              title="Excluir"
                              onClick={() => handleDeleteItem(item)}
                              className="rounded p-1.5 text-rose-500 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* FICHA TÉCNICA TAB */
        <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
          <div className="rounded-xl border border-black/10 bg-white p-3 space-y-3 shadow-sm">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setRecipeTargetType("PRODUCT");
                  setSelectedTargetId("");
                }}
                className={`rounded-lg py-1.5 text-xs font-semibold cursor-pointer ${
                  recipeTargetType === "PRODUCT"
                    ? "bg-zinc-900 text-white"
                    : "bg-gray-100 text-gray-600"
                }`}
              >
                Produtos
              </button>
              <button
                type="button"
                onClick={() => {
                  setRecipeTargetType("ADDON_ITEM");
                  setSelectedTargetId("");
                }}
                className={`rounded-lg py-1.5 text-xs font-semibold cursor-pointer ${
                  recipeTargetType === "ADDON_ITEM"
                    ? "bg-zinc-900 text-white"
                    : "bg-gray-100 text-gray-600"
                }`}
              >
                Adicionais / Combos
              </button>
            </div>

            <Input
              placeholder="Filtrar item..."
              value={recipeSearch}
              onChange={(e) => setRecipeSearch(e.target.value)}
              className="text-xs"
            />

            {loadingRecipes ? (
              <div className="py-8 text-center text-xs text-gray-500">
                Carregando itens...
              </div>
            ) : !recipesData ? null : recipeTargetType === "PRODUCT" ? (
              <div className="max-h-[420px] space-y-1 overflow-y-auto pr-1">
                {recipesData.products
                  .filter((p) =>
                    p.name
                      .toLowerCase()
                      .includes(recipeSearch.trim().toLowerCase())
                  )
                  .map((p) => {
                    const count = recipesData.productRecipes.filter(
                      (r) => r.product_id === p.id
                    ).length;
                    const isSelected = selectedTargetId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedTargetId(p.id)}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition cursor-pointer ${
                          isSelected
                            ? "bg-zinc-900 text-white"
                            : "hover:bg-gray-100 text-gray-800"
                        }`}
                      >
                        <span className="truncate font-medium">{p.name}</span>
                        {count > 0 ? (
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              isSelected
                                ? "bg-emerald-500/25 text-emerald-200"
                                : "bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            {count} {count === 1 ? "insumo" : "insumos"}
                          </span>
                        ) : (
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              isSelected
                                ? "bg-amber-500/25 text-amber-200"
                                : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            Sem insumos
                          </span>
                        )}
                      </button>
                    );
                  })}
              </div>
            ) : (
              <div className="max-h-[420px] space-y-1 overflow-y-auto pr-1">
                {recipesData.addonItems
                  .filter((a) =>
                    a.name
                      .toLowerCase()
                      .includes(recipeSearch.trim().toLowerCase())
                  )
                  .map((a) => {
                    const grp = recipesData.addonGroups.find(
                      (g) => g.id === a.group_id
                    );
                    const prod = grp
                      ? recipesData.products.find(
                          (p) => p.id === grp.product_id
                        )
                      : null;
                    const count = recipesData.addonRecipes.filter(
                      (r) => r.addon_item_id === a.id
                    ).length;
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => setSelectedTargetId(a.id)}
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition cursor-pointer ${
                          selectedTargetId === a.id
                            ? "bg-zinc-900 text-white"
                            : "hover:bg-gray-100 text-gray-800"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium">{a.name}</p>
                          <p
                            className={`truncate text-[10px] ${
                              selectedTargetId === a.id
                                ? "text-zinc-300"
                                : "text-gray-400"
                            }`}
                          >
                            {prod?.name ?? ""} {grp ? `• ${grp.name}` : ""}
                          </p>
                        </div>
                        {count > 0 ? (
                          <span className="ml-2 shrink-0 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] text-emerald-800">
                            {count}
                          </span>
                        ) : a.linked_product_id ? (
                          <span className="ml-2 shrink-0 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] text-blue-800">
                            Vínculo
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-black/10 bg-white p-4 shadow-sm">
            {!selectedTargetId || !recipesData ? (
              <div className="py-16 text-center text-xs text-gray-500">
                Selecione um{" "}
                {recipeTargetType === "PRODUCT" ? "produto" : "adicional"} à
                esquerda para configurar os insumos consumidos por unidade
                vendida.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/10 pb-3">
                  <div>
                    <h2 className="text-sm font-bold text-gray-900">
                      {recipeTargetType === "PRODUCT"
                        ? recipesData.products.find(
                            (p) => p.id === selectedTargetId
                          )?.name
                        : selectedAddonItem?.name}
                    </h2>
                    <p className="text-[11px] text-gray-500">
                      Defina quantas unidades ou porções de cada insumo são
                      descontadas a cada venda deste item.
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setRecipeRows((prev) => [
                        ...prev,
                        {
                          inventory_item_id:
                            recipesData.inventoryItems[0]?.id ?? "",
                          quantity_consumed: "1",
                        },
                      ])
                    }
                    disabled={recipesData.inventoryItems.length === 0}
                  >
                    <Plus className="mr-1 h-3.5 w-3.5" />
                    Adicionar Insumo
                  </Button>
                </div>

                {inheritedLinkedProduct && recipeRows.length === 0 ? (
                  <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">
                    Este adicional está vinculado ao produto{" "}
                    <strong>{inheritedLinkedProduct.name}</strong> e herda
                    automaticamente a ficha técnica dele. Só adicione insumos
                    aqui se quiser substituir essa regra.
                  </div>
                ) : null}

                {recipeRows.length === 0 ? (
                  <p className="py-6 text-center text-xs text-gray-400">
                    Nenhum insumo próprio configurado neste item.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {recipeRows.map((row, idx) => {
                      const invItem = recipesData.inventoryItems.find(
                        (i) => i.id === row.inventory_item_id
                      );
                      const unitHint =
                        invItem?.unit_type === "WEIGHT_PORTION"
                          ? `porções (${invItem.portion_weight_grams ?? 0}g cada)`
                          : "unidades";
                      return (
                        <div
                          key={`${idx}-${row.inventory_item_id}`}
                          className="flex flex-wrap items-center gap-2 rounded-lg border border-black/10 bg-gray-50 p-2.5"
                        >
                          <select
                            value={row.inventory_item_id}
                            onChange={(e) =>
                              setRecipeRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx
                                    ? {
                                        ...r,
                                        inventory_item_id: e.target.value,
                                      }
                                    : r
                                )
                              )
                            }
                            className="h-9 flex-1 min-w-[180px] rounded-md border border-black/15 bg-white px-2.5 text-xs"
                          >
                            {recipesData.inventoryItems.map((inv) => (
                              <option key={inv.id} value={inv.id}>
                                {inv.name} (
                                {inv.unit_type === "UNIT"
                                  ? "un"
                                  : `porção ${inv.portion_weight_grams ?? 0}g`}
                                )
                              </option>
                            ))}
                          </select>
                          <div className="flex items-center gap-1.5">
                            <Input
                              type="number"
                              step="0.01"
                              min="0.01"
                              value={row.quantity_consumed}
                              onChange={(e) =>
                                setRecipeRows((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? {
                                          ...r,
                                          quantity_consumed: e.target.value,
                                        }
                                      : r
                                  )
                                )
                              }
                              className="w-24 bg-white text-xs"
                            />
                            <span className="text-[11px] text-gray-500 whitespace-nowrap">
                              {unitHint}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setRecipeRows((prev) =>
                                prev.filter((_, i) => i !== idx)
                              )
                            }
                            className="rounded p-1.5 text-rose-500 hover:bg-rose-50 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="flex justify-end pt-2">
                  <Button
                    type="button"
                    onClick={handleSaveRecipe}
                    disabled={savingRecipe}
                  >
                    {savingRecipe ? "Salvando..." : "Salvar Ficha Técnica"}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Criar / Editar Insumo */}
      <BottomSheetModal
        open={itemModalOpen}
        onOpenChange={setItemModalOpen}
        title={editingItem ? "Editar Insumo" : "Novo Insumo"}
        hideDefaultClose={true}
        className="max-w-lg w-full max-h-[90vh]"
      >
        <form onSubmit={handleSaveItem} className="flex max-h-[90vh] flex-col">
          <div className="flex shrink-0 items-center justify-between border-b border-black/10 px-6 py-4">
            <h2 className="text-base font-semibold text-gray-900">
              {editingItem ? "Editar Insumo" : "Novo Insumo"}
            </h2>
            <button
              type="button"
              aria-label="Fechar"
              onClick={() => setItemModalOpen(false)}
              className="flex h-8 w-8 items-center justify-center rounded-full text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-6">
            <div>
              <Label htmlFor="inv-item-name" className="mb-1.5 block">
                Nome do Insumo
              </Label>
              <Input
                id="inv-item-name"
                required
                placeholder="Ex: Carne Bovina, Coca-Cola Lata 350ml"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
              />
            </div>

            <div>
              <Label htmlFor="inv-item-type" className="mb-1.5 block">
                Tipo de Controle
              </Label>
              <select
                id="inv-item-type"
                value={formUnitType}
                onChange={(e) =>
                  setFormUnitType(e.target.value as InventoryUnitType)
                }
                className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900"
              >
                <option value="UNIT">
                  Unidade (ex: latas, pães, embalagens)
                </option>
                <option value="WEIGHT_PORTION">
                  Peso / Porção (ex: carnes, queijos em kg/g por porção)
                </option>
              </select>
            </div>

            {formUnitType === "WEIGHT_PORTION" ? (
              <div>
                <Label htmlFor="inv-portion-grams" className="mb-1.5 block">
                  Peso por Porção (em gramas)
                </Label>
                <Input
                  id="inv-portion-grams"
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  placeholder="Ex: 150"
                  value={formPortionGrams}
                  onChange={(e) => setFormPortionGrams(e.target.value)}
                />
                <p className="mt-1 text-[11px] text-gray-500">
                  Cada porção consumida na ficha técnica descontará este peso.
                </p>
              </div>
            ) : null}

            {!editingItem ? (
              <div>
                <Label htmlFor="inv-initial-qty" className="mb-1.5 block">
                  Saldo Inicial
                </Label>
                <div className="grid grid-cols-[1fr_auto] items-center gap-2">
                  <Input
                    id="inv-initial-qty"
                    type="number"
                    step="0.001"
                    min="0"
                    value={formInitialQty}
                    onChange={(e) => setFormInitialQty(e.target.value)}
                  />
                  {formUnitType === "WEIGHT_PORTION" ? (
                    <select
                      aria-label="Unidade do saldo inicial"
                      value={formInitialInputUnit}
                      onChange={(e) =>
                        setFormInitialInputUnit(
                          e.target.value as InventoryMovementInputUnit
                        )
                      }
                      className="h-11 min-w-[120px] rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900"
                    >
                      <option value="KG">kg</option>
                      <option value="G">gramas (g)</option>
                      <option value="PORTION">porções</option>
                    </select>
                  ) : (
                    <div className="flex h-11 min-w-[110px] items-center justify-center rounded-xl border border-zinc-200 bg-gray-50 px-3 text-xs font-medium text-gray-600">
                      unidades
                    </div>
                  )}
                </div>
              </div>
            ) : null}

            <div>
              <Label htmlFor="inv-min-qty" className="mb-1.5 block">
                Estoque Mínimo para Alerta (
                {formUnitType === "UNIT" ? "unidades" : "gramas"})
              </Label>
              <Input
                id="inv-min-qty"
                type="number"
                step="0.01"
                min="0"
                value={formMinQty}
                onChange={(e) => setFormMinQty(e.target.value)}
              />
            </div>

            <label className="flex items-center gap-2.5 rounded-lg border border-black/5 bg-gray-50 px-3 py-2.5 text-xs font-medium text-gray-700 cursor-pointer">
              <input
                type="checkbox"
                checked={formActive}
                onChange={(e) => setFormActive(e.target.checked)}
                className="h-4 w-4 rounded"
              />
              Insumo ativo para deduções e alertas
            </label>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-3 border-t border-black/10 bg-gray-50/70 px-6 py-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => setItemModalOpen(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={savingItem}>
              {savingItem ? "Salvando..." : "Salvar Insumo"}
            </Button>
          </div>
        </form>
      </BottomSheetModal>

      {/* Modal Movimentação */}
      <BottomSheetModal
        open={Boolean(movementItem)}
        onOpenChange={(open) => {
          if (!open) setMovementItem(null);
        }}
        title={
          movementItem ? `Movimentar: ${movementItem.name}` : "Movimentação"
        }
        hideDefaultClose={true}
        className="max-w-lg w-full max-h-[90vh]"
      >
        {movementItem ? (
          <form
            onSubmit={handleSaveMovement}
            className="flex max-h-[90vh] flex-col"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-black/10 px-6 py-4">
              <h2 className="truncate pr-3 text-base font-semibold text-gray-900">
                Movimentar: {movementItem.name}
              </h2>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setMovementItem(null)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-6">
              <div className="rounded-lg border border-black/5 bg-gray-50 px-3 py-2.5 text-xs text-gray-700">
                Saldo atual:{" "}
                <strong>{formatInventoryBalance(movementItem)}</strong>
              </div>

              <div>
                <Label className="mb-1.5 block">Tipo de Movimentação</Label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setMovementType("RESTOCK")}
                    className={`flex h-10 items-center justify-center gap-1 rounded-xl border text-xs font-semibold cursor-pointer ${
                      movementType === "RESTOCK"
                        ? "border-emerald-600 bg-emerald-600 text-white"
                        : "border-black/10 bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                  >
                    <ArrowUpCircle className="h-3.5 w-3.5" />
                    Entrada
                  </button>
                  <button
                    type="button"
                    onClick={() => setMovementType("ADJUSTMENT")}
                    className={`flex h-10 items-center justify-center gap-1 rounded-xl border text-xs font-semibold cursor-pointer ${
                      movementType === "ADJUSTMENT"
                        ? "border-zinc-900 bg-zinc-900 text-white"
                        : "border-black/10 bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    Ajuste (+/-)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMovementType("WASTE")}
                    className={`flex h-10 items-center justify-center gap-1 rounded-xl border text-xs font-semibold cursor-pointer ${
                      movementType === "WASTE"
                        ? "border-rose-600 bg-rose-600 text-white"
                        : "border-black/10 bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                  >
                    <ArrowDownCircle className="h-3.5 w-3.5" />
                    Perda
                  </button>
                </div>
              </div>

              <div>
                <Label htmlFor="mov-qty" className="mb-1.5 block">
                  Quantidade
                </Label>
                <div className="grid grid-cols-[1fr_auto] items-center gap-2">
                  <Input
                    id="mov-qty"
                    type="number"
                    step="0.001"
                    required
                    placeholder={
                      movementType === "ADJUSTMENT" ? "Ex: 5 ou -2" : "Ex: 5"
                    }
                    value={movementQty}
                    onChange={(e) => setMovementQty(e.target.value)}
                  />
                  {movementItem.unit_type === "WEIGHT_PORTION" ? (
                    <select
                      aria-label="Unidade da movimentação"
                      value={movementInputUnit}
                      onChange={(e) =>
                        setMovementInputUnit(
                          e.target.value as InventoryMovementInputUnit
                        )
                      }
                      className="h-11 min-w-[120px] rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900"
                    >
                      <option value="KG">kg</option>
                      <option value="G">gramas (g)</option>
                      <option value="PORTION">porções</option>
                    </select>
                  ) : (
                    <div className="flex h-11 min-w-[90px] items-center justify-center rounded-xl border border-zinc-200 bg-gray-50 px-3 text-xs font-medium text-gray-600">
                      unidades
                    </div>
                  )}
                </div>
                {movementPreviewText ? (
                  <p className="mt-1.5 text-[11px] font-medium text-blue-700">
                    {movementPreviewText}
                  </p>
                ) : null}
              </div>

              <div>
                <Label htmlFor="mov-reason" className="mb-1.5 block">
                  Motivo / Observação (opcional)
                </Label>
                <Input
                  id="mov-reason"
                  placeholder="Ex: Compra fornecedor, inventário, validade vencida"
                  value={movementReason}
                  onChange={(e) => setMovementReason(e.target.value)}
                />
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-end gap-3 border-t border-black/10 bg-gray-50/70 px-6 py-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setMovementItem(null)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={savingMovement}>
                {savingMovement ? "Registrando..." : "Confirmar"}
              </Button>
            </div>
          </form>
        ) : null}
      </BottomSheetModal>

      {/* Modal Histórico */}
      <BottomSheetModal
        open={Boolean(historyItem)}
        onOpenChange={(open) => {
          if (!open) setHistoryItem(null);
        }}
        title={historyItem ? `Histórico: ${historyItem.name}` : "Histórico"}
        hideDefaultClose={true}
        className="max-w-lg w-full max-h-[90vh]"
      >
        {historyItem ? (
          <div className="flex max-h-[90vh] flex-col">
            <div className="flex shrink-0 items-center justify-between border-b border-black/10 px-6 py-4">
              <h2 className="truncate pr-3 text-base font-semibold text-gray-900">
                Histórico: {historyItem.name}
              </h2>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setHistoryItem(null)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-6">
              <div className="rounded-lg border border-black/5 bg-gray-50 px-3 py-2.5 text-xs text-gray-700">
                Saldo atual:{" "}
                <strong>{formatInventoryBalance(historyItem)}</strong>
              </div>

              {loadingHistory ? (
                <div className="py-8 text-center text-xs text-gray-500">
                  Carregando movimentações...
                </div>
              ) : historyMovements.length === 0 ? (
                <div className="py-8 text-center text-xs text-gray-500">
                  Nenhuma movimentação registrada ainda.
                </div>
              ) : (
                <div className="divide-y divide-gray-100">
                  {historyMovements.map((mov) => {
                    const unitSuffix =
                      historyItem.unit_type === "UNIT" ? "un" : "g";
                    const deltaFormatted =
                      mov.quantity_delta > 0
                        ? `+${mov.quantity_delta}${unitSuffix}`
                        : `${mov.quantity_delta}${unitSuffix}`;

                    return (
                      <div
                        key={mov.id}
                        className="flex items-start justify-between gap-3 py-2.5 text-xs"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            <Badge variant={getMovementBadgeVariant(mov.type)}>
                              {MOVEMENT_TYPE_LABELS[mov.type]}
                            </Badge>
                            <span className="text-[11px] text-gray-400">
                              {formatMaceioDateTime(mov.created_at)}
                            </span>
                          </div>
                          {mov.reason ? (
                            <p className="text-[11px] text-gray-600">
                              {mov.reason}
                            </p>
                          ) : null}
                        </div>
                        <span
                          className={`shrink-0 font-bold ${
                            mov.quantity_delta >= 0
                              ? "text-emerald-700"
                              : "text-rose-700"
                          }`}
                        >
                          {deltaFormatted}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center justify-end gap-3 border-t border-black/10 bg-gray-50/70 px-6 py-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setHistoryItem(null)}
              >
                Fechar
              </Button>
            </div>
          </div>
        ) : null}
      </BottomSheetModal>

      {/* Modal Gerar Insumos do Cardápio */}
      <BottomSheetModal
        open={syncModalOpen}
        onOpenChange={setSyncModalOpen}
        title="Gerar Insumos a partir do Cardápio"
        hideDefaultClose={true}
        className="max-w-3xl w-full max-h-[90vh]"
      >
        <div className="flex max-h-[90vh] flex-col">
          <div className="flex shrink-0 items-center justify-between border-b border-black/10 px-6 py-4">
            <div>
              <h2 className="text-base font-semibold text-gray-900">
                Gerar Insumos do Cardápio
              </h2>
              <p className="text-xs text-gray-500">
                Revise e ajuste os ingredientes extraídos das descrições antes
                de salvar.
              </p>
            </div>
            <button
              type="button"
              aria-label="Fechar"
              onClick={() => setSyncModalOpen(false)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-6">
            {syncError ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {syncError}
              </div>
            ) : null}

            {loadingSyncPreview ? (
              <div className="flex items-center justify-center py-12 text-sm text-gray-500">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Analisando produtos, descrições e adicionais do cardápio...
              </div>
            ) : (
              <>
                {/* Resumo */}
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-lg border border-black/10 bg-gray-50 p-2.5 text-xs">
                    <p className="text-gray-500">Novos Insumos</p>
                    <p className="mt-0.5 text-lg font-bold text-gray-900">
                      {syncSummaryCounts.createCount}
                    </p>
                  </div>
                  <div className="rounded-lg border border-black/10 bg-gray-50 p-2.5 text-xs">
                    <p className="text-gray-500">Reaproveitados</p>
                    <p className="mt-0.5 text-lg font-bold text-emerald-700">
                      {syncSummaryCounts.reuseCount}
                    </p>
                  </div>
                  <div className="rounded-lg border border-black/10 bg-gray-50 p-2.5 text-xs">
                    <p className="text-gray-500">Vínculos Receita</p>
                    <p className="mt-0.5 text-lg font-bold text-gray-900">
                      {syncSummaryCounts.recipeCount}
                    </p>
                  </div>
                  <div className="rounded-lg border border-black/10 bg-gray-50 p-2.5 text-xs">
                    <p className="text-gray-500">Vínculos Combo</p>
                    <p className="mt-0.5 text-lg font-bold text-blue-700">
                      {syncSummaryCounts.comboCount}
                    </p>
                  </div>
                </div>

                {/* Subtabs do modal */}
                <div className="flex flex-wrap gap-1.5 border-b border-black/10 pb-2">
                  <button
                    type="button"
                    onClick={() => setSyncTab("ITEMS")}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      syncTab === "ITEMS"
                        ? "bg-zinc-900 text-white"
                        : "bg-gray-100 text-gray-700"
                    }`}
                  >
                    Insumos ({syncItemsDraft.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSyncTab("RECIPES")}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      syncTab === "RECIPES"
                        ? "bg-zinc-900 text-white"
                        : "bg-gray-100 text-gray-700"
                    }`}
                  >
                    Por Produto ({syncRecipesDraft.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSyncTab("COMBOS")}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      syncTab === "COMBOS"
                        ? "bg-zinc-900 text-white"
                        : "bg-gray-100 text-gray-700"
                    }`}
                  >
                    Vínculos de Combo ({syncAddonLinksDraft.length})
                  </button>
                </div>

                {syncTab === "ITEMS" ? (
                  syncItemsDraft.length === 0 ? (
                    <p className="py-8 text-center text-xs text-gray-500">
                      Nenhum ingrediente detectado no cardápio atual.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {syncItemsDraft.map((item, idx) => (
                        <div
                          key={item.temp_key}
                          className="rounded-lg border border-black/10 bg-white p-3 space-y-2"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="checkbox"
                              checked={item.included}
                              onChange={(e) =>
                                setSyncItemsDraft((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, included: e.target.checked }
                                      : row
                                  )
                                )
                              }
                              className="h-4 w-4 rounded"
                            />
                            <Input
                              value={item.name}
                              disabled={item.action === "REUSE"}
                              onChange={(e) =>
                                setSyncItemsDraft((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, name: e.target.value }
                                      : row
                                  )
                                )
                              }
                              className="h-9 flex-1 min-w-[160px] text-xs"
                            />
                            <select
                              value={item.unit_type}
                              disabled={item.action === "REUSE"}
                              onChange={(e) =>
                                setSyncItemsDraft((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? {
                                          ...row,
                                          unit_type: e.target
                                            .value as InventoryUnitType,
                                        }
                                      : row
                                  )
                                )
                              }
                              className="h-9 rounded-lg border border-zinc-200 bg-white px-2 text-xs"
                            >
                              <option value="UNIT">Unidade</option>
                              <option value="WEIGHT_PORTION">
                                Peso / Porção
                              </option>
                            </select>
                            {item.unit_type === "WEIGHT_PORTION" ? (
                              <div className="flex items-center gap-1">
                                <Input
                                  type="number"
                                  step="1"
                                  min="1"
                                  disabled={item.action === "REUSE"}
                                  value={item.portion_weight_grams}
                                  onChange={(e) =>
                                    setSyncItemsDraft((prev) =>
                                      prev.map((row, i) =>
                                        i === idx
                                          ? {
                                              ...row,
                                              portion_weight_grams:
                                                e.target.value,
                                            }
                                          : row
                                      )
                                    )
                                  }
                                  className="h-9 w-20 text-xs"
                                />
                                <span className="text-[11px] text-gray-500">
                                  g/porção
                                </span>
                              </div>
                            ) : null}
                            <Badge
                              variant={
                                item.action === "REUSE" ? "success" : "soft"
                              }
                            >
                              {item.action === "REUSE" ? "Já existe" : "Novo"}
                            </Badge>
                          </div>
                          <p className="pl-6 text-[11px] text-gray-500">
                            Usado em: {item.source_products.join(", ")}
                          </p>
                        </div>
                      ))}
                    </div>
                  )
                ) : syncTab === "RECIPES" ? (
                  <div className="space-y-3">
                    {syncRecipesDraft.map((pr, pIdx) => (
                      <div
                        key={pr.product_id}
                        className="rounded-lg border border-black/10 bg-gray-50/60 p-3 space-y-2"
                      >
                        <div>
                          <p className="text-xs font-bold text-gray-900">
                            {pr.product_name}{" "}
                            {pr.category_name ? (
                              <span className="font-normal text-gray-500">
                                ({pr.category_name})
                              </span>
                            ) : null}
                          </p>
                          {pr.description ? (
                            <p className="text-[11px] text-gray-500">
                              {pr.description}
                            </p>
                          ) : null}
                        </div>

                        <div className="space-y-1.5">
                          {pr.lines.map((line, lIdx) => {
                            const matchedItem = syncItemsDraft.find(
                              (it) => it.temp_key === line.temp_key
                            );
                            const unitText =
                              matchedItem?.unit_type === "WEIGHT_PORTION"
                                ? `porções (${matchedItem.portion_weight_grams}g)`
                                : "un";

                            return (
                              <div
                                key={`${pr.product_id}-${line.temp_key}`}
                                className="flex items-center justify-between gap-2 rounded bg-white px-2.5 py-1.5 text-xs border border-black/5"
                              >
                                <label className="flex items-center gap-2 min-w-0 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={line.included}
                                    onChange={(e) =>
                                      setSyncRecipesDraft((prev) =>
                                        prev.map((row, i) =>
                                          i === pIdx
                                            ? {
                                                ...row,
                                                lines: row.lines.map((ln, j) =>
                                                  j === lIdx
                                                    ? {
                                                        ...ln,
                                                        included:
                                                          e.target.checked,
                                                      }
                                                    : ln
                                                ),
                                              }
                                            : row
                                        )
                                      )
                                    }
                                    className="h-3.5 w-3.5 rounded"
                                  />
                                  <span className="truncate font-medium text-gray-800">
                                    {matchedItem?.name ?? line.inventory_name}
                                  </span>
                                  {line.already_linked ? (
                                    <Badge variant="neutral">Já vinculado</Badge>
                                  ) : null}
                                </label>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <Input
                                    type="number"
                                    step="0.01"
                                    min="0.01"
                                    value={line.quantity_consumed}
                                    onChange={(e) =>
                                      setSyncRecipesDraft((prev) =>
                                        prev.map((row, i) =>
                                          i === pIdx
                                            ? {
                                                ...row,
                                                lines: row.lines.map((ln, j) =>
                                                  j === lIdx
                                                    ? {
                                                        ...ln,
                                                        quantity_consumed:
                                                          e.target.value,
                                                      }
                                                    : ln
                                                ),
                                              }
                                            : row
                                        )
                                      )
                                    }
                                    className="h-8 w-20 text-xs"
                                  />
                                  <span className="text-[11px] text-gray-500">
                                    {unitText}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : syncAddonLinksDraft.length === 0 ? (
                  <p className="py-8 text-center text-xs text-gray-500">
                    Nenhuma sugestão automática de vínculo entre adicionais de
                    combo e produtos encontrada.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {syncAddonLinksDraft.map((link, idx) => (
                      <label
                        key={link.addon_item_id}
                        className="flex items-center justify-between gap-3 rounded-lg border border-black/10 bg-white p-3 text-xs cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            disabled={link.already_linked}
                            checked={link.included}
                            onChange={(e) =>
                              setSyncAddonLinksDraft((prev) =>
                                prev.map((row, i) =>
                                  i === idx
                                    ? { ...row, included: e.target.checked }
                                    : row
                                )
                              )
                            }
                            className="h-4 w-4 rounded"
                          />
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-gray-900">
                              Adicional &ldquo;{link.addon_item_name}&rdquo; (em{" "}
                              {link.parent_product_name})
                            </p>
                            <p className="truncate text-[11px] text-gray-500">
                              Vincular ao produto:{" "}
                              <strong>{link.suggested_product_name}</strong>
                            </p>
                          </div>
                        </div>
                        <Badge
                          variant={link.already_linked ? "success" : "soft"}
                        >
                          {link.already_linked ? "Já vinculado" : "Sugerido"}
                        </Badge>
                      </label>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center justify-end gap-3 border-t border-black/10 bg-gray-50/70 px-6 py-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => setSyncModalOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleConfirmSyncFromMenu}
              disabled={loadingSyncPreview || applyingSync}
            >
              {applyingSync
                ? "Cadastrando..."
                : "Confirmar e Cadastrar Tudo"}
            </Button>
          </div>
        </div>
      </BottomSheetModal>
    </div>
  );
}
