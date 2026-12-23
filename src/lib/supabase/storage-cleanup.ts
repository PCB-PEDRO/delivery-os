import {
  extractStorageObjectPath,
  STORAGE_BUCKET,
} from "@/lib/domain/image-optimization";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAdminSupabaseEnv } from "@/lib/supabase/config";

export async function isStorageUrlStillReferenced(
  targetUrl: string,
  options?: { ignoreProductId?: string }
): Promise<boolean> {
  const admin = createAdminClient();
  const normalizedTarget = targetUrl.trim();
  if (!normalizedTarget) return false;

  const [productsRes, settingsRes] = await Promise.all([
    admin.from("products").select("id, image_url").eq("image_url", normalizedTarget),
    admin
      .from("store_settings")
      .select("id, logo_url, banner_url, favicon_url, theme_json, features_json"),
  ]);

  if (!productsRes.error && Array.isArray(productsRes.data)) {
    const otherProductUsesIt = productsRes.data.some(
      (row) => !options?.ignoreProductId || String(row.id) !== options.ignoreProductId
    );
    if (otherProductUsesIt) return true;
  }

  if (!settingsRes.error && Array.isArray(settingsRes.data)) {
    for (const row of settingsRes.data) {
      if (
        row.logo_url === normalizedTarget ||
        row.banner_url === normalizedTarget ||
        row.favicon_url === normalizedTarget
      ) {
        return true;
      }
      if (
        row.theme_json &&
        JSON.stringify(row.theme_json).includes(normalizedTarget)
      ) {
        return true;
      }
      if (
        row.features_json &&
        JSON.stringify(row.features_json).includes(normalizedTarget)
      ) {
        return true;
      }
    }
  }

  return false;
}

export async function safeDeleteReplacedStorageObject(
  oldUrl: string | null | undefined,
  newUrl: string | null | undefined,
  options?: { ignoreProductId?: string }
): Promise<{ deleted: boolean; reason?: string }> {
  try {
    const trimmedOld = (oldUrl ?? "").trim();
    const trimmedNew = (newUrl ?? "").trim();
    if (!trimmedOld || trimmedOld === trimmedNew) {
      return { deleted: false, reason: "same-or-empty" };
    }

    const env = getAdminSupabaseEnv();
    if (!env) {
      return { deleted: false, reason: "no-admin-env" };
    }

    const oldPath = extractStorageObjectPath(
      trimmedOld,
      env.url,
      STORAGE_BUCKET
    );
    if (!oldPath) {
      return { deleted: false, reason: "external-url" };
    }

    const newPath = extractStorageObjectPath(
      trimmedNew,
      env.url,
      STORAGE_BUCKET
    );
    if (newPath && newPath === oldPath) {
      return { deleted: false, reason: "same-path" };
    }

    const stillReferenced = await isStorageUrlStillReferenced(
      trimmedOld,
      options
    );
    if (stillReferenced) {
      return { deleted: false, reason: "still-referenced" };
    }

    const admin = createAdminClient();
    const { error } = await admin.storage
      .from(STORAGE_BUCKET)
      .remove([oldPath]);

    if (error) {
      console.warn(
        "[storage-cleanup] Non-blocking remove error:",
        oldPath,
        error.message
      );
      return { deleted: false, reason: error.message };
    }

    return { deleted: true };
  } catch (err) {
    console.warn("[storage-cleanup] Non-blocking cleanup error:", err);
    return { deleted: false, reason: "exception" };
  }
}
