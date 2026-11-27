import { handleAdminDelete, handleAdminUpdate } from "@/lib/auth/admin-crud";
import { couponSchema } from "@/lib/domain/admin-schemas";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleAdminUpdate(
    request,
    "coupons",
    id,
    couponSchema.innerType().partial(),
    "coupon"
  );
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleAdminDelete("coupons", id);
}
