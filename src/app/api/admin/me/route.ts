import { NextResponse } from "next/server";
import { requireStaffApi } from "@/lib/auth/server-admin";

export async function GET() {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;

  return NextResponse.json({
    user: auth.user,
    profile: auth.profile,
  });
}
