import { requireAdminApi } from "@/lib/auth/server-admin";
import {
  GET as getSettings,
  PATCH as patchSettings,
  PUT as putSettings,
} from "@/app/api/admin/settings/route";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  return getSettings();
}

export async function PUT(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  return putSettings(request);
}

export async function PATCH(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  return patchSettings(request);
}
