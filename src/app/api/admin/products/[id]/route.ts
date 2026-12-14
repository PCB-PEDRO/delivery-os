import {
  handleAdminDelete,
  handleStaffAvailabilityOrAdminUpdate,
} from "@/lib/auth/admin-crud";
import { productPatchSchema } from "@/lib/domain/admin-schemas";
import { syncLinkedAddonsAvailability } from "@/lib/orders/inventory-service";
import { isMissingTableError } from "@/lib/orders/supabase-order-repository";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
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
        product?: { available?: boolean };
      };
      if (typeof body.product?.available === "boolean") {
        await syncLinkedAddonsAvailability(id, body.product.available);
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
