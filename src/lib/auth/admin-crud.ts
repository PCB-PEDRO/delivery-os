import { NextResponse } from "next/server";
import type { ZodType } from "zod";
import { requireAdminApi } from "@/lib/auth/server-admin";
import { createAdminClient } from "@/lib/supabase/admin";

export async function parseAdminJson(request: Request): Promise<
  | { ok: true; data: unknown }
  | { ok: false; response: NextResponse }
> {
  try {
    const data = await request.json();
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "JSON inválido." }, { status: 400 }),
    };
  }
}

export async function handleAdminCreate<T extends Record<string, unknown>>(
  request: Request,
  table: string,
  schema: ZodType<T>,
  responseKey: string
) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const json = await parseAdminJson(request);
  if (!json.ok) return json.response;

  const parsed = schema.safeParse(json.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Dados inválidos." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from(table)
    .insert(parsed.data as Record<string, unknown>)
    .select("*")
    .single();

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json(
        { error: "Já existe um registro com esse identificador único." },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: `Erro ao criar registro em ${table}.` },
      { status: 500 }
    );
  }

  return NextResponse.json({ [responseKey]: data }, { status: 201 });
}

export async function handleAdminUpdate<T extends Record<string, unknown>>(
  request: Request,
  table: string,
  id: string,
  schema: ZodType<T>,
  responseKey: string
) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const json = await parseAdminJson(request);
  if (!json.ok) return json.response;

  const parsed = schema.safeParse(json.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Dados inválidos." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from(table)
    .update(parsed.data as Record<string, unknown>)
    .eq("id", id)
    .select("*")
    .single();

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json(
        { error: "Já existe um registro com esse identificador único." },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: `Erro ao atualizar registro em ${table}.` },
      { status: 500 }
    );
  }

  return NextResponse.json({ [responseKey]: data });
}

export async function handleAdminDelete(table: string, id: string) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  const { error } = await admin.from(table).delete().eq("id", id);

  if (error) {
    return NextResponse.json(
      { error: `Erro ao excluir registro em ${table}.` },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true });
}
