import { handleAdminDelete, handleAdminUpdate } from "@/lib/auth/admin-crud";
import { neighborhoodSchema } from "@/lib/domain/admin-schemas";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleAdminUpdate(
    request,
    "neighborhoods",
    id,
    neighborhoodSchema.partial(),
    "neighborhood"
  );
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleAdminDelete("neighborhoods", id);
}
