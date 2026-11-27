import { NextResponse } from "next/server";
import {
  checkAdminAccess,
  checkStaffAccess,
  type AdminAccessResult,
} from "@/lib/auth/admin-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasAdminSupabaseEnv, hasPublicSupabaseEnv } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/types/database";

export type AdminSessionCheck =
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

async function resolveSessionWithCheck(
  checker: (
    userId: string | null | undefined,
    profile: Profile | null | undefined
  ) => AdminAccessResult,
  forbiddenMessage: string
): Promise<AdminSessionCheck> {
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
        error: "Não foi possível validar suas permissões de acesso.",
      };
    }

    const typedProfile = (profile as Profile | null) ?? null;
    const access = checker(user.id, typedProfile);
    if (!access.allowed || !typedProfile) {
      return {
        allowed: false,
        status: 403,
        reason: "FORBIDDEN",
        error: forbiddenMessage,
      };
    }

    return {
      allowed: true,
      user: { id: user.id, email: user.email },
      profile: typedProfile,
    };
  } catch {
    return {
      allowed: false,
      status: 401,
      reason: "UNAUTHENTICATED",
      error: "Erro ao validar sessão administrativa.",
    };
  }
}

export async function getAdminSession(): Promise<AdminSessionCheck> {
  return resolveSessionWithCheck(
    checkAdminAccess,
    "Acesso restrito a administradores ativos."
  );
}

export async function getStaffSession(): Promise<AdminSessionCheck> {
  return resolveSessionWithCheck(
    checkStaffAccess,
    "Acesso restrito a administradores ou atendentes ativos."
  );
}

export async function requireAdminApi(): Promise<
  | { ok: true; user: { id: string; email?: string }; profile: Profile }
  | { ok: false; response: NextResponse }
> {
  const session = await getAdminSession();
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

export async function requireStaffApi(): Promise<
  | { ok: true; user: { id: string; email?: string }; profile: Profile }
  | { ok: false; response: NextResponse }
> {
  const session = await getStaffSession();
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
