import { NextResponse } from "next/server";
import { parseAdminJson } from "@/lib/auth/admin-crud";
import { requireAdminApi } from "@/lib/auth/server-admin";
import {
  updateTeamMemberSchema,
  validateTeamSelfModification,
} from "@/lib/domain/team";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Profile } from "@/types/database";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const json = await parseAdminJson(request);
  if (!json.ok) return json.response;

  const parsed = updateTeamMemberSchema.safeParse(json.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Dados inválidos." },
      { status: 400 }
    );
  }

  const selfCheck = validateTeamSelfModification({
    actingAdminId: auth.user.id,
    targetUserId: id,
    nextActive: parsed.data.active,
    nextRole: parsed.data.role,
  });

  if (!selfCheck.valid) {
    return NextResponse.json(
      { error: selfCheck.error ?? "Operação não permitida na própria conta." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();

  if (parsed.data.password) {
    const { error: pwError } = await admin.auth.admin.updateUserById(id, {
      password: parsed.data.password,
    });
    if (pwError) {
      return NextResponse.json(
        { error: `Erro ao redefinir senha: ${pwError.message}` },
        { status: 400 }
      );
    }
  }

  const profileUpdate: Record<string, unknown> = {};
  if (parsed.data.full_name !== undefined) {
    profileUpdate.full_name = parsed.data.full_name;
  }
  if (parsed.data.phone !== undefined) {
    profileUpdate.phone = parsed.data.phone || null;
  }
  if (parsed.data.role !== undefined) {
    profileUpdate.role = parsed.data.role;
  }
  if (parsed.data.active !== undefined) {
    profileUpdate.active = parsed.data.active;
  }

  if (Object.keys(profileUpdate).length > 0) {
    const { data, error } = await admin
      .from("profiles")
      .update(profileUpdate)
      .eq("id", id)
      .select("id, full_name, phone, role, active, created_at")
      .maybeSingle();

    if (error || !data) {
      return NextResponse.json(
        { error: "Erro ao atualizar perfil do membro." },
        { status: error ? 500 : 404 }
      );
    }

    return NextResponse.json({
      member: {
        ...(data as Profile),
        phone: data.phone ? String(data.phone) : "",
      },
    });
  }

  if (!parsed.data.password) {
    return NextResponse.json(
      { error: "Nenhuma alteração informada." },
      { status: 400 }
    );
  }

  const { data: current } = await admin
    .from("profiles")
    .select("id, full_name, phone, role, active, created_at")
    .eq("id", id)
    .maybeSingle();

  return NextResponse.json({ member: current });
}
