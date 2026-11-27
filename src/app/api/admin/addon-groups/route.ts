import { handleAdminCreate } from "@/lib/auth/admin-crud";
import { addonGroupSchema } from "@/lib/domain/admin-schemas";

export async function POST(request: Request) {
  return handleAdminCreate(
    request,
    "addon_groups",
    addonGroupSchema,
    "addonGroup"
  );
}
