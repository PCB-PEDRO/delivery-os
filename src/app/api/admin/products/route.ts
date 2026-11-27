import { handleAdminCreate } from "@/lib/auth/admin-crud";
import { productSchema } from "@/lib/domain/admin-schemas";

export async function POST(request: Request) {
  return handleAdminCreate(request, "products", productSchema, "product");
}
