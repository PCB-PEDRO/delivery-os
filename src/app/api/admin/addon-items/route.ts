import { handleAdminCreate } from "@/lib/auth/admin-crud";
import { addonItemSchema } from "@/lib/domain/admin-schemas";

export async function POST(request: Request) {
  return handleAdminCreate(
    request,
    "addon_items",
    addonItemSchema,
    "addonItem"
  );
}
