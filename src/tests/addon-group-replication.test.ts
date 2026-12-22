import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyAddonGroupToProductsService,
  normalizeGroupNameKey,
  type AddonGroupReplicationRepository,
  type SourceAddonGroupSnapshot,
  type TargetProductGroupRow,
} from "@/lib/domain/addon-group-replication";
import type {
  AddonGroup,
  AddonInventoryRecipe,
  AddonItem,
} from "@/types/database";

const mockRequireAdminApi = vi.fn();
const mockRevalidatePath = vi.fn();
const mockGetSourceGroupSnapshot = vi.fn();
const mockGetExistingProductIds = vi.fn();
const mockGetTargetProductGroups = vi.fn();
const mockDeleteAddonGroups = vi.fn();
const mockCloneGroupToProduct = vi.fn();

vi.mock("@/lib/auth/server-admin", () => ({
  requireAdminApi: () => mockRequireAdminApi(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
}));

vi.mock("@/lib/domain/addon-group-replication", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/lib/domain/addon-group-replication")
    >();
  return {
    ...actual,
    SupabaseAddonGroupReplicationRepository: class {
      getSourceGroupSnapshot(id: string) {
        return mockGetSourceGroupSnapshot(id);
      }
      getExistingProductIds(ids: string[]) {
        return mockGetExistingProductIds(ids);
      }
      getTargetProductGroups(ids: string[]) {
        return mockGetTargetProductGroups(ids);
      }
      deleteAddonGroups(ids: string[]) {
        return mockDeleteAddonGroups(ids);
      }
      cloneGroupToProduct(params: {
        targetProductId: string;
        sortOrder: number;
        snapshot: SourceAddonGroupSnapshot;
      }) {
        return mockCloneGroupToProduct(params);
      }
    },
  };
});

import { POST as applyAddonGroupRoute } from "@/app/api/admin/addon-groups/[id]/apply/route";

const SRC_GROUP_ID = "11111111-1111-4111-8111-111111111111";
const SRC_PRODUCT_ID = "22222222-2222-4222-8222-222222222222";
const TARGET_A_ID = "33333333-3333-4333-8333-333333333333";
const TARGET_B_ID = "44444444-4444-4444-8444-444444444444";
const TARGET_C_ID = "55555555-5555-4555-8555-555555555555";
const ITEM_1_ID = "66666666-6666-4666-8666-666666666666";
const ITEM_2_ID = "77777777-7777-4777-8777-777777777777";
const INV_BACON_ID = "88888888-8888-4888-8888-888888888888";
const INV_COCA_ID = "99999999-9999-4999-8999-999999999999";

function createInMemoryRepo(seed?: {
  groups?: AddonGroup[];
  items?: AddonItem[];
  recipes?: AddonInventoryRecipe[];
  productIds?: string[];
}) {
  let seq = 1;
  const groups: AddonGroup[] = [...(seed?.groups ?? [])];
  const items: AddonItem[] = [...(seed?.items ?? [])];
  const recipes: AddonInventoryRecipe[] = [...(seed?.recipes ?? [])];
  const productIds = new Set<string>(seed?.productIds ?? []);
  const deletedGroupIds: string[] = [];

  const repo: AddonGroupReplicationRepository = {
    async getSourceGroupSnapshot(groupId) {
      const group = groups.find((g) => g.id === groupId);
      if (!group) return null;
      const groupItems = items.filter((i) => i.group_id === groupId);
      const itemIdSet = new Set(groupItems.map((i) => i.id));
      const groupRecipes = recipes.filter((r) => itemIdSet.has(r.addon_item_id));
      return { group, items: groupItems, recipes: groupRecipes };
    },
    async getExistingProductIds(ids) {
      return ids.filter((id) => productIds.has(id));
    },
    async getTargetProductGroups(ids): Promise<TargetProductGroupRow[]> {
      const set = new Set(ids);
      return groups
        .filter((g) => set.has(g.product_id))
        .map((g) => ({
          id: g.id,
          product_id: g.product_id,
          name: g.name,
          sort_order: g.sort_order,
        }));
    },
    async deleteAddonGroups(ids) {
      const idSet = new Set(ids);
      deletedGroupIds.push(...ids);
      const removedItemIds = new Set(
        items.filter((i) => idSet.has(i.group_id)).map((i) => i.id)
      );
      for (let i = groups.length - 1; i >= 0; i -= 1) {
        if (idSet.has(groups[i]!.id)) groups.splice(i, 1);
      }
      for (let i = items.length - 1; i >= 0; i -= 1) {
        if (idSet.has(items[i]!.group_id)) items.splice(i, 1);
      }
      for (let i = recipes.length - 1; i >= 0; i -= 1) {
        if (removedItemIds.has(recipes[i]!.addon_item_id)) {
          recipes.splice(i, 1);
        }
      }
    },
    async cloneGroupToProduct({ targetProductId, sortOrder, snapshot }) {
      const newGroupId = `cloned-group-${seq++}`;
      groups.push({
        id: newGroupId,
        product_id: targetProductId,
        name: snapshot.group.name,
        min_select: snapshot.group.min_select,
        max_select: snapshot.group.max_select,
        sort_order: sortOrder,
      });

      const itemIdMap = new Map<string, string>();
      for (const item of snapshot.items) {
        const newItemId = `cloned-item-${seq++}`;
        itemIdMap.set(item.id, newItemId);
        items.push({
          id: newItemId,
          group_id: newGroupId,
          name: item.name,
          price: item.price,
          available: item.available,
          external_code: item.external_code ?? null,
          linked_product_id:
            item.linked_product_id && item.linked_product_id !== targetProductId
              ? item.linked_product_id
              : null,
        });
      }

      for (const recipe of snapshot.recipes) {
        const newItemId = itemIdMap.get(recipe.addon_item_id);
        if (!newItemId) continue;
        recipes.push({
          id: `cloned-recipe-${seq++}`,
          addon_item_id: newItemId,
          inventory_item_id: recipe.inventory_item_id,
          quantity_consumed: recipe.quantity_consumed,
        });
      }

      return newGroupId;
    },
  };

  return { repo, groups, items, recipes, deletedGroupIds };
}

