"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  CopyPlus,
  Download,
  Edit2,
  Flame,
  Layers,
  Loader2,
  Package,
  Plus,
  QrCode,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { ApplyAddonGroupModal } from "@/components/admin/apply-addon-group-modal";
import { ImportAddonGroupsModal } from "@/components/admin/import-addon-groups-modal";
import { MenuQrModal } from "@/components/admin/menu-qr-modal";
import { NightlyOfferModal } from "@/components/admin/nightly-offer-modal";
import type { ApplyAddonGroupSummary } from "@/lib/domain/addon-group-replication";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BottomSheetModal } from "@/components/ui/modal-sheet";
import { Textarea } from "@/components/ui/textarea";
import {
  getProductDisplayPrice,
  normalizeAddonGroupPricingRule,
} from "@/lib/domain/addons";
import {
  kgToGrams,
  type InventoryMovementInputUnit,
} from "@/lib/domain/inventory";
import {
  resolveNightlyOfferGroupDisplay,
  resolveProductPricing,
} from "@/lib/domain/nightly-offer";
import { compressImageToWebpInBrowser } from "@/lib/utils/client-image-optimizer";
import { formatBRL } from "@/lib/utils/currency";
import type {
  AddonGroup,
  AddonGroupPricingRule,
  AddonItem,
  Category,
  InventoryItem,
  InventoryUnitType,
  NightlyOfferConfig,
  Product,
  ProductInventoryRecipe,
  UserRole,
} from "@/types/database";

interface MenuManagerProps {
  userRole?: UserRole;
}

