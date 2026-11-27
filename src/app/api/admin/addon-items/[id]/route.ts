import {
  handleAdminDelete,
  handleStaffAvailabilityOrAdminUpdate,
} from "@/lib/auth/admin-crud";
import { addonItemSchema } from "@/lib/domain/admin-schemas";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleStaffAvailabilityOrAdminUpdate(
    request,
    "addon_items",
    id,
    addonItemSchema.partial(),
    "addonItem"
  );
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleAdminDelete("addon_items", id);
}
