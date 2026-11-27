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

export async function getOpenCashRegisterStatusServer(): Promise<{
  enforced: boolean;
  openCashRegisterId: string | null;
}> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("cash_registers")
      .select("id")
      .eq("status", "OPEN")
      .limit(1)
      .maybeSingle();

    if (error) {
      if (isMissingCashRegisterTableError(error)) {
        return { enforced: false, openCashRegisterId: null };
      }
      throw error;
    }

    return {
      enforced: true,
      openCashRegisterId: data?.id ? String(data.id) : null,
    };
  } catch (err) {
    if (isMissingCashRegisterTableError(err)) {
      return { enforced: false, openCashRegisterId: null };
    }
    console.warn("[cash-register] Open status check failed:", err);
    return { enforced: false, openCashRegisterId: null };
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
      .limit(1)
      .maybeSingle();

    if (error) throw error;
    if (!data) return null;
    return normalizeCashRegister(data as Record<string, unknown>);
  }

  async getRegisterById(id: string): Promise<CashRegister | null> {
    const { data, error } = await this.client
      .from("cash_registers")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (error) throw error;
    if (!data) return null;
    return normalizeCashRegister(data as Record<string, unknown>);
  }

  async listRecentClosedRegisters(limit = 15): Promise<CashRegister[]> {
    const { data, error } = await this.client
      .from("cash_registers")
      .select("*")
      .eq("status", "CLOSED")
      .order("closed_at", { ascending: false })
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

    if (error) throw error;
    return (data ?? []).map((row) =>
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

    if (error) throw error;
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

  async getProfileNamesMap(ids: (string | null | undefined)[]): Promise<
    Record<string, string>
  > {
    const uniqueIds = Array.from(
      new Set(ids.filter((id): id is string => Boolean(id)))
    );
    if (uniqueIds.length === 0) return {};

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
  }
}