export function MenuManager({ userRole = "ADMIN" }: MenuManagerProps) {
  const isAttendant = userRole === "ATTENDANT";
  const [categories, setCategories] = React.useState<Category[]>([]);
  const [products, setProducts] = React.useState<Product[]>([]);
  const [addonGroups, setAddonGroups] = React.useState<AddonGroup[]>([]);
  const [addonItems, setAddonItems] = React.useState<AddonItem[]>([]);
  const [nightlyOffer, setNightlyOffer] =
    React.useState<NightlyOfferConfig | null>(null);
  const [nightlyOfferModalOpen, setNightlyOfferModalOpen] =
    React.useState(false);
  const [togglingNightlyOffer, setTogglingNightlyOffer] = React.useState(false);
  const [inventoryItems, setInventoryItems] = React.useState<InventoryItem[]>([]);
  const [productRecipes, setProductRecipes] = React.useState<
    ProductInventoryRecipe[]
  >([]);
  const [selectedCategoryId, setSelectedCategoryId] = React.useState<string>("ALL");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = React.useState<string | null>(
    null
  );
  const [saving, setSaving] = React.useState(false);
  const [busyActionId, setBusyActionId] = React.useState<string | null>(null);

  // Category modal state
  const [catModalOpen, setCatModalOpen] = React.useState(false);
  const [editingCat, setEditingCat] = React.useState<Category | null>(null);
  const [catName, setCatName] = React.useState("");
  const [catSortOrder, setCatSortOrder] = React.useState("0");
  const [catActive, setCatActive] = React.useState(true);

  // Product modal state
  const [prodModalOpen, setProdModalOpen] = React.useState(false);
  const [editingProd, setEditingProd] = React.useState<Product | null>(null);
  const [prodCategoryId, setProdCategoryId] = React.useState("");
  const [prodName, setProdName] = React.useState("");
  const [prodDesc, setProdDesc] = React.useState("");
  const [prodPrice, setProdPrice] = React.useState("");
  const [prodImageUrl, setProdImageUrl] = React.useState("");
  const [prodFeatured, setProdFeatured] = React.useState(false);
  const [prodAvailable, setProdAvailable] = React.useState(true);
  const [prodExternalCode, setProdExternalCode] = React.useState("");
  const [uploadingImage, setUploadingImage] = React.useState(false);
  const [prodRecipeDrafts, setProdRecipeDrafts] = React.useState<
    Array<{ inventory_item_id: string; quantity_consumed: string }>
  >([]);
  const [selectedInventoryToAdd, setSelectedInventoryToAdd] =
    React.useState("");
  const [quickInvOpen, setQuickInvOpen] = React.useState(false);
  const [quickInvName, setQuickInvName] = React.useState("");
  const [quickInvUnitType, setQuickInvUnitType] =
    React.useState<InventoryUnitType>("UNIT");
  const [quickInvPortionGrams, setQuickInvPortionGrams] = React.useState("150");
  const [quickInvInitialQty, setQuickInvInitialQty] = React.useState("0");
  const [quickInvInputUnit, setQuickInvInputUnit] =
    React.useState<InventoryMovementInputUnit>("KG");
  const [quickInvMinQty, setQuickInvMinQty] = React.useState("0");
  const [quickInvSaving, setQuickInvSaving] = React.useState(false);
  const [quickInvError, setQuickInvError] = React.useState<string | null>(null);

  // Addon manager modal state
  const [qrModalOpen, setQrModalOpen] = React.useState(false);
  const [addonProduct, setAddonProduct] = React.useState<Product | null>(null);
  const [newGroupName, setNewGroupName] = React.useState("");
  const [newGroupMin, setNewGroupMin] = React.useState("0");
  const [newGroupMax, setNewGroupMax] = React.useState("1");
  const [newGroupPricingRule, setNewGroupPricingRule] =
    React.useState<AddonGroupPricingRule>("SUM");
  const [newItemDrafts, setNewItemDrafts] = React.useState<
    Record<
      string,
      {
        name: string;
        price: string;
        description: string;
        isFeatured: boolean;
        linkedProductId: string;
        externalCode: string;
      }
    >
  >({});
  const [addonSkuDrafts, setAddonSkuDrafts] = React.useState<
    Record<string, string>
  >({});
  const [addonDescDrafts, setAddonDescDrafts] = React.useState<
    Record<string, string>
  >({});
  const [applyGroupTarget, setApplyGroupTarget] =
    React.useState<AddonGroup | null>(null);
  const [importTargetProduct, setImportTargetProduct] =
    React.useState<Product | null>(null);

  const loadMenu = React.useCallback(async () => {
    try {
      setError(null);
      const res = await fetch("/api/admin/menu", { cache: "no-store" });
      const data = (await res.json()) as {
        categories?: Category[];
        products?: Product[];
        addonGroups?: AddonGroup[];
        addonItems?: AddonItem[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Erro ao carregar cardápio.");
        return;
      }
      setCategories(data.categories ?? []);
      setProducts(data.products ?? []);
      setAddonGroups(data.addonGroups ?? []);
      setAddonItems(data.addonItems ?? []);
      setNightlyOffer(
        (data as { nightlyOffer?: NightlyOfferConfig | null }).nightlyOffer ??
          null
      );

      if (!isAttendant) {
        try {
          const recRes = await fetch("/api/admin/inventory/recipes", {
            cache: "no-store",
          });
          if (recRes.ok) {
            const recData = (await recRes.json()) as {
              inventoryItems?: InventoryItem[];
              productRecipes?: ProductInventoryRecipe[];
            };
            setInventoryItems(recData.inventoryItems ?? []);
            setProductRecipes(recData.productRecipes ?? []);
          }
        } catch {
          // Non-blocking when inventory recipes cannot be fetched
        }
      }
    } catch {
      setError("Erro de conexão ao carregar cardápio.");
    } finally {
      setLoading(false);
    }
  }, [isAttendant]);

  const disableNightlyOffer = async () => {
    if (togglingNightlyOffer) return;
    setTogglingNightlyOffer(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/nightly-offer", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        nightlyOffer?: NightlyOfferConfig;
        error?: string;
      };
      if (!res.ok) {
        setError(body.error ?? "Não foi possível desativar a Oferta da Noite.");
        return;
      }
      setNightlyOffer(body.nightlyOffer ?? null);
      setFeedbackMessage("Oferta da Noite desativada.");
    } catch {
      setError("Erro de conexão ao desativar a Oferta da Noite.");
    } finally {
      setTogglingNightlyOffer(false);
    }
  };

  const activeNightlyOfferGroup = React.useMemo(
    () => resolveNightlyOfferGroupDisplay(products, nightlyOffer),
    [products, nightlyOffer]
  );

  React.useEffect(() => {
    loadMenu();
  }, [loadMenu]);

  const openNewCategory = () => {
    setEditingCat(null);
    setCatName("");
    setCatSortOrder(String(categories.length + 1));
    setCatActive(true);
    setCatModalOpen(true);
  };

  const openEditCategory = (cat: Category) => {
    setEditingCat(cat);
    setCatName(cat.name);
    setCatSortOrder(String(cat.sort_order));
    setCatActive(cat.active);
    setCatModalOpen(true);
  };

  const saveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: catName.trim(),
        sort_order: Number(catSortOrder) || 0,
        active: catActive,
      };
      const url = editingCat
        ? `/api/admin/categories/${editingCat.id}`
        : "/api/admin/categories";
      const res = await fetch(url, {
        method: editingCat ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(body.error ?? "Erro ao salvar categoria.");
        return;
      }
      setCatModalOpen(false);
      await loadMenu();
    } catch {
      setError("Erro de conexão ao salvar categoria.");
    } finally {
      setSaving(false);
    }
  };

  const deleteCategory = async (id: string) => {
    if (busyActionId) return;
    setBusyActionId(id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/categories/${id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "Erro ao excluir categoria.");
        return;
      }
      await loadMenu();
    } catch {
      setError("Erro de conexão ao excluir categoria.");
    } finally {
      setBusyActionId(null);
    }
  };

  const openNewProduct = () => {
    setEditingProd(null);
    setProdCategoryId(
      selectedCategoryId !== "ALL"
        ? selectedCategoryId
        : categories[0]?.id ?? ""
    );
    setProdName("");
    setProdDesc("");
    setProdPrice("");
    setProdImageUrl("/images/burger-smash.svg");
    setProdFeatured(false);
    setProdAvailable(true);
    setProdExternalCode("");
    setProdRecipeDrafts([]);
    setSelectedInventoryToAdd(inventoryItems[0]?.id ?? "");
    setQuickInvOpen(false);
    setQuickInvError(null);
    setProdModalOpen(true);
  };

  const openEditProduct = (prod: Product) => {
    setEditingProd(prod);
    setProdCategoryId(prod.category_id);
    setProdName(prod.name);
    setProdDesc(prod.description);
    setProdPrice(String(prod.base_price));
    setProdImageUrl(prod.image_url);
    setProdFeatured(prod.is_featured);
    setProdAvailable(prod.available);
    setProdExternalCode(prod.external_code ?? "");
    const linked = productRecipes
      .filter((r) => r.product_id === prod.id)
      .map((r) => ({
        inventory_item_id: r.inventory_item_id,
        quantity_consumed: String(r.quantity_consumed),
      }));
    setProdRecipeDrafts(linked);
    const linkedSet = new Set(linked.map((r) => r.inventory_item_id));
    setSelectedInventoryToAdd(
      inventoryItems.find((it) => !linkedSet.has(it.id))?.id ?? ""
    );
    setQuickInvOpen(false);
    setQuickInvError(null);
    setProdModalOpen(true);
  };

  const resetQuickInvForm = () => {
    setQuickInvName("");
    setQuickInvUnitType("UNIT");
    setQuickInvPortionGrams("150");
    setQuickInvInitialQty("0");
    setQuickInvInputUnit("KG");
    setQuickInvMinQty("0");
    setQuickInvError(null);
  };

  const handleAddExistingInventoryToProduct = () => {
    if (!selectedInventoryToAdd) return;
    if (
      prodRecipeDrafts.some(
        (r) => r.inventory_item_id === selectedInventoryToAdd
      )
    ) {
      return;
    }
    const nextDrafts = [
      ...prodRecipeDrafts,
      { inventory_item_id: selectedInventoryToAdd, quantity_consumed: "1" },
    ];
    setProdRecipeDrafts(nextDrafts);
    const usedIds = new Set(nextDrafts.map((r) => r.inventory_item_id));
    setSelectedInventoryToAdd(
      inventoryItems.find((it) => !usedIds.has(it.id))?.id ?? ""
    );
  };

  const handleQuickCreateInventory = async () => {
    const trimmedName = quickInvName.trim();
    if (trimmedName.length < 2) {
      setQuickInvError("Informe o nome do insumo (mínimo 2 caracteres).");
      return;
    }

    const parsedPortion =
      quickInvUnitType === "WEIGHT_PORTION"
        ? Number(quickInvPortionGrams.replace(",", "."))
        : null;
    if (
      quickInvUnitType === "WEIGHT_PORTION" &&
      (!parsedPortion || parsedPortion <= 0)
    ) {
      setQuickInvError("Informe o peso em gramas de cada porção (ex: 150).");
      return;
    }

    const rawInitial = Number(quickInvInitialQty.replace(",", ".")) || 0;
    let currentQuantityBase = Math.max(0, rawInitial);
    if (quickInvUnitType === "WEIGHT_PORTION") {
      if (quickInvInputUnit === "KG") {
        currentQuantityBase = kgToGrams(currentQuantityBase);
      } else if (quickInvInputUnit === "PORTION" && parsedPortion) {
        currentQuantityBase = currentQuantityBase * parsedPortion;
      }
    }

    const parsedMin = Math.max(0, Number(quickInvMinQty.replace(",", ".")) || 0);

    setQuickInvSaving(true);
    setQuickInvError(null);
    try {
      const res = await fetch("/api/admin/inventory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          unit_type: quickInvUnitType,
          current_quantity: currentQuantityBase,
          portion_weight_grams: parsedPortion,
          min_quantity: parsedMin,
          active: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        item?: InventoryItem;
        error?: string;
      };
      if (!res.ok || !data.item) {
        setQuickInvError(data.error ?? "Erro ao cadastrar novo insumo.");
        return;
      }

      const created = data.item;
      setInventoryItems((prev) =>
        [...prev, created].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
      );
      setProdRecipeDrafts((prev) => [
        ...prev,
        { inventory_item_id: created.id, quantity_consumed: "1" },
      ]);
      resetQuickInvForm();
      setQuickInvOpen(false);
    } catch {
      setQuickInvError("Falha de conexão ao cadastrar insumo.");
    } finally {
      setQuickInvSaving(false);
    }
  };

  const handleProductImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingImage(true);
    setError(null);
    try {
      const optimizedFile = await compressImageToWebpInBrowser(file, "PRODUCT");
      const formData = new FormData();
      formData.append("file", optimizedFile);
      formData.append("folder", "products");

      const res = await fetch("/api/admin/upload", {
        method: "POST",
        body: formData,
      });
      const data = (await res.json().catch(() => ({}))) as {
        url?: string;
        error?: string;
      };
      if (!res.ok || !data.url) {
        setError(data.error ?? "Falha no upload da imagem.");
        return;
      }
      setProdImageUrl(data.url);
    } finally {
      setUploadingImage(false);
      e.target.value = "";
    }
  };

  const saveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const parsedBasePrice = Math.max(0, Number(prodPrice.replace(",", ".")) || 0);
      const payload = {
        category_id: prodCategoryId,
        name: prodName.trim(),
        description: prodDesc.trim(),
        base_price: parsedBasePrice,
        image_url: prodImageUrl.trim(),
        is_featured: prodFeatured,
        allow_fractional: editingProd?.allow_fractional ?? false,
        fractional_pricing_rule: editingProd?.fractional_pricing_rule ?? null,
        available: prodAvailable,
        external_code: prodExternalCode.trim() || null,
      };
      const url = editingProd
        ? `/api/admin/products/${editingProd.id}`
        : "/api/admin/products";
      const res = await fetch(url, {
        method: editingProd ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => ({}))) as {
        product?: Product;
        error?: string;
      };
      if (!res.ok) {
        setError(body.error ?? "Erro ao salvar produto.");
        return;
      }

      const savedProductId = editingProd?.id ?? body.product?.id;
      if (!isAttendant && savedProductId) {
        const validRecipeItems = prodRecipeDrafts
          .map((row) => ({
            inventory_item_id: row.inventory_item_id,
            quantity_consumed: Number(row.quantity_consumed.replace(",", ".")),
          }))
          .filter(
            (row) =>
              Boolean(row.inventory_item_id) &&
              Number.isFinite(row.quantity_consumed) &&
              row.quantity_consumed > 0
          );

        const recRes = await fetch("/api/admin/inventory/recipes", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            targetType: "PRODUCT",
            targetId: savedProductId,
            items: validRecipeItems,
          }),
        });
        if (!recRes.ok) {
          const recBody = (await recRes.json().catch(() => ({}))) as {
            error?: string;
          };
          setError(
            recBody.error ??
              "Produto salvo, mas houve erro ao atualizar a ficha técnica."
          );
          await loadMenu();
          return;
        }
      }

      setProdModalOpen(false);
      await loadMenu();
    } catch {
      setError("Erro de conexão ao salvar produto.");
    } finally {
      setSaving(false);
    }
  };

  const toggleProductAvailable = async (prod: Product) => {
    if (busyActionId) return;
    setBusyActionId(prod.id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/products/${prod.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ available: !prod.available }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "Erro ao alterar disponibilidade do produto.");
        return;
      }
      await loadMenu();
    } catch {
      setError("Erro de conexão ao atualizar produto.");
    } finally {
      setBusyActionId(null);
    }
  };

  const deleteProduct = async (id: string) => {
    if (busyActionId) return;
    setBusyActionId(id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/products/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "Erro ao excluir produto.");
        return;
      }
      await loadMenu();
    } catch {
      setError("Erro de conexão ao excluir produto.");
    } finally {
      setBusyActionId(null);
    }
  };

  const createAddonGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addonProduct || saving) return;
    setSaving(true);
    setError(null);
    try {
      const productGroupsCount = addonGroups.filter(
        (g) => g.product_id === addonProduct.id
      ).length;
      const res = await fetch("/api/admin/addon-groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          product_id: addonProduct.id,
          name: newGroupName.trim(),
          min_select: Number(newGroupMin) || 0,
          max_select: Number(newGroupMax) || 1,
          sort_order: productGroupsCount + 1,
          pricing_rule: newGroupPricingRule,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(body.error ?? "Erro ao criar grupo.");
        return;
      }
      setNewGroupName("");
      setNewGroupPricingRule("SUM");
      await loadMenu();
    } catch {
      setError("Erro de conexão ao criar grupo.");
    } finally {
      setSaving(false);
    }
  };

  const updateAddonGroupPricingRule = async (
    groupId: string,
    pricingRule: AddonGroupPricingRule
  ) => {
    if (busyActionId) return;
    setBusyActionId(groupId);
    setError(null);
    try {
      const res = await fetch(`/api/admin/addon-groups/${groupId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pricing_rule: pricingRule }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "Erro ao atualizar regra de cobrança do grupo.");
        return;
      }
      await loadMenu();
    } catch {
      setError("Erro de conexão ao atualizar regra de cobrança.");
    } finally {
      setBusyActionId(null);
    }
  };

  const deleteAddonGroup = async (groupId: string) => {
    if (busyActionId) return;
    setBusyActionId(groupId);
    setError(null);
    try {
      const res = await fetch(`/api/admin/addon-groups/${groupId}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "Erro ao excluir grupo de adicionais.");
        return;
      }
      await loadMenu();
    } catch {
      setError("Erro de conexão ao excluir grupo.");
    } finally {
      setBusyActionId(null);
    }
  };

  const createAddonItem = async (groupId: string) => {
    const draft = newItemDrafts[groupId];
    if (!draft || !draft.name.trim() || busyActionId) return;
    setBusyActionId(groupId);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        group_id: groupId,
        name: draft.name.trim(),
        price: Number((draft.price || "0").replace(",", ".")) || 0,
        description: draft.description.trim() || null,
        is_featured: Boolean(draft.isFeatured),
        available: true,
        linked_product_id: draft.linkedProductId || null,
      };
      if (!isAttendant && draft.externalCode.trim()) {
        payload.external_code = draft.externalCode.trim();
      }
      const res = await fetch("/api/admin/addon-items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "Erro ao criar opção.");
        return;
      }
      setNewItemDrafts((prev) => ({
        ...prev,
        [groupId]: {
          name: "",
          price: "0",
          description: "",
          isFeatured: false,
          linkedProductId: "",
          externalCode: "",
        },
      }));
      await loadMenu();
    } catch {
      setError("Erro de conexão ao criar opção.");
    } finally {
      setBusyActionId(null);
    }
  };

  const updateAddonItemDescription = async (
    item: AddonItem,
    rawDesc: string
  ) => {
    const nextDesc = rawDesc.trim() || null;
    if ((item.description ?? null) === nextDesc || busyActionId) return;
    setBusyActionId(item.id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/addon-items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description: nextDesc }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "Erro ao atualizar descrição da opção.");
        return;
      }
      await loadMenu();
    } catch {
      setError("Erro de conexão ao atualizar descrição.");
    } finally {
      setBusyActionId(null);
    }
  };

  const toggleAddonItemFeatured = async (item: AddonItem) => {
    if (busyActionId) return;
    setBusyActionId(item.id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/addon-items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_featured: !item.is_featured }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "Erro ao alterar selo Mais pedido.");
        return;
      }
      await loadMenu();
    } catch {
      setError("Erro de conexão ao alterar selo Mais pedido.");
    } finally {
      setBusyActionId(null);
    }
  };

  const updateAddonItemExternalCode = async (
    item: AddonItem,
    rawCode: string
  ) => {
    const nextCode = rawCode.trim() || null;
    if ((item.external_code ?? null) === nextCode || busyActionId) return;
    setBusyActionId(item.id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/addon-items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ external_code: nextCode }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "Erro ao atualizar código externo do adicional.");
        return;
      }
      await loadMenu();
    } catch {
      setError("Erro de conexão ao atualizar código externo.");
    } finally {
      setBusyActionId(null);
    }
  };

  const updateAddonItemLinkedProduct = async (
    itemId: string,
    linkedProductId: string | null
  ) => {
    if (busyActionId) return;
    setBusyActionId(itemId);
    setError(null);
    try {
      const res = await fetch(`/api/admin/addon-items/${itemId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ linked_product_id: linkedProductId || null }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "Erro ao vincular produto ao adicional.");
        return;
      }
      await loadMenu();
    } catch {
      setError("Erro de conexão ao vincular produto.");
    } finally {
      setBusyActionId(null);
    }
  };

  const toggleAddonItemAvailable = async (item: AddonItem) => {
    if (busyActionId) return;
    setBusyActionId(item.id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/addon-items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ available: !item.available }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "Erro ao alterar disponibilidade do adicional.");
        return;
      }
      await loadMenu();
    } catch {
      setError("Erro de conexão ao atualizar adicional.");
    } finally {
      setBusyActionId(null);
    }
  };

  const deleteAddonItem = async (itemId: string) => {
    if (busyActionId) return;
    setBusyActionId(itemId);
    setError(null);
    try {
      const res = await fetch(`/api/admin/addon-items/${itemId}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "Erro ao excluir adicional.");
        return;
      }
      await loadMenu();
    } catch {
      setError("Erro de conexão ao excluir adicional.");
    } finally {
      setBusyActionId(null);
    }
  };

  const visibleProducts =
    selectedCategoryId === "ALL"
      ? products
      : products.filter((p) => p.category_id === selectedCategoryId);

  const categoryNameMap = new Map(categories.map((c) => [c.id, c.name]));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-xl border border-black/10 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">
            Gestão de Cardápio
          </h1>
          <p className="mt-0.5 text-xs text-gray-500">
            Categorias, produtos, disponibilidade instantânea, upload de fotos e
            adicionais.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setQrModalOpen(true)}
          >
            <QrCode className="h-4 w-4" />
            QR Code do Cardápio
          </Button>
          {!isAttendant ? (
            <>
              <Button type="button" variant="outline" size="sm" onClick={openNewCategory}>
                <Plus className="h-4 w-4" />
                Nova Categoria
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={openNewProduct}
                disabled={categories.length === 0}
              >
                <Plus className="h-4 w-4" />
                Novo Produto
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {error ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
          {error}
        </div>
      ) : null}

      {feedbackMessage ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          <span>{feedbackMessage}</span>
          <button
            type="button"
            aria-label="Fechar aviso"
            onClick={() => setFeedbackMessage(null)}
            className="rounded p-0.5 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {/* Nightly Offer Quick Card */}
      <section className="rounded-xl border border-emerald-200 bg-gradient-to-r from-emerald-50/90 via-white to-white p-4 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            {activeNightlyOfferGroup?.displayImageUrl ? (
              <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-emerald-200 bg-white">
                <Image
                  src={activeNightlyOfferGroup.displayImageUrl}
                  alt={activeNightlyOfferGroup.title}
                  fill
                  className="object-cover"
                />
              </div>
            ) : (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                <Flame className="h-5 w-5" />
              </div>
            )}
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-sm font-bold text-gray-900">
                <span>Oferta da Noite</span>
                {activeNightlyOfferGroup ? (
                  <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                    {activeNightlyOfferGroup.discountPercentMin ===
                    activeNightlyOfferGroup.discountPercentMax
                      ? `-${activeNightlyOfferGroup.discountPercentMax}%`
                      : `Até -${activeNightlyOfferGroup.discountPercentMax}%`}
                  </span>
                ) : null}
              </p>
              {activeNightlyOfferGroup ? (
                activeNightlyOfferGroup.isMultiProduct ? (
                  <p className="truncate text-xs text-gray-700">
                    Ativa: <strong>{activeNightlyOfferGroup.title}</strong> (
                    {activeNightlyOfferGroup.eligibleProducts.length} opções) —
                    por{" "}
                    <strong className="text-emerald-600">
                      {formatBRL(activeNightlyOfferGroup.promoPrice)}
                    </strong>
                  </p>
                ) : (
                  <p className="truncate text-xs text-gray-700">
                    Ativa: <strong>{activeNightlyOfferGroup.title}</strong> — de{" "}
                    <span className="text-zinc-400 line-through">
                      {formatBRL(activeNightlyOfferGroup.originalPriceMin)}
                    </span>{" "}
                    por{" "}
                    <strong className="text-emerald-600">
                      {formatBRL(activeNightlyOfferGroup.promoPrice)}
                    </strong>{" "}
                    (-{activeNightlyOfferGroup.discountPercentMax}%)
                  </p>
                )
              ) : (
                <p className="text-xs text-gray-500">
                  Nenhuma oferta ativa hoje.
                </p>
              )}
            </div>
          </div>

          {!isAttendant ? (
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {activeNightlyOfferGroup ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={togglingNightlyOffer}
                  onClick={disableNightlyOffer}
                  className="border-rose-200 text-rose-700 hover:bg-rose-50"
                >
                  Desativar
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                onClick={() => setNightlyOfferModalOpen(true)}
                className="bg-emerald-600 text-white hover:bg-emerald-700"
              >
                <Flame className="h-3.5 w-3.5" />
                {activeNightlyOfferGroup
                  ? "Configurar / Trocar oferta"
                  : "Configurar oferta"}
              </Button>
            </div>
          ) : null}
        </div>
      </section>

      {/* Categories Strip */}
      <section className="rounded-xl border border-black/10 bg-white p-4 shadow-xs">
        <h2 className="mb-3 text-sm font-semibold text-gray-800">
          Categorias ({categories.length})
        </h2>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSelectedCategoryId("ALL")}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
              selectedCategoryId === "ALL"
                ? "border-zinc-900 bg-zinc-900 text-white"
                : "border-black/12 bg-white text-gray-700"
            }`}
          >
            Todas ({products.length})
          </button>

          {categories.map((cat) => (
            <div
              key={cat.id}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
                selectedCategoryId === cat.id
                  ? "border-zinc-900 bg-zinc-900 text-white"
                  : "border-black/12 bg-gray-50 text-gray-700"
              }`}
            >
              <button
                type="button"
                onClick={() => setSelectedCategoryId(cat.id)}
                className="font-medium cursor-pointer"
              >
                {cat.name}
                {!cat.active ? " (Inativa)" : ""}
              </button>
              {!isAttendant ? (
                <>
                  <button
                    type="button"
                    onClick={() => openEditCategory(cat)}
                    aria-label={`Editar ${cat.name}`}
                    className="opacity-70 hover:opacity-100 cursor-pointer"
                  >
                    <Edit2 className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteCategory(cat.id)}
                    aria-label={`Excluir ${cat.name}`}
                    className="text-rose-400 hover:text-rose-500 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </>
              ) : null}
            </div>
          ))}
        </div>
      </section>

      {/* Products List */}
      {loading ? (
        <div className="rounded-xl border border-black/10 bg-white p-8 text-center text-sm text-gray-500">
          Carregando cardápio...
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {visibleProducts.map((prod) => {
            const groupsCount = addonGroups.filter(
              (g) => g.product_id === prod.id
            ).length;

            return (
              <div
                key={prod.id}
                className="flex items-start gap-3 rounded-xl border border-black/10 bg-white p-3.5 shadow-xs"
              >
                <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-lg bg-gray-100">
                  {prod.image_url ? (
                    <Image
                      src={prod.image_url}
                      alt={prod.name}
                      fill
                      className="object-cover"
                    />
                  ) : null}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-gray-900">
                        <span>{prod.name}</span>
                        {resolveProductPricing(prod, nightlyOffer).isNightlyOffer ? (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            <Flame className="h-2.5 w-2.5" />
                            -{resolveProductPricing(prod, nightlyOffer).discountPercent}%
                          </span>
                        ) : null}
                      </p>
                      <p className="text-[11px] text-gray-500">
                        {categoryNameMap.get(prod.category_id) ?? "Sem categoria"}{" "}
                        •{" "}
                        {(() => {
                          const pricing = resolveProductPricing(prod, nightlyOffer);
                          if (pricing.isNightlyOffer) {
                            return (
                              <>
                                <span className="text-zinc-400 line-through">
                                  {formatBRL(pricing.originalBasePrice)}
                                </span>{" "}
                                <strong className="text-emerald-600">
                                  {formatBRL(pricing.effectiveBasePrice)}
                                </strong>
                              </>
                            );
                          }
                          const prodGroups = addonGroups
                            .filter((g) => g.product_id === prod.id)
                            .map((g) => ({
                              ...g,
                              items: addonItems.filter((i) => i.group_id === g.id),
                            }));
                          const display = getProductDisplayPrice({
                            base_price: prod.base_price,
                            addon_groups: prodGroups,
                          });
                          return display.isStartingFrom
                            ? `A partir de ${formatBRL(display.price)}`
                            : formatBRL(display.price);
                        })()}
                      </p>
                    </div>
                    <Badge variant={prod.available ? "success" : "danger"}>
                      {prod.available ? "Disponível" : "Esgotado"}
                    </Badge>
                  </div>

                  <p className="mt-1 line-clamp-2 text-xs text-gray-500">
                    {prod.description}
                  </p>

                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => toggleProductAvailable(prod)}
                    >
                      {prod.available ? "Pausar" : "Ativar"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setAddonProduct(prod)}
                    >
                      <Layers className="h-3.5 w-3.5" />
                      Adicionais ({groupsCount})
                    </Button>
                    {!isAttendant ? (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => openEditProduct(prod)}
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => deleteProduct(prod.id)}
                          className="text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {!isAttendant ? (
        <>
          {/* Category Modal */}
          <BottomSheetModal
            open={catModalOpen}
            onOpenChange={setCatModalOpen}
            title={editingCat ? "Editar Categoria" : "Nova Categoria"}
          >
        <form onSubmit={saveCategory} className="space-y-4 p-5">
          <h3 className="text-base font-semibold text-gray-900">
            {editingCat ? "Editar Categoria" : "Nova Categoria"}
          </h3>

          <div>
            <Label htmlFor="cat-name" className="mb-1">
              Nome *
            </Label>
            <Input
              id="cat-name"
              required
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="cat-order" className="mb-1">
                Ordem
              </Label>
              <Input
                id="cat-order"
                type="number"
                value={catSortOrder}
                onChange={(e) => setCatSortOrder(e.target.value)}
              />
            </div>

            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={catActive}
                  onChange={(e) => setCatActive(e.target.checked)}
                />
                Categoria ativa
              </label>
            </div>
          </div>

          <Button type="submit" disabled={saving} className="w-full">
            {saving ? "Salvando..." : "Salvar Categoria"}
          </Button>
        </form>
      </BottomSheetModal>

      {/* Product Modal */}
      <BottomSheetModal
        open={prodModalOpen}
        onOpenChange={setProdModalOpen}
        title={editingProd ? "Editar Produto" : "Novo Produto"}
        hideDefaultClose={true}
        className="max-w-xl w-full max-h-[90vh]"
      >
        <form onSubmit={saveProduct} className="flex max-h-[90vh] flex-col">
          <div className="flex shrink-0 items-center justify-between border-b border-black/10 px-6 py-4">
            <h3 className="text-base font-semibold text-gray-900">
              {editingProd ? "Editar Produto" : "Novo Produto"}
            </h3>
            <button
              type="button"
              aria-label="Fechar"
              onClick={() => setProdModalOpen(false)}
              className="flex h-8 w-8 items-center justify-center rounded-full text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-6">

          <div>
            <Label htmlFor="prod-cat" className="mb-1">
              Categoria *
            </Label>
            <select
              id="prod-cat"
              value={prodCategoryId}
              onChange={(e) => setProdCategoryId(e.target.value)}
              className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <Label htmlFor="prod-name" className="mb-1">
              Nome do produto *
            </Label>
            <Input
              id="prod-name"
              required
              value={prodName}
              onChange={(e) => setProdName(e.target.value)}
            />
          </div>

          <div>
            <Label htmlFor="prod-desc" className="mb-1">
              Descrição
            </Label>
            <Textarea
              id="prod-desc"
              value={prodDesc}
              onChange={(e) => setProdDesc(e.target.value)}
            />
          </div>

          <div>
            <Label htmlFor="prod-sku" className="mb-1">
              Código Externo / SKU (iFood / 99Food)
            </Label>
            <Input
              id="prod-sku"
              placeholder="Ex: BURGER-01 ou código PDV da plataforma"
              value={prodExternalCode}
              onChange={(e) => setProdExternalCode(e.target.value)}
            />
            <p className="mt-1 text-[11px] text-gray-500">
              Opcional: usado para vincular pedidos externos ao estoque com
              precisão.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="prod-price" className="mb-1">
                Preço Base (R$) *
              </Label>
              <Input
                id="prod-price"
                type="number"
                step="0.01"
                min="0"
                required
                value={prodPrice}
                onChange={(e) => setProdPrice(e.target.value)}
              />
              <p className="mt-1 text-[10px] text-gray-500">
                Use R$ 0,00 para pizzas/produtos precificados pelo grupo de sabores (exibirá &ldquo;A partir de&rdquo;).
              </p>
            </div>

            <div className="flex flex-col justify-end gap-2 pb-1">
              <label className="flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prodAvailable}
                  onChange={(e) => setProdAvailable(e.target.checked)}
                />
                Disponível
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prodFeatured}
                  onChange={(e) => setProdFeatured(e.target.checked)}
                />
                Destaque (Mais Pedido)
              </label>
            </div>
          </div>

          <div>
            <Label htmlFor="prod-img" className="mb-1">
              Foto do produto (URL ou upload para menu-images)
            </Label>
            <div className="flex gap-2">
              <Input
                id="prod-img"
                value={prodImageUrl}
                onChange={(e) => setProdImageUrl(e.target.value)}
                placeholder="https://... ou /images/..."
              />
              <label className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-zinc-200 bg-gray-50 px-3 text-xs font-medium text-gray-700 hover:bg-gray-100 cursor-pointer">
                {uploadingImage ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
                Upload
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleProductImageUpload}
                />
              </label>
            </div>
          </div>

          <div className="rounded-lg border border-black/10 bg-gray-50 p-3 text-[11px] text-gray-600">
            Para pizzas ou produtos com sabores divididos (meio a meio), defina
            a regra de cobrança (<strong>Média dos preços</strong> ou{" "}
            <strong>Maior preço</strong>) diretamente no grupo de adicionais.
          </div>

          {/* Ficha Técnica (Insumos Utilizados) */}
          <div className="rounded-xl border border-black/10 bg-gray-50/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Package className="h-4 w-4 text-gray-600" />
                <span className="text-xs font-semibold text-gray-800">
                  Insumos Utilizados (Ficha Técnica)
                </span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  if (quickInvOpen) {
                    setQuickInvOpen(false);
                  } else {
                    resetQuickInvForm();
                    setQuickInvOpen(true);
                  }
                }}
                className="h-8 px-2.5 text-[11px]"
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                Novo Insumo
              </Button>
            </div>

            {/* Seletor de insumo existente */}
            {inventoryItems.length > 0 ? (
              <div className="grid grid-cols-[1fr_auto] items-center gap-2">
                <select
                  aria-label="Selecionar insumo para vincular"
                  value={selectedInventoryToAdd}
                  onChange={(e) => setSelectedInventoryToAdd(e.target.value)}
                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs text-gray-800"
                >
                  {(() => {
                    const linkedIds = new Set(
                      prodRecipeDrafts.map((r) => r.inventory_item_id)
                    );
                    const available = inventoryItems.filter(
                      (it) => !linkedIds.has(it.id)
                    );
                    if (available.length === 0) {
                      return (
                        <option value="">
                          Todos os insumos já estão vinculados
                        </option>
                      );
                    }
                    return (
                      <>
                        {!selectedInventoryToAdd ||
                        linkedIds.has(selectedInventoryToAdd) ? (
                          <option value="">Selecione um insumo...</option>
                        ) : null}
                        {available.map((it) => (
                          <option key={it.id} value={it.id}>
                            {it.name} (
                            {it.unit_type === "UNIT"
                              ? "unidade"
                              : `porção ${it.portion_weight_grams ?? 0}g`}
                            )
                          </option>
                        ))}
                      </>
                    );
                  })()}
                </select>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={
                    !selectedInventoryToAdd ||
                    prodRecipeDrafts.some(
                      (r) => r.inventory_item_id === selectedInventoryToAdd
                    )
                  }
                  onClick={handleAddExistingInventoryToProduct}
                  className="h-9 px-3 text-xs"
                >
                  Adicionar
                </Button>
              </div>
            ) : (
              <p className="text-[11px] text-gray-500">
                Nenhum insumo cadastrado ainda. Clique em{" "}
                <strong>+ Novo Insumo</strong> acima ou gerencie em{" "}
                <Link
                  href="/admin/estoque"
                  className="font-semibold text-zinc-900 underline"
                >
                  Estoque
                </Link>
                .
              </p>
            )}

            {/* Sub-bloco rápido para criar novo insumo sem sair do produto */}
            {quickInvOpen ? (
              <div className="rounded-xl border border-zinc-300 bg-white p-4 space-y-3 shadow-xs">
                <div className="flex items-center justify-between border-b border-black/10 pb-2">
                  <p className="text-xs font-semibold text-gray-900">
                    Cadastro Rápido de Insumo
                  </p>
                  <button
                    type="button"
                    aria-label="Fechar cadastro rápido"
                    onClick={() => setQuickInvOpen(false)}
                    className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {quickInvError ? (
                  <div className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
                    {quickInvError}
                  </div>
                ) : null}

                <div>
                  <Label htmlFor="quick-inv-name" className="mb-1 block text-xs">
                    Nome do Insumo *
                  </Label>
                  <Input
                    id="quick-inv-name"
                    placeholder="Ex: Blend Bovino 150g, Pão Brioche"
                    value={quickInvName}
                    onChange={(e) => setQuickInvName(e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <Label
                      htmlFor="quick-inv-type"
                      className="mb-1 block text-xs"
                    >
                      Tipo de Controle
                    </Label>
                    <select
                      id="quick-inv-type"
                      value={quickInvUnitType}
                      onChange={(e) =>
                        setQuickInvUnitType(e.target.value as InventoryUnitType)
                      }
                      className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs"
                    >
                      <option value="UNIT">Unidade (un)</option>
                      <option value="WEIGHT_PORTION">Peso / Porção (g/kg)</option>
                    </select>
                  </div>

                  {quickInvUnitType === "WEIGHT_PORTION" ? (
                    <div>
                      <Label
                        htmlFor="quick-inv-portion"
                        className="mb-1 block text-xs"
                      >
                        Peso da Porção (g) *
                      </Label>
                      <Input
                        id="quick-inv-portion"
                        type="number"
                        step="0.01"
                        min="1"
                        value={quickInvPortionGrams}
                        onChange={(e) =>
                          setQuickInvPortionGrams(e.target.value)
                        }
                        className="h-9 text-xs"
                      />
                    </div>
                  ) : null}
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <Label
                      htmlFor="quick-inv-initial"
                      className="mb-1 block text-xs"
                    >
                      Saldo Inicial (opcional)
                    </Label>
                    <div className="grid grid-cols-[1fr_auto] items-center gap-1.5">
                      <Input
                        id="quick-inv-initial"
                        type="number"
                        step="0.001"
                        min="0"
                        value={quickInvInitialQty}
                        onChange={(e) => setQuickInvInitialQty(e.target.value)}
                        className="h-9 text-xs"
                      />
                      {quickInvUnitType === "WEIGHT_PORTION" ? (
                        <select
                          aria-label="Unidade do saldo inicial"
                          value={quickInvInputUnit}
                          onChange={(e) =>
                            setQuickInvInputUnit(
                              e.target.value as InventoryMovementInputUnit
                            )
                          }
                          className="h-9 rounded-lg border border-zinc-200 bg-white px-2 text-xs"
                        >
                          <option value="KG">kg</option>
                          <option value="G">g</option>
                          <option value="PORTION">porções</option>
                        </select>
                      ) : (
                        <span className="flex h-9 items-center rounded-lg border border-zinc-200 bg-gray-50 px-2.5 text-[11px] text-gray-600">
                          un
                        </span>
                      )}
                    </div>
                  </div>

                  <div>
                    <Label
                      htmlFor="quick-inv-min"
                      className="mb-1 block text-xs"
                    >
                      Mínimo p/ Alerta (
                      {quickInvUnitType === "UNIT" ? "un" : "g"})
                    </Label>
                    <Input
                      id="quick-inv-min"
                      type="number"
                      step="0.01"
                      min="0"
                      value={quickInvMinQty}
                      onChange={(e) => setQuickInvMinQty(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setQuickInvOpen(false)}
                    className="h-8 text-xs"
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={quickInvSaving}
                    onClick={handleQuickCreateInventory}
                    className="h-8 text-xs"
                  >
                    {quickInvSaving ? "Salvando..." : "Salvar e Vincular"}
                  </Button>
                </div>
              </div>
            ) : null}

            {/* Lista de insumos vinculados */}
            {prodRecipeDrafts.length === 0 ? (
              <p className="text-[11px] text-amber-700">
                Este produto ainda não possui insumos vinculados na ficha
                técnica.
              </p>
            ) : (
              <div className="space-y-2">
                {prodRecipeDrafts.map((row, idx) => {
                  const inv = inventoryItems.find(
                    (it) => it.id === row.inventory_item_id
                  );
                  const unitHint =
                    inv?.unit_type === "WEIGHT_PORTION"
                      ? `porções (${inv.portion_weight_grams ?? 0}g)`
                      : "unidades";

                  return (
                    <div
                      key={`${idx}-${row.inventory_item_id}`}
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-black/10 bg-white p-2"
                    >
                      <select
                        value={row.inventory_item_id}
                        onChange={(e) =>
                          setProdRecipeDrafts((prev) =>
                            prev.map((r, i) =>
                              i === idx
                                ? { ...r, inventory_item_id: e.target.value }
                                : r
                            )
                          )
                        }
                        className="h-9 flex-1 min-w-[160px] rounded-md border border-zinc-200 bg-white px-2 text-xs"
                      >
                        {inventoryItems.map((it) => (
                          <option key={it.id} value={it.id}>
                            {it.name} (
                            {it.unit_type === "UNIT"
                              ? "un"
                              : `porção ${it.portion_weight_grams ?? 0}g`}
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
                            setProdRecipeDrafts((prev) =>
                              prev.map((r, i) =>
                                i === idx
                                  ? { ...r, quantity_consumed: e.target.value }
                                  : r
                              )
                            )
                          }
                          className="h-9 w-20 text-xs"
                        />
                        <span className="text-[11px] text-gray-500 whitespace-nowrap">
                          {unitHint}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label="Remover insumo"
                        onClick={() =>
                          setProdRecipeDrafts((prev) =>
                            prev.filter((_, i) => i !== idx)
                          )
                        }
                        className="rounded p-1.5 text-rose-500 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {!isAttendant && editingProd ? (
            <div className="rounded-xl border border-black/10 bg-gray-50/70 p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-gray-800">
                    Grupos de Adicionais
                  </p>
                  <p className="text-[11px] text-gray-500">
                    {
                      addonGroups.filter((g) => g.product_id === editingProd.id)
                        .length
                    }{" "}
                    grupo(s) vinculado(s) a este produto.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setImportTargetProduct(editingProd)}
                  >
                    <Download className="h-3.5 w-3.5" />
                    Importar grupos de outro produto
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setProdModalOpen(false);
                      setAddonProduct(editingProd);
                    }}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    Gerenciar adicionais
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
          </div>

          <div className="flex shrink-0 items-center justify-end gap-3 border-t border-black/10 bg-gray-50/70 px-6 py-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => setProdModalOpen(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={saving || uploadingImage}>
              {saving ? "Salvando..." : "Salvar Produto"}
            </Button>
          </div>
        </form>
      </BottomSheetModal>
        </>
      ) : null}

      {/* Addon Groups & Items Modal */}
      <BottomSheetModal
        open={Boolean(addonProduct)}
        onOpenChange={(open) => {
          if (!open) setAddonProduct(null);
        }}
        title={
          addonProduct ? `Adicionais: ${addonProduct.name}` : "Adicionais"
        }
      >
        {addonProduct ? (
          <div className="max-h-[82dvh] overflow-y-auto space-y-4 p-5">
            <div className="flex flex-wrap items-start justify-between gap-2 pr-8">
              <div>
                <h3 className="text-base font-semibold text-gray-900">
                  Adicionais — {addonProduct.name}
                </h3>
                <p className="text-xs text-gray-500">
                  Configure grupos obrigatórios ou opcionais e suas opções.
                </p>
              </div>
              {!isAttendant ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setImportTargetProduct(addonProduct)}
                >
                  <Download className="h-3.5 w-3.5" />
                  Importar de outro produto
                </Button>
              ) : null}
            </div>

            {feedbackMessage ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                <span>{feedbackMessage}</span>
                <button
                  type="button"
                  aria-label="Fechar aviso"
                  onClick={() => setFeedbackMessage(null)}
                  className="rounded p-0.5 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : null}

            <form
              onSubmit={createAddonGroup}
              className="rounded-lg border border-black/10 bg-gray-50 p-3 space-y-2"
            >
              <p className="text-xs font-semibold text-gray-700">
                Novo Grupo de Adicionais
              </p>
              <Input
                required
                placeholder="Ex: Ponto da Carne, Adicionais..."
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
              />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label className="mb-0.5">Mínimo (min_select)</Label>
                  <Input
                    type="number"
                    min="0"
                    value={newGroupMin}
                    onChange={(e) => setNewGroupMin(e.target.value)}
                  />
                </div>
                <div>
                  <Label className="mb-0.5">Máximo (max_select)</Label>
                  <Input
                    type="number"
                    min="1"
                    value={newGroupMax}
                    onChange={(e) => setNewGroupMax(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <Label className="mb-0.5">Regra de Cobrança</Label>
                <select
                  value={newGroupPricingRule}
                  onChange={(e) =>
                    setNewGroupPricingRule(e.target.value as AddonGroupPricingRule)
                  }
                  className="h-9 w-full rounded-md border border-black/15 bg-white px-2.5 text-xs text-gray-700"
                >
                  <option value="SUM">
                    Somar preços (padrão — adicionais e combos)
                  </option>
                  <option value="AVERAGE">
                    Média dos preços (ex.: pizza meio a meio pela média)
                  </option>
                  <option value="HIGHEST">
                    Maior preço (ex.: pizza meio a meio pelo sabor mais caro)
                  </option>
                </select>
              </div>
              <Button type="submit" size="sm" disabled={saving} className="w-full">
                Adicionar Grupo
              </Button>
            </form>

            <div className="space-y-3">
              {addonGroups
                .filter((g) => g.product_id === addonProduct.id)
                .map((group) => {
                  const items = addonItems.filter(
                    (i) => i.group_id === group.id
                  );
                  const groupRule = normalizeAddonGroupPricingRule(
                    group.pricing_rule
                  );
                  const draft = newItemDrafts[group.id] ?? {
                    name: "",
                    price: "0",
                    description: "",
                    isFeatured: false,
                    linkedProductId: "",
                    externalCode: "",
                  };

                  return (
                    <div
                      key={group.id}
                      className="rounded-lg border border-black/10 bg-white p-3 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-sm font-semibold text-gray-800">
                              {group.name}
                            </p>
                            {groupRule === "AVERAGE" ? (
                              <Badge
                                variant="neutral"
                                className="bg-amber-100 text-amber-800 text-[10px]"
                              >
                                Média dos preços
                              </Badge>
                            ) : groupRule === "HIGHEST" ? (
                              <Badge
                                variant="neutral"
                                className="bg-amber-100 text-amber-800 text-[10px]"
                              >
                                Maior preço
                              </Badge>
                            ) : null}
                          </div>
                          <p className="text-[11px] text-gray-500">
                            min: {group.min_select} • max: {group.max_select}
                          </p>
                          {!isAttendant ? (
                            <select
                              aria-label={`Regra de cobrança de ${group.name}`}
                              value={groupRule}
                              onChange={(e) =>
                                updateAddonGroupPricingRule(
                                  group.id,
                                  e.target.value as AddonGroupPricingRule
                                )
                              }
                              className="h-7 rounded border border-black/10 bg-gray-50 px-2 text-[11px] text-gray-700"
                            >
                              <option value="SUM">
                                Regra: Somar preços (padrão)
                              </option>
                              <option value="AVERAGE">
                                Regra: Média dos preços
                              </option>
                              <option value="HIGHEST">
                                Regra: Maior preço
                              </option>
                            </select>
                          ) : null}
                        </div>
                        {!isAttendant ? (
                          <div className="flex shrink-0 items-center gap-3">
                            <button
                              type="button"
                              onClick={() => setApplyGroupTarget(group)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-zinc-700 hover:text-zinc-900 hover:underline cursor-pointer"
                            >
                              <CopyPlus className="h-3.5 w-3.5" />
                              Aplicar em outros produtos
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteAddonGroup(group.id)}
                              className="text-rose-600 hover:underline text-xs cursor-pointer"
                            >
                              Excluir grupo
                            </button>
                          </div>
                        ) : null}
                      </div>

                      <div className="divide-y divide-gray-100">
                        {items.map((item) => {
                          const linkedProduct = item.linked_product_id
                            ? products.find((p) => p.id === item.linked_product_id)
                            : null;

                          return (
                            <div
                              key={item.id}
                              className="flex flex-col gap-1.5 py-2 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <span
                                    className={
                                      item.available
                                        ? "text-gray-800"
                                        : "text-gray-400 line-through"
                                    }
                                  >
                                    {item.name} ({formatBRL(item.price)})
                                  </span>
                                  {item.is_featured ? (
                                    <span className="ml-1.5 inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-800">
                                      MAIS PEDIDO
                                    </span>
                                  ) : null}
                                  {linkedProduct ? (
                                    <span className="ml-1.5 inline-flex items-center rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600">
                                      Vínculo: {linkedProduct.name}
                                    </span>
                                  ) : null}
                                  {!isAttendant ? (
                                    item.in_stock === false ? (
                                      <span className="ml-1.5 inline-flex items-center rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                                        Esgotado — oculto no menu
                                        {item.stock_source_label
                                          ? ` (${item.stock_source_label})`
                                          : ""}
                                      </span>
                                    ) : item.has_stock_tracking ? (
                                      <span className="ml-1.5 inline-flex items-center rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                                        Estoque: {item.available_units ?? 0} un
                                        {item.stock_source_label
                                          ? ` (${item.stock_source_label})`
                                          : ""}
                                      </span>
                                    ) : (
                                      <span className="ml-1.5 inline-flex items-center rounded bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-500">
                                        Sem vínculo de estoque
                                      </span>
                                    )
                                  ) : null}
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => toggleAddonItemAvailable(item)}
                                    className="text-[11px] font-medium text-blue-600 cursor-pointer"
                                  >
                                    {item.available ? "Pausar" : "Ativar"}
                                  </button>
                                  {!isAttendant ? (
                                    <button
                                      type="button"
                                      onClick={() => deleteAddonItem(item.id)}
                                      className="text-rose-500 cursor-pointer"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  ) : null}
                                </div>
                              </div>
                              {item.description && isAttendant ? (
                                <p className="text-[11px] text-gray-500">
                                  {item.description}
                                </p>
                              ) : null}
                              {!isAttendant ? (
                                <div className="space-y-1.5">
                                  <div className="flex items-center gap-2">
                                    <Input
                                      aria-label={`Descrição / Ingredientes de ${item.name}`}
                                      placeholder="Descrição / ingredientes do sabor (opcional)"
                                      value={
                                        addonDescDrafts[item.id] ??
                                        item.description ??
                                        ""
                                      }
                                      onChange={(e) =>
                                        setAddonDescDrafts((prev) => ({
                                          ...prev,
                                          [item.id]: e.target.value,
                                        }))
                                      }
                                      onBlur={(e) =>
                                        updateAddonItemDescription(
                                          item,
                                          e.target.value
                                        )
                                      }
                                      className="h-7 flex-1 text-[11px]"
                                    />
                                    <label className="flex shrink-0 items-center gap-1 text-[11px] text-gray-600 cursor-pointer whitespace-nowrap">
                                      <input
                                        type="checkbox"
                                        checked={Boolean(item.is_featured)}
                                        onChange={() =>
                                          toggleAddonItemFeatured(item)
                                        }
                                      />
                                      Mais pedido
                                    </label>
                                  </div>
                                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[1fr_140px]">
                                  <select
                                    aria-label={`Vincular ${item.name} a produto do cardápio`}
                                    value={item.linked_product_id ?? ""}
                                    onChange={(e) =>
                                      updateAddonItemLinkedProduct(
                                        item.id,
                                        e.target.value || null
                                      )
                                    }
                                    className="h-7 w-full rounded border border-black/10 bg-gray-50 px-2 text-[11px] text-gray-600"
                                  >
                                    <option value="">
                                      Sem vínculo com produto (pausa independente)
                                    </option>
                                    {products
                                      .filter((p) => p.id !== addonProduct.id)
                                      .map((p) => (
                                        <option key={p.id} value={p.id}>
                                          Vincular a: {p.name}
                                        </option>
                                      ))}
                                  </select>
                                  <Input
                                    aria-label={`Código Externo / SKU de ${item.name}`}
                                    placeholder="SKU iFood/99Food"
                                    value={
                                      addonSkuDrafts[item.id] ??
                                      item.external_code ??
                                      ""
                                    }
                                    onChange={(e) =>
                                      setAddonSkuDrafts((prev) => ({
                                        ...prev,
                                        [item.id]: e.target.value,
                                      }))
                                    }
                                    onBlur={(e) =>
                                      updateAddonItemExternalCode(
                                        item,
                                        e.target.value
                                      )
                                    }
                                    className="h-7 text-[11px]"
                                  />
                                  </div>
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>

                      <div className="space-y-1.5 pt-1">
                        <div className="flex gap-1.5">
                          <Input
                            placeholder="Nova opção"
                            value={draft.name}
                            onChange={(e) =>
                              setNewItemDrafts((prev) => ({
                                ...prev,
                                [group.id]: { ...draft, name: e.target.value },
                              }))
                            }
                            className="min-h-[36px] text-xs"
                          />
                          <Input
                            type="number"
                            step="0.01"
                            placeholder="R$"
                            value={draft.price}
                            onChange={(e) =>
                              setNewItemDrafts((prev) => ({
                                ...prev,
                                [group.id]: { ...draft, price: e.target.value },
                              }))
                            }
                            className="min-h-[36px] w-24 text-xs"
                          />
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => createAddonItem(group.id)}
                          >
                            +
                          </Button>
                        </div>
                        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
                          <Input
                            placeholder="Descrição / ingredientes (opcional)"
                            value={draft.description}
                            onChange={(e) =>
                              setNewItemDrafts((prev) => ({
                                ...prev,
                                [group.id]: {
                                  ...draft,
                                  description: e.target.value,
                                },
                              }))
                            }
                            className="h-8 flex-1 text-[11px]"
                          />
                          <label className="flex shrink-0 items-center gap-1.5 text-[11px] font-medium text-gray-700 cursor-pointer whitespace-nowrap">
                            <input
                              type="checkbox"
                              checked={draft.isFeatured}
                              onChange={(e) =>
                                setNewItemDrafts((prev) => ({
                                  ...prev,
                                  [group.id]: {
                                    ...draft,
                                    isFeatured: e.target.checked,
                                  },
                                }))
                              }
                            />
                            Mais pedido
                          </label>
                        </div>
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          <select
                            aria-label="Vincular nova opção a produto do cardápio"
                            value={draft.linkedProductId}
                            onChange={(e) =>
                              setNewItemDrafts((prev) => ({
                                ...prev,
                                [group.id]: {
                                  ...draft,
                                  linkedProductId: e.target.value,
                                },
                              }))
                            }
                            className="h-8 w-full rounded-md border border-black/15 bg-white px-2 text-[11px] text-gray-700"
                          >
                            <option value="">
                              Vincular a produto (pausa e estoque)
                            </option>
                            {products
                              .filter((p) => p.id !== addonProduct.id)
                              .map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                </option>
                              ))}
                          </select>
                          {!isAttendant ? (
                            <Input
                              aria-label="Código Externo / SKU da nova opção"
                              placeholder="Código Externo / SKU (opcional)"
                              value={draft.externalCode}
                              onChange={(e) =>
                                setNewItemDrafts((prev) => ({
                                  ...prev,
                                  [group.id]: {
                                    ...draft,
                                    externalCode: e.target.value,
                                  },
                                }))
                              }
                              className="h-8 text-[11px]"
                            />
                          ) : null}
                        </div>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        ) : null}
      </BottomSheetModal>
      <ApplyAddonGroupModal
        open={Boolean(applyGroupTarget)}
        onOpenChange={(open) => {
          if (!open) setApplyGroupTarget(null);
        }}
        sourceGroup={applyGroupTarget}
        sourceProduct={addonProduct}
        sourceItemsCount={
          applyGroupTarget
            ? addonItems.filter((i) => i.group_id === applyGroupTarget.id)
                .length
            : 0
        }
        categories={categories}
        products={products}
        addonGroups={addonGroups}
        onApplied={async (summary: ApplyAddonGroupSummary) => {
          const parts: string[] = [];
          if (summary.createdCount > 0) {
            parts.push(
              `aplicado em ${summary.createdCount} produto${summary.createdCount === 1 ? "" : "s"}`
            );
          }
          if (summary.updatedCount > 0) {
            parts.push(
              `substituído em ${summary.updatedCount} produto${summary.updatedCount === 1 ? "" : "s"}`
            );
          }
          if (summary.skippedCount > 0) {
            parts.push(
              `${summary.skippedCount} pulado${summary.skippedCount === 1 ? "" : "s"} porque já possuíam o grupo`
            );
          }
          setFeedbackMessage(
            `Grupo "${summary.sourceGroupName}": ${parts.join(", ")}.`
          );
          await loadMenu();
        }}
      />
      <ImportAddonGroupsModal
        open={Boolean(importTargetProduct)}
        onOpenChange={(open) => {
          if (!open) setImportTargetProduct(null);
        }}
        targetProduct={importTargetProduct}
        categories={categories}
        products={products}
        addonGroups={addonGroups}
        addonItems={addonItems}
        onImported={async (message) => {
          setFeedbackMessage(message);
          await loadMenu();
        }}
      />
      <NightlyOfferModal
        open={nightlyOfferModalOpen}
        onOpenChange={setNightlyOfferModalOpen}
        products={products}
        currentOffer={nightlyOffer}
        onSaved={(nextOffer) => {
          setNightlyOffer(nextOffer);
          setFeedbackMessage("Oferta da Noite atualizada com sucesso!");
        }}
      />
      <MenuQrModal open={qrModalOpen} onOpenChange={setQrModalOpen} />
    </div>
  );
}
