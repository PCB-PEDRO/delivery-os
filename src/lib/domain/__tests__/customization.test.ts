import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  isSafeAssetUrl,
  isSafeExternalUrl,
  normalizeStoreSettings,
} from "@/lib/domain/store-settings";
import { mockStoreSettings } from "@/lib/mock-data";

const mockRequireAdminApi = vi.fn();
const mockAdminFrom = vi.fn();
const mockRevalidatePath = vi.fn();

vi.mock("@/lib/auth/server-admin", () => ({
  requireAdminApi: () => mockRequireAdminApi(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (...args: unknown[]) => mockAdminFrom(...args),
  }),
}));

vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
}));

import {
  GET as getCustomizationRoute,
  PATCH as patchCustomizationRoute,
} from "@/app/api/admin/customization/route";
import {
  GET as getSettingsRoute,
  PATCH as patchSettingsRoute,
} from "@/app/api/admin/settings/route";

function buildValidSettingsPayload(overrides: Record<string, unknown> = {}) {
  return {
    name: "Burger Real DB",
    description: "Smash artesanal no ponto certo",
    logo_url: "https://cdn.example.com/logo.png",
    banner_url: "https://cdn.example.com/banner.jpg",
    favicon_url: "/images/favicon-custom.png",
    whatsapp: "82999990000",
    instagram_url: "https://instagram.com/burgerreal",
    address_text: "Rua das Flores, 100 — Centro",
    is_open: true,
    manual_override: "AUTO",
    opening_hours_json: mockStoreSettings.opening_hours_json,
    min_order_value: 30,
    free_delivery_min_value: 90,
    auto_accept_ifood: false,
    ninety_nine_food_enabled: true,
    ninety_nine_food_store_id: "store_99_real",
    ninety_nine_food_auto_accept: true,
    theme_json: {
      primary_color: "#112233",
      secondary_color: "#445566",
      background_color: "#FAFAFA",
      text_color: "#18181B",
      header_style: "dark",
      layout_mode: "grid",
      show_featured: false,
      show_promo_banners: true,
      promo_banners: [
        {
          id: "promo-real-1",
          badge: "NOVO",
          title: "Frete grátis hoje",
          subtitle: "Acima de R$ 90",
        },
      ],
    },
    features_json: {
      enable_delivery: true,
      enable_pickup: true,
      enable_dine_in: false,
      enable_coupons: true,
      payment_methods: ["PIX", "CASH"],
      card_brands: ["Visa", "Mastercard"],
      pix_key: "pix@burgerreal.com.br",
      receipt_footer_text: "Volte sempre!",
      closed_message: "Voltamos às 18h!",
      footer_message: "Burger Real • Maceió - AL",
    },
    ...overrides,
  };
}

