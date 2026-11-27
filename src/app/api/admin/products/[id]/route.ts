import {
  handleAdminDelete,
  handleStaffAvailabilityOrAdminUpdate,
} from "@/lib/auth/admin-crud";
import { productPatchSchema } from "@/lib/domain/admin-schemas";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleStaffAvailabilityOrAdminUpdate(
    request,
    "products",
    id,
    productPatchSchema,
    "product"
  );
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleAdminDelete("products", id);
}
