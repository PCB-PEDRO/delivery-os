import {
  normalizePhone,
  upsertCustomerFromOrder,
  type CustomerInsertRecord,
  type CustomerRepository,
  type CustomerUpdatePatch,
  type CustomerUpsertInput,
} from "@/lib/domain/customers";
import { createAdminClient } from "@/lib/supabase/admin";
import { sanitizePostgrestSearchTerm } from "@/lib/utils/security";
import type { Customer } from "@/types/database";

function isMissingCustomersTableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error ? String(error.code) : "";
  const message = "message" in error ? String(error.message) : "";
  return (
    code === "PGRST205" ||
    code === "42P01" ||
    message.includes("Could not find the table") ||
    message.includes("does not exist")
  );
}

function mapCustomerRow(
  row: Record<string, unknown> & {
    neighborhoods?: { name?: string | null } | null;
  }
): Customer {
  const { neighborhoods, ...rest } = row;
  return {
    ...(rest as unknown as Customer),
    orders_count: Number(rest.orders_count ?? 1),
    neighborhood_name: neighborhoods?.name ?? null,
  };
}

export class SupabaseCustomerRepository implements CustomerRepository {
  private get client() {
    return createAdminClient();
  }

  async findByPhone(normalizedPhone: string): Promise<Customer | null> {
    const { data, error } = await this.client
      .from("customers")
      .select("*")
      .eq("phone", normalizedPhone)
      .maybeSingle();

    if (error) throw error;
    if (!data) return null;
    return mapCustomerRow(data as Record<string, unknown>);
  }

  async insertCustomer(record: CustomerInsertRecord): Promise<Customer> {
    const { data, error } = await this.client
      .from("customers")
      .insert(record)
      .select("*")
      .single();

    if (error || !data) {
      throw error ?? new Error("Erro ao cadastrar cliente.");
    }
    return mapCustomerRow(data as Record<string, unknown>);
  }

  async updateCustomer(
    id: string,
    patch: CustomerUpdatePatch
  ): Promise<Customer> {
    const { data, error } = await this.client
      .from("customers")
      .update(patch)
      .eq("id", id)
      .select("*")
      .single();

    if (error || !data) {
      throw error ?? new Error("Erro ao atualizar cliente.");
    }
    return mapCustomerRow(data as Record<string, unknown>);
  }

  async search(query: string, limit = 8): Promise<Customer[]> {
    const cleanText = sanitizePostgrestSearchTerm(query, 80);
    const digits = normalizePhone(query).slice(0, 20);
    const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 20);

    if (cleanText.length < 2 && digits.length < 2) {
      return [];
    }

    const filters: string[] = [];
    if (digits.length >= 2) {
      filters.push(`phone.ilike.%${digits}%`);
    }
    if (cleanText.length >= 2) {
      filters.push(`full_name.ilike.%${cleanText}%`);
    }

    const { data, error } = await this.client
      .from("customers")
      .select("*, neighborhoods(name)")
      .or(filters.join(","))
      .order("last_order_at", { ascending: false })
      .limit(safeLimit);

    if (error) {
      if (isMissingCustomersTableError(error)) {
        return [];
      }
      throw error;
    }

    return (data ?? []).map((row) =>
      mapCustomerRow(
        row as Record<string, unknown> & {
          neighborhoods?: { name?: string | null } | null;
        }
      )
    );
  }
}

export async function safeUpsertCustomerFromOrder(
  input: CustomerUpsertInput,
  repo?: CustomerRepository
): Promise<Customer | null> {
  try {
    const repository = repo ?? new SupabaseCustomerRepository();
    return await upsertCustomerFromOrder(input, repository);
  } catch (err) {
    console.warn("[customers] Non-blocking customer upsert skipped:", err);
    return null;
  }
}