function makeSourceSeed() {
  const sourceGroup: AddonGroup = {
    id: SRC_GROUP_ID,
    product_id: SRC_PRODUCT_ID,
    name: "Escolha 2 Refrigerantes",
    min_select: 2,
    max_select: 2,
    sort_order: 3,
  };
  const sourceItems: AddonItem[] = [
    {
      id: ITEM_1_ID,
      group_id: SRC_GROUP_ID,
      name: "Coca-Cola Lata",
      price: 6,
      available: true,
      external_code: "SKU-COCA-350",
      linked_product_id: TARGET_B_ID,
    },
    {
      id: ITEM_2_ID,
      group_id: SRC_GROUP_ID,
      name: "Bacon Extra",
      price: 5.5,
      available: false,
      external_code: "SKU-BACON",
      linked_product_id: null,
    },
  ];
  const sourceRecipes: AddonInventoryRecipe[] = [
    {
      id: "rec-1",
      addon_item_id: ITEM_1_ID,
      inventory_item_id: INV_COCA_ID,
      quantity_consumed: 1,
    },
    {
      id: "rec-2",
      addon_item_id: ITEM_2_ID,
      inventory_item_id: INV_BACON_ID,
      quantity_consumed: 2,
    },
  ];
  return { sourceGroup, sourceItems, sourceRecipes };
}

