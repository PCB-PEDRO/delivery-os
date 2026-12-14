import { NextResponse } from "next/server";
import { getSanitizedOrderTrackingByToken } from "@/lib/orders/tracking-service";

export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const result = await getSanitizedOrderTrackingByToken(token);

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status, headers: NO_STORE }
    );
  }

  return NextResponse.json(result.data, { status: 200, headers: NO_STORE });
}
