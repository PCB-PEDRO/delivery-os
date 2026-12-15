import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  formatInstagramDisplayLabel,
  isSafeAssetUrl,
  isSafeInstagramUrl,
  normalizeInstagramInput,
  normalizeStoreSettings,
} from "@/lib/domain/store-settings";
import { mockStoreSettings } from "@/lib/mock-data";
import { buildThemeCssVariables } from "@/lib/utils/theme";
import {
  buildWhatsAppContactUrl,
  buildWhatsAppOrderUrl,
  formatPhoneBR,
  normalizeBrazilWhatsAppDigits,
} from "@/lib/utils/whatsapp";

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
    whatsapp: "(82) 99999-0000",
    instagram_url: "@burgerreal",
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
      response: NextResponse.json(
        { error: "Acesso restrito a administradores." },
        { status: 403 }
      ),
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

  it("normalizes WhatsApp (masks, +55, DDD 55) and Instagram (@handle, domain, full URL) safely", () => {
    expect(normalizeBrazilWhatsAppDigits("(82) 99999-8888")).toBe(
      "5582999998888"
    );
    expect(normalizeBrazilWhatsAppDigits("+55 82 99999-8888")).toBe(
      "5582999998888"
    );
    // Area code 55 (Rio Grande do Sul) must still receive country code 55 without stripping DDD 55
    expect(normalizeBrazilWhatsAppDigits("(55) 99999-8888")).toBe(
      "5555999998888"
    );
    expect(formatPhoneBR("5582999998888")).toBe("(82) 99999-8888");
    expect(buildWhatsAppContactUrl("(82) 99999-8888", "Oi")).toBe(
      "https://wa.me/5582999998888?text=Oi"
    );
    expect(buildWhatsAppOrderUrl("+55 (82) 99999-8888", "Pedido")).toBe(
      "https://wa.me/5582999998888?text=Pedido"
    );
    expect(buildWhatsAppContactUrl("")).toBeNull();

    expect(normalizeInstagramInput("@minhaloja.al")).toEqual({
      ok: true,
      value: "https://instagram.com/minhaloja.al",
    });
    expect(normalizeInstagramInput("instagram.com/minhaloja")).toEqual({
      ok: true,
      value: "https://instagram.com/minhaloja",
    });
    expect(normalizeInstagramInput("https://instagram.com/minhaloja")).toEqual({
      ok: true,
      value: "https://instagram.com/minhaloja",
    });
    expect(normalizeInstagramInput("javascript:alert(1)").ok).toBe(false);
    expect(normalizeInstagramInput("data:text/html,<script>").ok).toBe(false);
    expect(normalizeInstagramInput("//evil.com/phish").ok).toBe(false);
    expect(formatInstagramDisplayLabel("https://instagram.com/minhaloja.al")).toBe(
      "@minhaloja.al"
    );
    expect(formatInstagramDisplayLabel("@delis_maceio")).toBe("@delis_maceio");
  });

  it("rejects invalid hex colors and unsafe URLs with 400 and fieldErrors", async () => {
    mockRequireAdminApi.mockResolvedValue({
      ok: true,
      user: { id: "admin-1" },
      profile: { id: "admin-1", role: "ADMIN", active: true },
    });

    const storedRow: Record<string, unknown> = buildValidSettingsPayload({
      id: "singleton-1",
    });
    const updateSpy = vi.fn();

    mockAdminFrom.mockImplementation((table: string) => {
      if (table !== "store_settings") return {};
      return {
        select: () => ({
          order: () => ({
            order: () => ({
              limit: () => ({
                maybeSingle: async () => ({ data: storedRow, error: null }),
              }),
            }),
          }),
        }),
        update: updateSpy,
      };
    });

    expect(isSafeAssetUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeAssetUrl("data:text/html,<script>alert(1)</script>")).toBe(
      false
    );
    expect(isSafeAssetUrl("//evil.com/x.png")).toBe(false);
    expect(isSafeAssetUrl("/images/logo.png")).toBe(true);
    expect(isSafeAssetUrl("https://cdn.example.com/logo.png")).toBe(true);
    expect(isSafeInstagramUrl("javascript:void(0)")).toBe(false);
    expect(isSafeInstagramUrl("@loja_valida")).toBe(true);

    const badHexRes = await patchSettingsRoute(
      new Request("http://localhost:3000/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          theme_json: { primary_color: "red" },
        }),
      })
    );
    expect(badHexRes.status).toBe(400);
    const badHexBody = (await badHexRes.json()) as {
      error: string;
      fieldErrors?: Record<string, string>;
    };
    expect(badHexBody.fieldErrors?.["theme_json.primary_color"]).toBeTruthy();

    const xssLogoRes = await patchSettingsRoute(
      new Request("http://localhost:3000/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          logo_url: "javascript:alert(1)",
        }),
      })
    );
    expect(xssLogoRes.status).toBe(400);

    const xssInstagramRes = await patchSettingsRoute(
      new Request("http://localhost:3000/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instagram_url: "javascript:alert(document.cookie)",
        }),
      })
    );
    expect(xssInstagramRes.status).toBe(400);
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it("persists all colors, WhatsApp, Instagram and preserves sibling keys on partial PATCH without duplicating singleton rows", async () => {
    mockRequireAdminApi.mockResolvedValue({
      ok: true,
      user: { id: "admin-1" },
      profile: { id: "admin-1", role: "ADMIN", active: true },
    });

    const canonicalId = "00000000-0000-4000-8000-000000000001";
    let storedRow: Record<string, unknown> = {
      id: canonicalId,
      ...buildValidSettingsPayload({
        whatsapp: "5582999887766",
        instagram_url: "https://instagram.com/original",
      }),
    };
    const orderCalls: Array<[string, boolean | undefined]> = [];
    const insertSpy = vi.fn();
    const updateEqSpy = vi.fn();

    mockAdminFrom.mockImplementation((table: string) => {
      if (table !== "store_settings") return {};
      return {
        select: () => ({
          order: (col1: string, opts1?: { ascending?: boolean }) => {
            orderCalls.push([col1, opts1?.ascending]);
            return {
              order: (col2: string, opts2?: { ascending?: boolean }) => {
                orderCalls.push([col2, opts2?.ascending]);
                return {
                  limit: () => ({
                    maybeSingle: async () => ({ data: storedRow, error: null }),
                  }),
                };
              },
            };
          },
        }),
        insert: insertSpy,
        update: (payload: Record<string, unknown>) => ({
          eq: (col: string, val: string) => {
            updateEqSpy(col, val);
            return {
              select: () => ({
                single: async () => {
                  storedRow = { id: canonicalId, ...payload };
                  return { data: storedRow, error: null };
                },
              }),
            };
          },
        }),
      };
    });

    // Partial PATCH updating only colors, WhatsApp (with mask) and Instagram (@handle)
    const partialRes = await patchCustomizationRoute(
      new Request("http://localhost:3000/api/admin/customization", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          whatsapp: "+55 (82) 98888-7777",
          instagram_url: "@nova_hamburgueria",
          theme_json: {
            primary_color: "#e11d48",
            secondary_color: "#0f172a",
            background_color: "#09090b",
            text_color: "#fafafa",
          },
        }),
      })
    );

    expect(partialRes.status).toBe(200);
    expect(partialRes.headers.get("Cache-Control")).toContain("no-store");
    expect(insertSpy).not.toHaveBeenCalled();
    expect(updateEqSpy).toHaveBeenCalledWith("id", canonicalId);
    expect(orderCalls).toEqual([
      ["updated_at", false],
      ["id", true],
    ]);

    const body = (await partialRes.json()) as {
      settings: ReturnType<typeof normalizeStoreSettings>;
    };
    // Updated fields
    expect(body.settings.whatsapp).toBe("5582988887777");
    expect(body.settings.instagram_url).toBe(
      "https://instagram.com/nova_hamburgueria"
    );
    expect(body.settings.theme_json.primary_color).toBe("#E11D48");
    expect(body.settings.theme_json.secondary_color).toBe("#0F172A");
    expect(body.settings.theme_json.background_color).toBe("#09090B");
    expect(body.settings.theme_json.text_color).toBe("#FAFAFA");
    expect(body.settings.theme_json.primary_contrast_color).toBe("#FFFFFF");

    // Sibling keys inside theme_json and features_json MUST be preserved
    expect(body.settings.name).toBe("Burger Real DB");
    expect(body.settings.theme_json.layout_mode).toBe("grid");
    expect(body.settings.theme_json.header_style).toBe("dark");
    expect(body.settings.theme_json.show_promo_banners).toBe(true);
    expect(body.settings.theme_json.promo_banners).toHaveLength(1);
    expect(body.settings.features_json.pix_key).toBe("pix@burgerreal.com.br");
    expect(body.settings.features_json.footer_message).toBe(
      "Burger Real • Maceió - AL"
    );
    expect(body.settings.features_json.card_brands).toEqual([
      "Visa",
      "Mastercard",
    ]);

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
    expect(getBody.settings.whatsapp).toBe("5582988887777");
    expect(getBody.settings.instagram_url).toBe(
      "https://instagram.com/nova_hamburgueria"
    );

    const getCustomRes = await getCustomizationRoute();
    expect(getCustomRes.status).toBe(200);

    // Partial PATCH toggling require_courier_on_dispatch false -> true preserves sibling features_json keys
    const disableRes = await patchSettingsRoute(
      new Request("http://localhost:3000/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          features_json: {
            require_courier_on_dispatch: false,
          },
        }),
      })
    );
    expect(disableRes.status).toBe(200);
    const disableBody = (await disableRes.json()) as {
      settings: ReturnType<typeof normalizeStoreSettings>;
    };
    expect(disableBody.settings.features_json.require_courier_on_dispatch).toBe(
      false
    );
    expect(disableBody.settings.features_json.pix_key).toBe(
      "pix@burgerreal.com.br"
    );

    const reenableRes = await patchSettingsRoute(
      new Request("http://localhost:3000/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          features_json: {
            require_courier_on_dispatch: true,
          },
        }),
      })
    );
    expect(reenableRes.status).toBe(200);
    const reenableBody = (await reenableRes.json()) as {
      settings: ReturnType<typeof normalizeStoreSettings>;
    };
    expect(
      reenableBody.settings.features_json.require_courier_on_dispatch
    ).toBe(true);
  });

  it("generates adaptive CSS surface variables for light and dark backgrounds and preserves empty strings", () => {
    const normalized = normalizeStoreSettings({
      id: "store-1",
      name: "Minha Loja",
      description: "",
      logo_url: "",
      banner_url: "",
      favicon_url: "",
      whatsapp: "",
      instagram_url: "",
      address_text: "",
      is_open: false,
      manual_override: "FORCE_CLOSED",
      min_order_value: "15.50",
      free_delivery_min_value: null,
      theme_json: {
        primary_color: "#FFFFFF",
        secondary_color: "#ecb90b",
        background_color: "#09090B",
        text_color: "#FAFAFA",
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
    expect(normalized.whatsapp).toBe("");
    expect(normalized.instagram_url).toBe("");
    expect(normalized.features_json.footer_message).toBe("");
    expect(normalized.features_json.require_courier_on_dispatch).toBe(true);
    expect(normalized.min_order_value).toBe(15.5);
    expect(normalized.theme_json.primary_contrast_color).toBe("#111827");

    const darkCssVars = buildThemeCssVariables(normalized.theme_json);
    expect(darkCssVars["--brand-primary"]).toBe("#FFFFFF");
    expect(darkCssVars["--brand-primary-foreground"]).toBe("#111827");
    expect(darkCssVars["--brand-secondary"]).toBe("#ECB90B");
    expect(darkCssVars["--brand-bg"]).toBe("#09090B");
    expect(darkCssVars["--brand-text"]).toBe("#FAFAFA");
    expect(darkCssVars["--brand-surface"]).toBe("#18181B");
  });
});