describe("applyAddonGroupToProductsService (Cenário B — 1:N replication)", () => {
  it("normalizes group name keys ignoring case and repeated spaces", () => {
    expect(normalizeGroupNameKey("  Adicionais   Extras ")).toBe(
      "adicionais extras"
    );
  });

  it("clones group, items (preserving min/max, prices, SKU, link) and recipes to multiple products", async () => {
    const { sourceGroup, sourceItems, sourceRecipes } = makeSourceSeed();
    const store = createInMemoryRepo({
      groups: [sourceGroup],
      items: sourceItems,
      recipes: sourceRecipes,
      productIds: [SRC_PRODUCT_ID, TARGET_A_ID, TARGET_B_ID],
    });

    const result = await applyAddonGroupToProductsService(
      SRC_GROUP_ID,
      {
        targetProductIds: [TARGET_A_ID, TARGET_B_ID, SRC_PRODUCT_ID],
      },
      store.repo
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.appliedCount).toBe(2);
    expect(result.data.createdCount).toBe(2);
    expect(result.data.updatedCount).toBe(0);
    expect(result.data.skippedCount).toBe(0);
    expect(result.data.createdGroupIds).toHaveLength(2);

    const groupOnA = store.groups.find((g) => g.product_id === TARGET_A_ID);
    const groupOnB = store.groups.find((g) => g.product_id === TARGET_B_ID);
    expect(groupOnA).toMatchObject({
      name: "Escolha 2 Refrigerantes",
      min_select: 2,
      max_select: 2,
      sort_order: 3,
    });
    expect(groupOnB).toBeDefined();

    const itemsOnA = store.items.filter((i) => i.group_id === groupOnA!.id);
    expect(itemsOnA).toHaveLength(2);
    const cocaOnA = itemsOnA.find((i) => i.name === "Coca-Cola Lata");
    expect(cocaOnA).toMatchObject({
      price: 6,
      available: true,
      external_code: "SKU-COCA-350",
      linked_product_id: TARGET_B_ID,
    });
    const baconOnA = itemsOnA.find((i) => i.name === "Bacon Extra");
    expect(baconOnA).toMatchObject({
      price: 5.5,
      available: false,
      external_code: "SKU-BACON",
      linked_product_id: null,
    });

    // Self-link protection on TARGET_B_ID
    const itemsOnB = store.items.filter((i) => i.group_id === groupOnB!.id);
    const cocaOnB = itemsOnB.find((i) => i.name === "Coca-Cola Lata");
    expect(cocaOnB?.linked_product_id).toBeNull();

    // Recipes cloned mapped to new addon_item_id
    const cocaRecipeOnA = store.recipes.filter(
      (r) => r.addon_item_id === cocaOnA!.id
    );
    expect(cocaRecipeOnA).toEqual([
      expect.objectContaining({
        inventory_item_id: INV_COCA_ID,
        quantity_consumed: 1,
      }),
    ]);
    const baconRecipeOnA = store.recipes.filter(
      (r) => r.addon_item_id === baconOnA!.id
    );
    expect(baconRecipeOnA).toEqual([
      expect.objectContaining({
        inventory_item_id: INV_BACON_ID,
        quantity_consumed: 2,
      }),
    ]);
  });

  it("skips products that already have a group with the same name under default skip strategy", async () => {
    const { sourceGroup, sourceItems, sourceRecipes } = makeSourceSeed();
    const existingConflictGroup: AddonGroup = {
      id: "existing-on-b",
      product_id: TARGET_B_ID,
      name: "  escolha 2   refrigerantes ",
      min_select: 0,
      max_select: 1,
      sort_order: 2,
    };
    const existingOtherGroup: AddonGroup = {
      id: "other-on-a",
      product_id: TARGET_A_ID,
      name: "Molhos",
      min_select: 0,
      max_select: 2,
      sort_order: 5,
    };
    const store = createInMemoryRepo({
      groups: [sourceGroup, existingConflictGroup, existingOtherGroup],
      items: sourceItems,
      recipes: sourceRecipes,
      productIds: [SRC_PRODUCT_ID, TARGET_A_ID, TARGET_B_ID],
    });

    const result = await applyAddonGroupToProductsService(
      SRC_GROUP_ID,
      {
        targetProductIds: [TARGET_A_ID, TARGET_B_ID],
        conflictStrategy: "skip",
      },
      store.repo
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.createdCount).toBe(1);
    expect(result.data.updatedCount).toBe(0);
    expect(result.data.skippedCount).toBe(1);
    expect(result.data.appliedCount).toBe(1);
    expect(result.data.skippedProductIds).toEqual([TARGET_B_ID]);
    expect(store.deletedGroupIds).toEqual([]);

    // Existing group on B preserved untouched
    expect(store.groups.find((g) => g.id === "existing-on-b")).toMatchObject({
      min_select: 0,
      max_select: 1,
    });
    // New group on A gets sort_order max + 1 = 6
    const createdOnA = store.groups.find(
      (g) => g.product_id === TARGET_A_ID && g.id !== "other-on-a"
    );
    expect(createdOnA?.sort_order).toBe(6);
  });

  it("replaces conflicting group and preserves its sort_order under replace strategy", async () => {
    const { sourceGroup, sourceItems, sourceRecipes } = makeSourceSeed();
    const existingConflictGroup: AddonGroup = {
      id: "old-on-c",
      product_id: TARGET_C_ID,
      name: "ESCOLHA 2 REFRIGERANTES",
      min_select: 0,
      max_select: 1,
      sort_order: 4,
    };
    const store = createInMemoryRepo({
      groups: [sourceGroup, existingConflictGroup],
      items: [
        ...sourceItems,
        {
          id: "old-item",
          group_id: "old-on-c",
          name: "Item Antigo",
          price: 1,
          available: true,
        },
      ],
      recipes: sourceRecipes,
      productIds: [SRC_PRODUCT_ID, TARGET_C_ID],
    });

    const result = await applyAddonGroupToProductsService(
      SRC_GROUP_ID,
      {
        targetProductIds: [TARGET_C_ID],
        conflictStrategy: "replace",
      },
      store.repo
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.createdCount).toBe(0);
    expect(result.data.updatedCount).toBe(1);
    expect(result.data.skippedCount).toBe(0);
    expect(result.data.appliedCount).toBe(1);
    expect(store.deletedGroupIds).toEqual(["old-on-c"]);

    const groupsOnC = store.groups.filter((g) => g.product_id === TARGET_C_ID);
    expect(groupsOnC).toHaveLength(1);
    expect(groupsOnC[0]).toMatchObject({
      name: "Escolha 2 Refrigerantes",
      min_select: 2,
      max_select: 2,
      sort_order: 4,
    });
    expect(store.items.some((i) => i.id === "old-item")).toBe(false);
    expect(
      store.items.filter((i) => i.group_id === groupsOnC[0]!.id)
    ).toHaveLength(2);
  });

  it("returns 400 when only source product is selected and 404 when source group does not exist", async () => {
    const { sourceGroup } = makeSourceSeed();
    const store = createInMemoryRepo({
      groups: [sourceGroup],
      productIds: [SRC_PRODUCT_ID, TARGET_A_ID],
    });

    const onlySelf = await applyAddonGroupToProductsService(
      SRC_GROUP_ID,
      { targetProductIds: [SRC_PRODUCT_ID] },
      store.repo
    );
    expect(onlySelf).toMatchObject({ ok: false, status: 400 });

    const missing = await applyAddonGroupToProductsService(
      TARGET_A_ID,
      { targetProductIds: [TARGET_B_ID] },
      store.repo
    );
    expect(missing).toMatchObject({ ok: false, status: 404 });
  });
});

