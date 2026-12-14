import { NextResponse } from "next/server";
import { parseAdminJson } from "@/lib/auth/admin-crud";
import { requireAdminApi } from "@/lib/auth/server-admin";
import { createTeamMemberSchema } from "@/lib/domain/team";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Profile } from "@/types/database";

export interface TeamMemberRecord extends Profile {
  email: string;
  created_at?: string;
  dispatchedOrdersCount?: number;
  activeOrderNumbers?: number[];
}

export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();

  const [profilesRes, usersRes, dispatchedOrdersRes] = await Promise.all([
    admin
      .from("profiles")
      .select("id, full_name, phone, role, active, created_at")
      .order("role", { ascending: true })
      .order("full_name", { ascending: true }),
    admin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
    admin
      .from("orders")
      .select("courier_id, display_number")
      .eq("status", "DISPATCHED")
      .eq("delivery_type", "DELIVERY"),
  ]);

  if (profilesRes.error) {
    return NextResponse.json(
      { error: "Erro ao carregar membros da equipe." },
      { status: 500 }
    );
  }

  const emailById = new Map<string, string>();
  if (!usersRes.error && usersRes.data?.users) {
    for (const u of usersRes.data.users) {
      if (u.id && u.email) {
        emailById.set(u.id, u.email);
      }
    }
  }

  const activeOrdersByCourier = new Map<string, number[]>();
  if (!dispatchedOrdersRes.error && dispatchedOrdersRes.data) {
    for (const row of dispatchedOrdersRes.data) {
      if (!row.courier_id) continue;
      const cid = String(row.courier_id);
      const list = activeOrdersByCourier.get(cid) ?? [];
      list.push(Number(row.display_number));
      activeOrdersByCourier.set(cid, list);
    }
  }

  const members: TeamMemberRecord[] = (profilesRes.data ?? []).map((p) => {
    const id = String(p.id);
    const activeOrderNumbers = activeOrdersByCourier.get(id) ?? [];
    return {
      id,
      full_name: String(p.full_name),
      phone: p.phone ? String(p.phone) : "",
      role: p.role as Profile["role"],
      active: Boolean(p.active),
      created_at: p.created_at ? String(p.created_at) : undefined,
      email: emailById.get(id) ?? "",
      dispatchedOrdersCount: activeOrderNumbers.length,
      activeOrderNumbers,
    };
  });

  return NextResponse.json({
    members,
    currentAdminId: auth.user.id,
  });
}

export async function POST(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const json = await parseAdminJson(request);
  if (!json.ok) return json.response;

  const parsed = createTeamMemberSchema.safeParse(json.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Dados inválidos." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();

  const { data: createdAuth, error: authError } =
    await admin.auth.admin.createUser({
      email: parsed.data.email,
      password: parsed.data.password,
      email_confirm: true,
      user_metadata: {
        full_name: parsed.data.full_name,
      },
    });

  if (authError || !createdAuth.user) {
    const msg = authError?.message?.toLowerCase() ?? "";
    const isDuplicate =
      msg.includes("already") ||
      msg.includes("registered") ||
      msg.includes("exists");

    return NextResponse.json(
      {
        error: isDuplicate
          ? "Já existe uma conta cadastrada com este e-mail."
          : `Erro ao criar usuário no Auth: ${
              authError?.message ?? "falha desconhecida"
            }.`,
      },
      { status: isDuplicate ? 409 : 400 }
    );
  }

  const userId = createdAuth.user.id;

  const { data: profileData, error: profileError } = await admin
    .from("profiles")
    .insert({
      id: userId,
      full_name: parsed.data.full_name,
      phone: parsed.data.phone || null,
      role: parsed.data.role,
      active: true,
    })
    .select("id, full_name, phone, role, active, created_at")
    .single();

  if (profileError || !profileData) {
    // Rollback Auth user to avoid orphan accounts
    await admin.auth.admin.deleteUser(userId).catch(() => {});
    return NextResponse.json(
      { error: "Erro ao gravar perfil na tabela profiles (operação revertida)." },
      { status: 500 }
    );
  }

  const member: TeamMemberRecord = {
    id: String(profileData.id),
    full_name: String(profileData.full_name),
    phone: profileData.phone ? String(profileData.phone) : "",
    role: profileData.role as Profile["role"],
    active: Boolean(profileData.active),
    created_at: profileData.created_at
      ? String(profileData.created_at)
      : undefined,
    email: createdAuth.user.email ?? parsed.data.email,
  };

  return NextResponse.json({ member }, { status: 201 });
}
