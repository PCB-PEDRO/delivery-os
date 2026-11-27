import { NextResponse } from "next/server";
import { createOrderServerSide } from "@/lib/orders/create-order";
import { createMockOrderRepository } from "@/lib/orders/mock-order-repository";
import {
  isMissingTableError,
  SupabaseOrderRepository,
} from "@/lib/orders/supabase-order-repository";
import { hasAdminSupabaseEnv } from "@/lib/supabase/config";

export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Corpo da requisição JSON inválido." },
      { status: 400 }
    );
  }

  const isDev = process.env.NODE_ENV !== "production";

  if (!hasAdminSupabaseEnv()) {
    if (!isDev) {
      return NextResponse.json(
        { error: "Serviço de pedidos não configurado no servidor." },
        { status: 503 }
      );
    }

    const mockRepo = createMockOrderRepository();
    const result = await createOrderServerSide(rawBody, mockRepo);
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }
    return NextResponse.json(
      { ...result.data, mockFallback: true },
      { status: 201 }
    );
  }

  try {
    const supabaseRepo = new SupabaseOrderRepository();
    const result = await createOrderServerSide(rawBody, supabaseRepo);

    // If Supabase tables aren't migrated/seeded yet in development, fall back gracefully
    if (
      !result.ok &&
      result.status === 503 &&
      isDev
    ) {
      const mockRepo = createMockOrderRepository();
      const mockResult = await createOrderServerSide(rawBody, mockRepo);
      if (!mockResult.ok) {
        return NextResponse.json(
          { error: mockResult.error },
          { status: mockResult.status }
        );
      }
      return NextResponse.json(
        { ...mockResult.data, mockFallback: true },
        { status: 201 }
      );
    }

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status, headers: NO_STORE }
      );
    }

    return NextResponse.json(result.data, { status: 201, headers: NO_STORE });
  } catch (error) {
    if (isDev && isMissingTableError(error)) {
      const mockRepo = createMockOrderRepository();
      const mockResult = await createOrderServerSide(rawBody, mockRepo);
      if (!mockResult.ok) {
        return NextResponse.json(
          { error: mockResult.error },
          { status: mockResult.status }
        );
      }
      return NextResponse.json(
        { ...mockResult.data, mockFallback: true },
        { status: 201 }
      );
    }

    console.error("[POST /api/orders] Unexpected error:", error);
    return NextResponse.json(
      { error: "Erro interno ao registrar o pedido. Tente novamente." },
      { status: 500 }
    );
  }
}
