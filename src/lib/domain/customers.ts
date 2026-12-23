import type { Customer } from "@/types/database";

export function normalizePhone(phone: string): string {
  return phone.replace(/\D/g, "");
}

export function formatPhoneDisplay(phone: string): string {
  const digits = normalizePhone(phone);
  if (digits.length === 11) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return digits || phone.trim();
}

export function filterCustomersInMemory(
  customers: Customer[],
  query: string,
  limit = 8
): Customer[] {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const lower = trimmed.toLowerCase();
  const digits = normalizePhone(trimmed);

  return [...customers]
    .filter((customer) => {
      const nameMatch = customer.full_name.toLowerCase().includes(lower);
      const phoneMatch =
        digits.length >= 2 && normalizePhone(customer.phone).includes(digits);
      return nameMatch || phoneMatch;
    })
    .sort(
      (a, b) =>
        new Date(b.last_order_at).getTime() -
        new Date(a.last_order_at).getTime()
    )
    .slice(0, limit);
}

export interface CustomerUpsertInput {
  phone: string;
  fullName: string;
  neighborhoodId?: string | null;
  street?: string | null;
  addressNumber?: string | null;
  complement?: string | null;
  reference?: string | null;
  notes?: string | null;
  orderDate?: Date;
}

export interface CustomerInsertRecord {
  phone: string;
  full_name: string;
  neighborhood_id: string | null;
  street: string | null;
  address_number: string | null;
  complement: string | null;
  reference: string | null;
  notes: string | null;
  orders_count: number;
  last_order_at: string;
  updated_at: string;
}

export interface CustomerUpdatePatch {
  full_name?: string;
  neighborhood_id?: string | null;
  street?: string | null;
  address_number?: string | null;
  complement?: string | null;
  reference?: string | null;
  notes?: string | null;
  orders_count: number;
  last_order_at: string;
  updated_at: string;
}

export interface CustomerRepository {
  findByPhone(normalizedPhone: string): Promise<Customer | null>;
  insertCustomer(record: CustomerInsertRecord): Promise<Customer>;
  updateCustomer(id: string, patch: CustomerUpdatePatch): Promise<Customer>;
  search(query: string, limit?: number): Promise<Customer[]>;
}

function isGenericOrderLabel(name: string): boolean {
  const clean = name.trim();
  if (!clean) return true;
  const lower = clean.toLowerCase();
  if (lower === "balcão" || lower === "balcao" || lower === "mesa") {
    return true;
  }
  return /^mesa\s+/i.test(clean);
}

export async function upsertCustomerFromOrder(
  input: CustomerUpsertInput,
  repo: CustomerRepository
): Promise<Customer | null> {
  const normalizedPhone = normalizePhone(input.phone);
  if (normalizedPhone.length < 8) {
    return null;
  }

  const timestampIso = (input.orderDate ?? new Date()).toISOString();
  const cleanName = input.fullName.trim();
  const hasAddressUpdate = Boolean(
    input.street?.trim() || input.neighborhoodId?.trim()
  );

  const existing = await repo.findByPhone(normalizedPhone);
  if (existing) {
    const resolvedName = !isGenericOrderLabel(cleanName)
      ? cleanName
      : existing.full_name;

    const patch: CustomerUpdatePatch = {
      full_name: resolvedName,
      orders_count: Number(existing.orders_count ?? 0) + 1,
      last_order_at: timestampIso,
      updated_at: timestampIso,
    };

    if (hasAddressUpdate) {
      patch.neighborhood_id =
        input.neighborhoodId?.trim() || existing.neighborhood_id;
      patch.street = input.street?.trim() || null;
      patch.address_number = input.addressNumber?.trim() || null;
      patch.complement = input.complement?.trim() || null;
      patch.reference = input.reference?.trim() || null;
    }

    if (input.notes?.trim()) {
      patch.notes = input.notes.trim();
    }

    return repo.updateCustomer(existing.id, patch);
  }

  return repo.insertCustomer({
    phone: normalizedPhone,
    full_name: !isGenericOrderLabel(cleanName) ? cleanName : normalizedPhone,
    neighborhood_id: input.neighborhoodId?.trim() || null,
    street: input.street?.trim() || null,
    address_number: input.addressNumber?.trim() || null,
    complement: input.complement?.trim() || null,
    reference: input.reference?.trim() || null,
    notes: input.notes?.trim() || null,
    orders_count: 1,
    last_order_at: timestampIso,
    updated_at: timestampIso,
  });
}
