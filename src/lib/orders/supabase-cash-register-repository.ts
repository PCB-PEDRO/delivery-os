import type { CashRegisterRepository } from "@/lib/domain/cash-register";
import { createAdminClient } from "@/lib/supabase/admin";
import type {
  CashMovementType,
  CashRegister,
  CashRegisterMovement,
  CashRegisterSummary,
  Order,
} from "@/types/database";

export function isMissingCashRegisterTableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error ? String(error.code) : "";
  const message = "message" in error ? String(error.message) : "";
  return (
    code === "PGRST205" ||
    code === "42P01" ||
    code === "42703" ||
    code === "PGRST204" ||
    message.includes("Could not find the table") ||
    message.includes("does not exist")
  );
}

export function formatDatabaseError(error: unknown): string {
  if (!error) return "Erro desconhecido no banco de dados.";
  if (error instanceof Error) return error.message;
  if (typeof error === "object") {
    const code = "code" in error && error.code ? `[${String(error.code)}] ` : "";
    const message =
      "message" in error && error.message
        ? String(error.message)
        : "Falha ao consultar banco de dados.";
    const hint =
      "hint" in error && error.hint ? ` (${String(error.hint)})` : "";
    return `${code}${message}${hint}`;
  }
  return String(error);
}

function normalizeCashRegister(row: Record<string, unknown>): CashRegister {
  return {
    ...(row as unknown as CashRegister),
    opening_balance: Number(row.opening_balance ?? 0),
    expected_cash:
      row.expected_cash !== null && row.expected_cash !== undefined
        ? Number(row.expected_cash)
        : null,
    counted_cash:
      row.counted_cash !== null && row.counted_cash !== undefined
        ? Number(row.counted_cash)
        : null,
    cash_difference:
      row.cash_difference !== null && row.cash_difference !== undefined
        ? Number(row.cash_difference)
        : null,
    summary_json: (row.summary_json as CashRegisterSummary | null) ?? null,
  };
}

function normalizeMovement(row: Record<string, unknown>): CashRegisterMovement {
  return {
    ...(row as unknown as CashRegisterMovement),
    amount: Number(row.amount ?? 0),
  };
}

function normalizeOrderRow(row: Record<string, unknown>): Order {
  return {
    ...(row as unknown as Order),
    display_number: Number(row.display_number ?? 0),
    discount_amount: Number(row.discount_amount ?? 0),
    subtotal: Number(row.subtotal ?? 0),
    delivery_fee: Number(row.delivery_fee ?? 0),
    total: Number(row.total ?? 0),
    payment_status: (row.payment_status as Order["payment_status"]) ?? "PENDING",
    change_for:
      row.change_for !== null && row.change_for !== undefined
        ? Number(row.change_for)
        : null,
    courier_fee:
      row.courier_fee !== null && row.courier_fee !== undefined
        ? Number(row.courier_fee)
        : null,
  };
}

/**
 * Checks if there is an OPEN cash register in Supabase.
 * Strictly FAIL-CLOSED: if no row is OPEN or any query/config error happens,
 * returns { isOpen: false, openCashRegisterId: null }.
 */
export async function getOpenCashRegisterStatusServer(): Promise<{
  isOpen: boolean;
  openCashRegisterId: string | null;
}> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("cash_registers")
      .select("id")
      .eq("status", "OPEN")
      .order("opened_at", { ascending: false })
      .limit(1);

    if (error) {
      console.error(
        "[cash-register] Open status check failed (fail-closed):",
        error
      );
      return { isOpen: false, openCashRegisterId: null };
    }

    const row = Array.isArray(data) ? data[0] : null;
    const openId = row?.id ? String(row.id) : null;
    return {
      isOpen: Boolean(openId),
      openCashRegisterId: openId,
    };
  } catch (err) {
    console.error(
      "[cash-register] Open status check threw exception (fail-closed):",
      err
    );
    return { isOpen: false, openCashRegisterId: null };
  }
}

export class SupabaseCashRegisterRepository implements CashRegisterRepository {
  private get client() {
    return createAdminClient();
  }

  async getOpenRegister(): Promise<CashRegister | null> {
    const { data, error } = await this.client
      .from("cash_registers")
      .select("*")
      .eq("status", "OPEN")
      .order("opened_at", { ascending: false })
      .limit(1);

    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : null;
    if (!row) return null;
    return normalizeCashRegister(row as Record<string, unknown>);
  }

  async getRegisterById(id: string): Promise<CashRegister | null> {
    const { data, error } = await this.client
      .from("cash_registers")
      .select("*")
      .eq("id", id)
      .limit(1);

    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : null;
    if (!row) return null;
    return normalizeCashRegister(row as Record<string, unknown>);
  }

  async listRecentClosedRegisters(limit = 15): Promise<CashRegister[]> {
    const { data, error } = await this.client
      .from("cash_registers")
      .select("*")
      .eq("status", "CLOSED")
      .order("closed_at", { ascending: false, nullsFirst: false })
      .order("opened_at", { ascending: false })
      .limit(limit);

    if (error) throw error;
    return (data ?? []).map((row) =>
      normalizeCashRegister(row as Record<string, unknown>)
    );
  }

