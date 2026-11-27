import { NextResponse } from "next/server";
import { checkCourierAccess } from "@/lib/auth/courier-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  hasAdminSupabaseEnv,
  hasPublicSupabaseEnv,
} from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/types/database";

export type CourierSessionCheck =
  | {
      allowed: true;
      user: { id: string; email?: string };
      profile: Profile;
    }
  | {
      allowed: false;
      status: 401 | 403 | 503;
      reason: "UNAUTHENTICATED" | "FORBIDDEN" | "CONFIG";
      error: string;
    };

export async function getCourierSession(): Promise<CourierSessionCheck> {
  if (!hasPublicSupabaseEnv() || !hasAdminSupabaseEnv()) {
    return {
      allowed: false,
      status: 503,
      reason: "CONFIG",
      error: "Variáveis do Supabase não configuradas no servidor.",
    };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return {
        allowed: false,
        status: 401,
        reason: "UNAUTHENTICATED",
        error: "Sessão expirada ou não autenticada.",
      };
    }

    const admin = createAdminClient();
    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError) {
      return {
        allowed: false,
        status: 403,
        reason: "FORBIDDEN",
        error: "Não foi possível validar seu cadastro de entregador.",
      };
    }

    const access = checkCourierAccess(user.id, profile as Profile | null);
    if (!access.allowed || !profile) {
      return {
        allowed: false,
        status: 403,
        reason: "FORBIDDEN",
        error: "Acesso restrito a entregadores ativos.",
      };
    }

    return {
      allowed: true,
      user: { id: user.id, email: user.email },
      profile: profile as Profile,
    };
  } catch {
    return {
      allowed: false,
      status: 401,
      reason: "UNAUTHENTICATED",
      error: "Erro ao validar sessão do entregador.",
    };
  }
}

export async function requireCourierApi(): Promise<
  | { ok: true; user: { id: string; email?: string }; profile: Profile }
  | { ok: false; response: NextResponse }
> {
  const session = await getCourierSession();
  if (!session.allowed) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: session.error },
        { status: session.status }
      ),
    };
  }
  return { ok: true, user: session.user, profile: session.profile };
}
