"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  Edit2,
  Layers,
  Loader2,
  Package,
  Plus,
  QrCode,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { MenuQrModal } from "@/components/admin/menu-qr-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BottomSheetModal } from "@/components/ui/modal-sheet";
import { Textarea } from "@/components/ui/textarea";
import { formatBRL } from "@/lib/utils/currency";
import type {
  AddonGroup,
  AddonItem,
  Category,
  FractionalPricingRule,
  InventoryItem,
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
  const [inventoryItems, setInventoryItems] = React.useState<InventoryItem[]>([]);
  const [productRecipes, setProductRecipes] = React.useState<
    ProductInventoryRecipe[]
  >([]);
  const [selectedCategoryId, setSelectedCategoryId] = React.useState<string>("ALL");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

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
  const [prodFractional, setProdFractional] = React.useState(false);
  const [prodFractionalRule, setProdFractionalRule] =
    React.useState<FractionalPricingRule>("HIGHEST");
  const [prodAvailable, setProdAvailable] = React.useState(true);
  const [uploadingImage, setUploadingImage] = React.useState(false);
  const [prodRecipeDrafts, setProdRecipeDrafts] = React.useState<
    Array<{ inventory_item_id: string; quantity_consumed: string }>
  >([]);

  // Addon manager modal state
  const [qrModalOpen, setQrModalOpen] = React.useState(false);
  const [addonProduct, setAddonProduct] = React.useState<Product | null>(null);
  const [newGroupName, setNewGroupName] = React.useState("");
  const [newGroupMin, setNewGroupMin] = React.useState("0");
  const [newGroupMax, setNewGroupMax] = React.useState("1");
  const [newItemDrafts, setNewItemDrafts] = React.useState<
    Record<string, { name: string; price: string; linkedProductId: string }>
  >({});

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
    } finally {
      setSaving(false);
    }
  };

  const deleteCategory = async (id: string) => {
    setError(null);
    const res = await fetch(`/api/admin/categories/${id}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setError(body.error ?? "Erro ao excluir categoria.");
      return;
    }
    await loadMenu();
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
    setProdFractional(false);
    setProdFractionalRule("HIGHEST");
    setProdAvailable(true);
    setProdRecipeDrafts([]);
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
    setProdFractional(prod.allow_fractional);
    setProdFractionalRule(prod.fractional_pricing_rule ?? "HIGHEST");
    setProdAvailable(prod.available);
    setProdRecipeDrafts(
      productRecipes
        .filter((r) => r.product_id === prod.id)
        .map((r) => ({
          inventory_item_id: r.inventory_item_id,
          quantity_consumed: String(r.quantity_consumed),
        }))
    );
    setProdModalOpen(true);
  };

  const handleProductImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingImage(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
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
    setSaving(true);
    setError(null);
    try {
      const payload = {
        category_id: prodCategoryId,
        name: prodName.trim(),
        description: prodDesc.trim(),
        base_price: Number(prodPrice.replace(",", ".")),
        image_url: prodImageUrl.trim(),
        is_featured: prodFeatured,
        allow_fractional: prodFractional,
        fractional_pricing_rule: prodFractional ? prodFractionalRule : null,
        available: prodAvailable,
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
    } finally {
      setSaving(false);
    }
  };

  const toggleProductAvailable = async (prod: Product) => {
    setError(null);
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
  };

  const deleteProduct = async (id: string) => {
    const res = await fetch(`/api/admin/products/${id}`, { method: "DELETE" });
    if (res.ok) {
      await loadMenu();
    }
  };

  const createAddonGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addonProduct) return;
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
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(body.error ?? "Erro ao criar grupo.");
        return;
      }
      setNewGroupName("");
      await loadMenu();
    } finally {
      setSaving(false);
    }
  };

  const deleteAddonGroup = async (groupId: string) => {
    await fetch(`/api/admin/addon-groups/${groupId}`, { method: "DELETE" });
    await loadMenu();
  };

  const createAddonItem = async (groupId: string) => {
    const draft = newItemDrafts[groupId];
    if (!draft || !draft.name.trim()) return;
    setError(null);
    const res = await fetch("/api/admin/addon-items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        group_id: groupId,
        name: draft.name.trim(),
        price: Number((draft.price || "0").replace(",", ".")) || 0,
        available: true,
        linked_product_id: draft.linkedProductId || null,
      }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setError(body.error ?? "Erro ao criar opção.");
      return;
    }
    setNewItemDrafts((prev) => ({
      ...prev,
      [groupId]: { name: "", price: "0", linkedProductId: "" },
    }));
    await loadMenu();
  };

  const updateAddonItemLinkedProduct = async (
    itemId: string,
    linkedProductId: string | null
  ) => {
    setError(null);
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
  };

  const toggleAddonItemAvailable = async (item: AddonItem) => {
    setError(null);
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
  };

  const deleteAddonItem = async (itemId: string) => {
    await fetch(`/api/admin/addon-items/${itemId}`, { method: "DELETE" });
    await loadMenu();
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
            const recipeCount = productRecipes.filter(
              (r) => r.product_id === prod.id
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
                      <p className="text-sm font-semibold text-gray-900">
                        {prod.name}
                      </p>
                      <p className="text-[11px] text-gray-500">
                        {categoryNameMap.get(prod.category_id) ?? "Sem categoria"}{" "}
                        • {formatBRL(prod.base_price)}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <Badge variant={prod.available ? "success" : "danger"}>
                        {prod.available ? "Disponível" : "Esgotado"}
                      </Badge>
                      {!isAttendant ? (
                        <Badge
                          variant={recipeCount > 0 ? "soft" : "secondary"}
                          className={
                            recipeCount > 0
                              ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                              : "bg-amber-50 text-amber-800 border-amber-200"
                          }
                        >
                          {recipeCount > 0
                            ? `${recipeCount} ${recipeCount === 1 ? "insumo" : "insumos"}`
                            : "Sem insumos"}
                        </Badge>
                      ) : null}
                    </div>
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

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="prod-price" className="mb-1">
                Preço Base (R$) *
              </Label>
              <Input
                id="prod-price"
                type="number"
                step="0.01"
                required
                value={prodPrice}
                onChange={(e) => setProdPrice(e.target.value)}
              />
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

          <div className="rounded-lg bg-gray-50 p-3 space-y-2">
            <label className="flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer">
              <input
                type="checkbox"
                checked={prodFractional}
                onChange={(e) => setProdFractional(e.target.checked)}
              />
              Permitir produto fracionado (meio-a-meio)
            </label>
            {prodFractional ? (
              <select
                value={prodFractionalRule}
                onChange={(e) =>
                  setProdFractionalRule(e.target.value as FractionalPricingRule)
                }
                className="h-9 w-full rounded-md border border-black/12 bg-white px-2 text-xs"
              >
                <option value="HIGHEST">Cobrar pelo maior valor</option>
                <option value="AVERAGE">Cobrar pela média proporcional</option>
              </select>
            ) : null}
          </div>

          {/* Ficha Técnica (Insumos Utilizados) */}
          <div className="rounded-xl border border-black/10 bg-gray-50/70 p-3.5 space-y-2.5">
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
                disabled={inventoryItems.length === 0}
                onClick={() =>
                  setProdRecipeDrafts((prev) => [
                    ...prev,
                    {
                      inventory_item_id: inventoryItems[0]?.id ?? "",
                      quantity_consumed: "1",
                    },
                  ])
                }
                className="h-7 px-2 text-[11px]"
              >
                <Plus className="mr-1 h-3 w-3" />
                Adicionar Insumo
              </Button>
            </div>

            {inventoryItems.length === 0 ? (
              <p className="text-[11px] text-gray-500">
                Nenhum insumo cadastrado ainda. Cadastre ou gere automaticamente
                em{" "}
                <Link
                  href="/admin/estoque"
                  className="font-semibold text-zinc-900 underline"
                >
                  Estoque
                </Link>
                .
              </p>
            ) : prodRecipeDrafts.length === 0 ? (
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
                      : "un";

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
            <div className="pr-8">
              <h3 className="text-base font-semibold text-gray-900">
                Adicionais — {addonProduct.name}
              </h3>
              <p className="text-xs text-gray-500">
                Configure grupos obrigatórios ou opcionais e suas opções.
              </p>
            </div>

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
                  const draft = newItemDrafts[group.id] ?? {
                    name: "",
                    price: "0",
                    linkedProductId: "",
                  };

                  return (
                    <div
                      key={group.id}
                      className="rounded-lg border border-black/10 bg-white p-3 space-y-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-sm font-semibold text-gray-800">
                            {group.name}
                          </p>
                          <p className="text-[11px] text-gray-500">
                            min: {group.min_select} • max: {group.max_select}
                          </p>
                        </div>
                        {!isAttendant ? (
                          <button
                            type="button"
                            onClick={() => deleteAddonGroup(group.id)}
                            className="text-rose-600 hover:underline text-xs cursor-pointer"
                          >
                            Excluir grupo
                          </button>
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
                                  {linkedProduct ? (
                                    <span className="ml-1.5 inline-flex items-center rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600">
                                      Vínculo: {linkedProduct.name}
                                    </span>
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
                              {!isAttendant ? (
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
                            Vincular a produto do cardápio (opcional — pausa automática e estoque)
                          </option>
                          {products
                            .filter((p) => p.id !== addonProduct.id)
                            .map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                        </select>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        ) : null}
      </BottomSheetModal>
      <MenuQrModal open={qrModalOpen} onOpenChange={setQrModalOpen} />
    </div>
  );
}
