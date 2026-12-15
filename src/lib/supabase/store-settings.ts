import { cache } from "react";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import {
  DEFAULT_STORE_SETTINGS,
  normalizeStoreSettings,
} from "@/lib/domain/store-settings";
import { mockStoreSettings } from "@/lib/mock-data";
import { getAdminSupabaseEnv, getPublicSupabaseEnv } from "@/lib/supabase/config";
import type { StoreSettings } from "@/types/database";

export interface FetchStoreSettingsResult {
  settings: StoreSettings;
  found: boolean;
  error?: string;
}

/**
 * Fetches `public.store_settings` without relying on Next.js `cookies()`,
 * making it safe for `generateMetadata`, `generateViewport`, `manifest.ts`,
 * and Server Components across both public and admin routes.
 */
export async function fetchStoreSettingsFromDb(): Promise<FetchStoreSettingsResult> {
  const adminEnv = getAdminSupabaseEnv();
  const publicEnv = getPublicSupabaseEnv();

  if (!publicEnv) {
    return {
      settings: normalizeStoreSettings(
        mockStoreSettings as unknown as Record<string, unknown>
      ),
      found: false,
    };
  }

  const supabaseUrl = adminEnv?.url ?? publicEnv.url;
  const supabaseKey = adminEnv?.serviceRoleKey ?? publicEnv.anonKey;

  try {
    const client = createSupabaseClient(supabaseUrl, supabaseKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
      global: {
        fetch: (input, init) =>
          fetch(input, {
            ...init,
            cache: "no-store",
          }),
      },
    });

    const { data, error } = await client
      .from("store_settings")
      .select("*")
      .limit(1)
      .maybeSingle();

    if (error) {
      console.error("[store-settings] Erro ao consultar store_settings:", error);
      return {
        settings: normalizeStoreSettings(null, DEFAULT_STORE_SETTINGS),
        found: false,
        error: error.message,
      };
    }

    if (!data) {
      return {
        settings: normalizeStoreSettings(null, DEFAULT_STORE_SETTINGS),
        found: false,
      };
    }

    return {
      settings: normalizeStoreSettings(data as Record<string, unknown>),
      found: true,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro desconhecido";
    console.error("[store-settings] Exceção ao carregar store_settings:", err);
    return {
      settings: normalizeStoreSettings(null, DEFAULT_STORE_SETTINGS),
      found: false,
      error: message,
    };
  }
}

export const getPublicStoreSettings = cache(
  async (): Promise<StoreSettings> => {
    const result = await fetchStoreSettingsFromDb();
    return result.settings;
  }
);