  async createOpenRegister(input: {
    opening_balance: number;
    opened_by: string;
    notes: string | null;
  }): Promise<CashRegister> {
    const { data, error } = await this.client
      .from("cash_registers")
      .insert({
        status: "OPEN",
        opening_balance: input.opening_balance,
        opened_by: input.opened_by,
        notes: input.notes,
      })
      .select("*")
      .single();

    if (error || !data) {
      throw error ?? new Error("Erro ao abrir caixa.");
    }
    return normalizeCashRegister(data as Record<string, unknown>);
  }

  async insertMovement(input: {
    cash_register_id: string;
    type: CashMovementType;
    amount: number;
    reason: string;
    created_by: string;
  }): Promise<CashRegisterMovement> {
    const { data, error } = await this.client
      .from("cash_register_movements")
      .insert(input)
      .select("*")
      .single();

    if (error || !data) {
      throw error ?? new Error("Erro ao registrar movimentação de caixa.");
    }
    return normalizeMovement(data as Record<string, unknown>);
  }

  async getRegisterOrders(cashRegisterId: string): Promise<Order[]> {
    const { data, error } = await this.client
      .from("orders")
      .select("*")
      .eq("cash_register_id", cashRegisterId)
      .order("created_at", { ascending: true });

    if (error) {
      if (isMissingCashRegisterTableError(error)) {
        console.warn(
          "[cash-register] orders.cash_register_id missing, returning empty orders:",
          error
        );
        return [];
      }
      throw error;
    }
    return (data ?? []).map((row) =>
      normalizeOrderRow(row as Record<string, unknown>)
    );
  }

  async getBlockingOrders(): Promise<Order[]> {
    const primaryRes = await this.client
      .from("orders")
      .select("*")
      .neq("status", "CANCELLED")
      .or("status.neq.CONCLUDED,payment_status.neq.PAID")
      .order("created_at", { ascending: true })
      .limit(200);

    if (primaryRes.error) {
      if (primaryRes.error.code === "42703") {
        // Fallback before migration 0003 adds orders.payment_status
        const legacyRes = await this.client
          .from("orders")
          .select("*")
          .neq("status", "CANCELLED")
          .neq("status", "CONCLUDED")
          .order("created_at", { ascending: true })
          .limit(200);
        if (legacyRes.error) throw legacyRes.error;
        return (legacyRes.data ?? []).map((row) =>
          normalizeOrderRow(row as Record<string, unknown>)
        );
      }
      throw primaryRes.error;
    }

    return (primaryRes.data ?? []).map((row) =>
      normalizeOrderRow(row as Record<string, unknown>)
    );
  }

  async getRegisterMovements(
    cashRegisterId: string
  ): Promise<CashRegisterMovement[]> {
    const { data, error } = await this.client
      .from("cash_register_movements")
      .select("*")
      .eq("cash_register_id", cashRegisterId)
      .order("created_at", { ascending: false });

    if (error) {
      if (isMissingCashRegisterTableError(error)) {
        console.warn(
          "[cash-register] cash_register_movements query skipped:",
          error
        );
        return [];
      }
      throw error;
    }
    return (data ?? []).map((row) =>
      normalizeMovement(row as Record<string, unknown>)
    );
  }

  async closeRegister(
    cashRegisterId: string,
    payload: {
      closed_by: string;
      closed_at: string;
      expected_cash: number;
      counted_cash: number;
      cash_difference: number;
      summary_json: CashRegisterSummary;
      notes: string | null;
    }
  ): Promise<CashRegister> {
    const { data, error } = await this.client
      .from("cash_registers")
      .update({
        status: "CLOSED",
        closed_by: payload.closed_by,
        closed_at: payload.closed_at,
        expected_cash: payload.expected_cash,
        counted_cash: payload.counted_cash,
        cash_difference: payload.cash_difference,
        summary_json: payload.summary_json,
        notes: payload.notes,
      })
      .eq("id", cashRegisterId)
      .eq("status", "OPEN")
      .select("*")
      .single();

    if (error || !data) {
      throw error ?? new Error("Erro ao fechar caixa.");
    }
    return normalizeCashRegister(data as Record<string, unknown>);
  }

  async getProfileNamesMap(
    ids: (string | null | undefined)[]
  ): Promise<Record<string, string>> {
    const uniqueIds = Array.from(
      new Set(ids.filter((id): id is string => Boolean(id)))
    );
    if (uniqueIds.length === 0) return {};

    try {
      const { data, error } = await this.client
        .from("profiles")
        .select("id, full_name")
        .in("id", uniqueIds);

      if (error || !data) return {};
      const map: Record<string, string> = {};
      for (const row of data) {
        map[String(row.id)] = String(row.full_name ?? "Operador");
      }
      return map;
    } catch {
      return {};
    }
  }
}