describe("Store customization & white-label persistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks unauthenticated (401) and ATTENDANT (403) callers on PATCH /api/admin/settings and /api/admin/customization", async () => {
    mockRequireAdminApi.mockResolvedValue({
      ok: false,
      response: NextResponse.json({ error: "Não autenticado." }, { status: 401 }),
    });

    const unauthRes = await patchSettingsRoute(
      new Request("http://localhost:3000/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildValidSettingsPayload()),
      })
    );
    expect(unauthRes.status).toBe(401);

    mockRequireAdminApi.mockResolvedValue({
      ok: false,
      response: NextResponse.json({ error: "Acesso restrito a administradores." }, { status: 403 }),
    });

    const attendantRes = await patchCustomizationRoute(
      new Request("http://localhost:3000/api/admin/customization", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildValidSettingsPayload()),
      })
    );
    expect(attendantRes.status).toBe(403);
    expect(mockAdminFrom).not.toHaveBeenCalled();
  });

  it("rejects invalid hex colors and unsafe URLs (javascript:, data:, protocol-relative) with 400", async () => {
    mockRequireAdminApi.mockResolvedValue({
      ok: true,
      user: { id: "admin-1" },
      profile: { id: "admin-1", role: "ADMIN", active: true },
    });

    expect(isSafeAssetUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeAssetUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isSafeAssetUrl("//evil.com/x.png")).toBe(false);
    expect(isSafeAssetUrl("/images/logo.png")).toBe(true);
    expect(isSafeAssetUrl("https://cdn.example.com/logo.png")).toBe(true);
    expect(isSafeExternalUrl("javascript:void(0)")).toBe(false);
    expect(isSafeExternalUrl("https://instagram.com/loja")).toBe(true);

    const badHexRes = await patchSettingsRoute(
      new Request("http://localhost:3000/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          buildValidSettingsPayload({
            theme_json: {
              ...buildValidSettingsPayload().theme_json,
              primary_color: "red",
            },
          })
        ),
      })
    );
    expect(badHexRes.status).toBe(400);

    const xssLogoRes = await patchSettingsRoute(
      new Request("http://localhost:3000/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          buildValidSettingsPayload({
            logo_url: "javascript:alert(1)",
          })
        ),
      })
    );
    expect(xssLogoRes.status).toBe(400);

    const xssInstagramRes = await patchSettingsRoute(
      new Request("http://localhost:3000/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          buildValidSettingsPayload({
            instagram_url: "javascript:alert(document.cookie)",
          })
        ),
      })
    );
    expect(xssInstagramRes.status).toBe(400);
    expect(mockAdminFrom).not.toHaveBeenCalled();
  });

  it("persists all customization fields as ADMIN, recalculates contrast, revalidates routes, and returns no-store", async () => {
    mockRequireAdminApi.mockResolvedValue({
      ok: true,
      user: { id: "admin-1" },
      profile: { id: "admin-1", role: "ADMIN", active: true },
    });

    let storedRow: Record<string, unknown> | null = {
      id: "00000000-0000-4000-8000-000000000001",
    };

    mockAdminFrom.mockImplementation((table: string) => {
      if (table !== "store_settings") return {};
      return {
        select: () => ({
          limit: () => ({
            maybeSingle: async () => ({ data: storedRow, error: null }),
          }),
        }),
        update: (payload: Record<string, unknown>) => ({
          eq: () => ({
            select: () => ({
              single: async () => {
                storedRow = { id: "00000000-0000-4000-8000-000000000001", ...payload };
                return { data: storedRow, error: null };
              },
            }),
          }),
        }),
      };
    });

    const payload = buildValidSettingsPayload({
      description: "",
      theme_json: {
        ...buildValidSettingsPayload().theme_json,
        primary_color: "#ffffff", // light color -> should compute dark foreground #111827
      },
    });

    const res = await patchSettingsRoute(
      new Request("http://localhost:3000/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("no-store");

    const body = (await res.json()) as { settings: ReturnType<typeof normalizeStoreSettings> };
    expect(body.settings.name).toBe("Burger Real DB");
    expect(body.settings.description).toBe(""); // blank string preserved, not overwritten by mock
    expect(body.settings.favicon_url).toBe("/images/favicon-custom.png");
    expect(body.settings.ninety_nine_food_enabled).toBe(true);
    expect(body.settings.ninety_nine_food_store_id).toBe("store_99_real");
    expect(body.settings.ninety_nine_food_auto_accept).toBe(true);
    expect(body.settings.features_json.footer_message).toBe("Burger Real • Maceió - AL");
    expect(body.settings.features_json.card_brands).toEqual(["Visa", "Mastercard"]);
    expect(body.settings.theme_json.primary_color).toBe("#FFFFFF");
    expect(body.settings.theme_json.primary_contrast_color).toBe("#111827");
    expect(body.settings.theme_json.promo_banners).toHaveLength(1);

    expect(mockRevalidatePath).toHaveBeenCalledWith("/", "layout");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/cardapio");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/pedido/[token]", "page");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/admin/personalizacao");

    const getRes = await getSettingsRoute();
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get("Cache-Control")).toContain("no-store");
    const getBody = (await getRes.json()) as {
      settings: ReturnType<typeof normalizeStoreSettings>;
    };
    expect(getBody.settings.name).toBe("Burger Real DB");
    expect(getBody.settings.description).toBe("");
    expect(getBody.settings.favicon_url).toBe("/images/favicon-custom.png");

    const getCustomRes = await getCustomizationRoute();
    expect(getCustomRes.status).toBe(200);
  });

  it("normalizes store_settings preserving empty strings and computing contrast color", () => {
    const normalized = normalizeStoreSettings({
      id: "store-1",
      name: "Minha Loja",
      description: "",
      logo_url: "",
      banner_url: "",
      favicon_url: "",
      whatsapp: "82988887777",
      instagram_url: "",
      address_text: "",
      is_open: false,
      manual_override: "FORCE_CLOSED",
      min_order_value: "15.50",
      free_delivery_min_value: null,
      theme_json: {
        primary_color: "#111827",
        secondary_color: "#ecb90b",
        background_color: "#ffffff",
        text_color: "#111827",
        header_style: "dark",
        layout_mode: "grid",
        show_featured: false,
        show_promo_banners: false,
        promo_banners: [],
      },
      features_json: {
        enable_delivery: true,
        enable_pickup: false,
        enable_dine_in: false,
        enable_coupons: false,
        payment_methods: ["PIX"],
        card_brands: [],
        pix_key: "",
        receipt_footer_text: "",
        closed_message: "Fechado hoje",
        footer_message: "",
      },
    });

    expect(normalized.description).toBe("");
    expect(normalized.logo_url).toBe("");
    expect(normalized.features_json.footer_message).toBe("");
    expect(normalized.min_order_value).toBe(15.5);
    expect(normalized.theme_json.primary_contrast_color).toBe("#FFFFFF");
    expect(normalized.theme_json.secondary_color).toBe("#ECB90B");
  });
});
