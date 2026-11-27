import { NextResponse } from "next/server";
import { requireCourierApi } from "@/lib/auth/server-courier";

export async function GET() {
  const auth = await requireCourierApi();
  if (!auth.ok) return auth.response;

  return NextResponse.json({
    user: auth.user,
    profile: auth.profile,
  });
}
