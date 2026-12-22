import {
  handleAdminDelete,
  handleStaffAvailabilityOrAdminUpdate,
} from "@/lib/auth/admin-crud";
import { productPatchSchema } from "@/lib/domain/admin-schemas";
import { syncLinkedAddonsAvailability } from "@/lib/orders/inventory-service";
import { isMissingTableError } from "@/lib/orders/supabase-order-repository";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeDeleteReplacedStorageObject } from "@/lib/supabase/storage-cleanup";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

  let previousImageUrl: string | null = null;
  try {
    const admin = createAdminClient();
    const { data: prev } = await admin
      .from("products")
      .select("image_url")
      .eq("id", id)
      .maybeSingle();
    if (prev && typeof prev.image_url === "string") {
      previousImageUrl = prev.image_url;
    }
  } catch {
    // Non-blocking pre-fetch for old image cleanup
  }

  const response = await handleStaffAvailabilityOrAdminUpdate(
    request,
    "products",
    id,
    productPatchSchema,
    "product"
  );

  if (response.ok) {
    try {
      const cloned = response.clone();
      const body = (await cloned.json()) as {
        product?: { available?: boolean; image_url?: string };
      };
      if (typeof body.product?.available === "boolean") {
        await syncLinkedAddonsAvailability(id, body.product.available);
      }
      if (
        previousImageUrl &&
        typeof body.product?.image_url === "string" &&
        body.product.image_url !== previousImageUrl
      ) {
        await safeDeleteReplacedStorageObject(
          previousImageUrl,
          body.product.image_url,
          { ignoreProductId: id }
        );
      }
    } catch (err) {
      if (!isMissingTableError(err)) {
        console.warn("[PATCH /api/admin/products/[id]] Cascade sync warning:", err);
      }
    }
  }

  return response;
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleAdminDelete("products", id);
}