describe("POST /api/admin/addon-groups/[id]/apply route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 for unauthenticated requests", async () => {
    mockRequireAdminApi.mockResolvedValue({
      ok: false,
      response: NextResponse.json({ error: "Não autenticado." }, { status: 401 }),
    });

    const res = await applyAddonGroupRoute(
      new Request("http://localhost/api/admin/addon-groups/id/apply", {
        method: "POST",
        body: JSON.stringify({ targetProductIds: [TARGET_A_ID] }),
      }),
      { params: Promise.resolve({ id: SRC_GROUP_ID }) }
    );
    expect(res.status).toBe(401);
  });

  it("returns 403 for ATTENDANT requests", async () => {
    mockRequireAdminApi.mockResolvedValue({
      ok: false,
      response: NextResponse.json(
        { error: "Acesso restrito ao administrador." },
        { status: 403 }
      ),
    });

    const res = await applyAddonGroupRoute(
      new Request("http://localhost/api/admin/addon-groups/id/apply", {
        method: "POST",
        body: JSON.stringify({ targetProductIds: [TARGET_A_ID] }),
      }),
      { params: Promise.resolve({ id: SRC_GROUP_ID }) }
    );
    expect(res.status).toBe(403);
  });

  it("returns 400 for malformed group UUID or empty targetProductIds", async () => {
    mockRequireAdminApi.mockResolvedValue({
      ok: true,
      userId: "admin-1",
      role: "ADMIN",
    });

    const badIdRes = await applyAddonGroupRoute(
      new Request("http://localhost/api/admin/addon-groups/bad/apply", {
        method: "POST",
        body: JSON.stringify({ targetProductIds: [TARGET_A_ID] }),
      }),
      { params: Promise.resolve({ id: "not-a-uuid" }) }
    );
    expect(badIdRes.status).toBe(400);

    const emptyTargetsRes = await applyAddonGroupRoute(
      new Request("http://localhost/api/admin/addon-groups/id/apply", {
        method: "POST",
        body: JSON.stringify({ targetProductIds: [] }),
      }),
      { params: Promise.resolve({ id: SRC_GROUP_ID }) }
    );
    expect(emptyTargetsRes.status).toBe(400);
  });

  it("allows ADMIN, returns summary and revalidates /, /cardapio and /admin/cardapio", async () => {
    const { sourceGroup, sourceItems, sourceRecipes } = makeSourceSeed();
    mockRequireAdminApi.mockResolvedValue({
      ok: true,
      userId: "admin-1",
      role: "ADMIN",
    });
    mockGetSourceGroupSnapshot.mockResolvedValue({
      group: sourceGroup,
      items: sourceItems,
      recipes: sourceRecipes,
    });
    mockGetExistingProductIds.mockResolvedValue([TARGET_A_ID, TARGET_B_ID]);
    mockGetTargetProductGroups.mockResolvedValue([]);
    mockCloneGroupToProduct
      .mockResolvedValueOnce("new-grp-a")
      .mockResolvedValueOnce("new-grp-b");

    const res = await applyAddonGroupRoute(
      new Request("http://localhost/api/admin/addon-groups/id/apply", {
        method: "POST",
        body: JSON.stringify({
          targetProductIds: [TARGET_A_ID, TARGET_B_ID],
          conflictStrategy: "skip",
        }),
      }),
      { params: Promise.resolve({ id: SRC_GROUP_ID }) }
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toMatchObject({
      sourceGroupId: SRC_GROUP_ID,
      sourceGroupName: "Escolha 2 Refrigerantes",
      appliedCount: 2,
      createdCount: 2,
      updatedCount: 0,
      skippedCount: 0,
      createdGroupIds: ["new-grp-a", "new-grp-b"],
      skippedProductIds: [],
    });
    expect(mockRevalidatePath).toHaveBeenCalledWith("/");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/cardapio");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/admin/cardapio");
  });
});
