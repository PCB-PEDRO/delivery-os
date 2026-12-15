import { z } from "zod";
import { formatBRL, roundCurrency } from "@/lib/utils/currency";
import type {
  CashMovementType,
  CashRegister,
  CashRegisterMovement,
  CashRegisterSummary,
  ChannelBreakdownEntry,
  Order,
  OrderPaymentStatus,
  OrderStatus,
  SalesChannel,
} from "@/types/database";

export const openCashRegisterSchema = z.object({
  openingBalance: z
    .number({ invalid_type_error: "Informe um valor válido para o fundo de troco." })
    .min(0, "O fundo de troco não pode ser negativo.")
    .max(999999, "Valor muito alto."),
  notes: z.string().trim().max(300).optional(),
});

export const cashMovementSchema = z.object({
  type: z.enum(["SUPPLY", "WITHDRAWAL"]),
  amount: z
    .number({ invalid_type_error: "Informe um valor válido." })
    .positive("O valor da movimentação deve ser maior que zero.")
    .max(999999, "Valor muito alto."),
  reason: z
    .string()
    .trim()
    .min(2, "Informe o motivo da movimentação.")
    .max(200, "Motivo muito longo."),
});

export const closeCashRegisterSchema = z.object({
  countedCash: z
    .number({ invalid_type_error: "Informe o valor conferido na gaveta." })
    .min(0, "O valor conferido não pode ser negativo.")
    .max(999999, "Valor muito alto."),
  notes: z.string().trim().max(500).optional(),
});

export function classifySalesChannel(
  order: Pick<Order, "origin" | "delivery_type">
): SalesChannel {
  if (order.origin === "IFOOD") {
    return "IFOOD";
  }
  if (order.origin === "99FOOD") {
    return "99FOOD";
  }
  if (order.delivery_type === "DELIVERY") {
    return "OWN_DELIVERY";
  }
  return "LOCAL";
}

function emptyBreakdown(): ChannelBreakdownEntry {
  return { count: 0, total: 0 };
}

function addEntry(entry: ChannelBreakdownEntry, amount: number): void {
  entry.count += 1;
  entry.total = roundCurrency(entry.total + amount);
}

export function calculateCashRegisterSummary(params: {
  openingBalance: number;
  orders: Pick<
    Order,
    | "id"
    | "origin"
    | "delivery_type"
    | "status"
    | "payment_method"
    | "payment_status"
    | "subtotal"
    | "delivery_fee"
    | "discount_amount"
    | "total"
  >[];
  movements: Pick<CashRegisterMovement, "type" | "amount">[];
  countedCash?: number | null;
}): CashRegisterSummary {
  const openingBalance = roundCurrency(Math.max(0, params.openingBalance));

  const channels = {
    own_delivery: emptyBreakdown(),
    ifood: emptyBreakdown(),
    ninety_nine_food: emptyBreakdown(),
    local: emptyBreakdown(),
  };

  const payments = {
    CASH: emptyBreakdown(),
    PIX: emptyBreakdown(),
    CARD_ON_DELIVERY: emptyBreakdown(),
  };

  const cancelled = emptyBreakdown();
  const openTabs = emptyBreakdown();

  let completedOrdersCount = 0;
  let inProgressCount = 0;
  let grossRevenue = 0;
  let totalDeliveryFees = 0;
  let totalDiscounts = 0;
  let cashSalesPaid = 0;

  for (const order of params.orders) {
    const orderTotal = roundCurrency(Number(order.total ?? 0));

    if (order.status === "CANCELLED") {
      addEntry(cancelled, orderTotal);
      continue;
    }

    if (order.payment_status === "PAY_LATER") {
      addEntry(openTabs, orderTotal);
      continue;
    }

    const isPaidOrConcluded =
      order.payment_status === "PAID" ||
      order.status === "CONCLUDED" ||
      order.origin === "IFOOD" ||
      order.origin === "99FOOD";

    if (!isPaidOrConcluded) {
      inProgressCount += 1;
      continue;
    }

    completedOrdersCount += 1;
    grossRevenue = roundCurrency(grossRevenue + orderTotal);
    totalDeliveryFees = roundCurrency(
      totalDeliveryFees + Number(order.delivery_fee ?? 0)
    );
    totalDiscounts = roundCurrency(
      totalDiscounts + Number(order.discount_amount ?? 0)
    );

    const channel = classifySalesChannel(order);
    if (channel === "OWN_DELIVERY") {
      addEntry(channels.own_delivery, orderTotal);
    } else if (channel === "IFOOD") {
      addEntry(channels.ifood, orderTotal);
    } else if (channel === "99FOOD") {
      addEntry(channels.ninety_nine_food, orderTotal);
    } else {
      addEntry(channels.local, orderTotal);
    }

    if (order.payment_method === "CASH") {
      addEntry(payments.CASH, orderTotal);
      cashSalesPaid = roundCurrency(cashSalesPaid + orderTotal);
    } else if (order.payment_method === "PIX") {
      addEntry(payments.PIX, orderTotal);
    } else if (order.payment_method === "CARD_ON_DELIVERY") {
      addEntry(payments.CARD_ON_DELIVERY, orderTotal);
    }
  }

  let suppliesCount = 0;
  let totalSupplies = 0;
  let withdrawalsCount = 0;
  let totalWithdrawals = 0;

  for (const mov of params.movements) {
    const amount = roundCurrency(Number(mov.amount ?? 0));
    if (mov.type === "SUPPLY") {
      suppliesCount += 1;
      totalSupplies = roundCurrency(totalSupplies + amount);
    } else if (mov.type === "WITHDRAWAL") {
      withdrawalsCount += 1;
      totalWithdrawals = roundCurrency(totalWithdrawals + amount);
    }
  }

  const averageTicket =
    completedOrdersCount > 0
      ? roundCurrency(grossRevenue / completedOrdersCount)
      : 0;

  const expectedCash = roundCurrency(
    openingBalance + cashSalesPaid + totalSupplies - totalWithdrawals
  );

  const countedCash =
    params.countedCash !== null && params.countedCash !== undefined
      ? roundCurrency(params.countedCash)
      : null;

  const cashDifference =
    countedCash !== null ? roundCurrency(countedCash - expectedCash) : null;

  return {
    completed_orders_count: completedOrdersCount,
    in_progress_count: inProgressCount,
    gross_revenue: grossRevenue,
    average_ticket: averageTicket,
    total_delivery_fees: totalDeliveryFees,
    total_discounts: totalDiscounts,
    channels,
    payments,
    cancelled,
    open_tabs: openTabs,
    movements: {
      supplies_count: suppliesCount,
      total_supplies: totalSupplies,
      withdrawals_count: withdrawalsCount,
      total_withdrawals: totalWithdrawals,
    },
    drawer: {
      opening_balance: openingBalance,
      cash_sales_paid: cashSalesPaid,
      total_supplies: totalSupplies,
      total_withdrawals: totalWithdrawals,
      expected_cash: expectedCash,
      counted_cash: countedCash,
      cash_difference: cashDifference,
    },
  };
}

export interface BlockingOrderForCashClose {
  id: string;
  displayNumber: number;
  customerName: string;
  status: OrderStatus;
  paymentStatus: OrderPaymentStatus;
  total: number;
}

export function isOrderBlockingCashClose(
  order: Pick<
    Order,
    "status" | "payment_status" | "origin"
  >
): boolean {
  if (order.status === "CANCELLED") {
    return false;
  }

  if (order.status !== "CONCLUDED") {
    return true;
  }

  const paymentStatus = order.payment_status ?? "PENDING";
  if (paymentStatus === "PAY_LATER") {
    return true;
  }

  if (
    paymentStatus !== "PAID" &&
    order.origin !== "IFOOD" &&
    order.origin !== "99FOOD"
  ) {
    return true;
  }

  return false;
}

export function findBlockingOrdersForCashClose(
  orders: Pick<
    Order,
    | "id"
    | "display_number"
    | "customer_name"
    | "status"
    | "payment_status"
    | "origin"
    | "total"
  >[]
): BlockingOrderForCashClose[] {
  return orders
    .filter((order) => isOrderBlockingCashClose(order))
    .map((order) => ({
      id: order.id,
      displayNumber: Number(order.display_number ?? 0),
      customerName: order.customer_name || "Cliente",
      status: order.status,
      paymentStatus: (order.payment_status ?? "PENDING") as OrderPaymentStatus,
      total: roundCurrency(Number(order.total ?? 0)),
    }))
    .sort((a, b) => a.displayNumber - b.displayNumber);
}

export function buildBlockingOrdersMessage(
  blockingOrders: BlockingOrderForCashClose[]
): string {
  const count = blockingOrders.length;
  const shown = blockingOrders
    .slice(0, 8)
    .map((o) => `#${o.displayNumber}`)
    .join(", ");
  const extra = count > 8 ? ` e mais ${count - 8}` : "";
  return `Não é possível fechar o caixa: existem ${count} pedido(s)/comanda(s) em aberto (${shown}${extra}). Finalize ou cancele todos no KDS antes de fechar.`;
}

export interface CashRegisterRepository {
  getOpenRegister(): Promise<CashRegister | null>;
  createOpenRegister(input: {
    opening_balance: number;
    opened_by: string;
    notes: string | null;
  }): Promise<CashRegister>;
  insertMovement(input: {
    cash_register_id: string;
    type: CashMovementType;
    amount: number;
    reason: string;
    created_by: string;
  }): Promise<CashRegisterMovement>;
  getRegisterOrders(cashRegisterId: string): Promise<Order[]>;
  getBlockingOrders?(): Promise<Order[]>;
  getRegisterMovements(
    cashRegisterId: string
  ): Promise<CashRegisterMovement[]>;
  closeRegister(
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
  ): Promise<CashRegister>;
}

export async function openCashRegisterService(
  rawBody: unknown,
  userId: string,
  repo: CashRegisterRepository
): Promise<
  | { ok: true; status: 201; data: { register: CashRegister } }
  | { ok: false; status: 400 | 409; error: string }
> {
  const parsed = openCashRegisterSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      error: parsed.error.issues[0]?.message ?? "Dados inválidos para abertura.",
    };
  }

  const existingOpen = await repo.getOpenRegister();
  if (existingOpen) {
    return {
      ok: false,
      status: 409,
      error: "Já existe um caixa aberto no momento.",
    };
  }

  const register = await repo.createOpenRegister({
    opening_balance: roundCurrency(parsed.data.openingBalance),
    opened_by: userId,
    notes: parsed.data.notes?.trim() || null,
  });

  return { ok: true, status: 201, data: { register } };
}

export function calculateAvailableDrawerCash(params: {
  openingBalance: number;
  orders: Parameters<typeof calculateCashRegisterSummary>[0]["orders"];
  movements: Pick<CashRegisterMovement, "type" | "amount">[];
}): number {
  const summary = calculateCashRegisterSummary({
    openingBalance: params.openingBalance,
    orders: params.orders,
    movements: params.movements,
  });
  return roundCurrency(summary.drawer.expected_cash);
}

export async function recordCashMovementService(
  rawBody: unknown,
  userId: string,
  repo: CashRegisterRepository
): Promise<
  | { ok: true; status: 201; data: { movement: CashRegisterMovement } }
  | { ok: false; status: 400 | 409; error: string }
> {
  const parsed = cashMovementSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      error:
        parsed.error.issues[0]?.message ?? "Dados de movimentação inválidos.",
    };
  }

  const openRegister = await repo.getOpenRegister();
  if (!openRegister) {
    return {
      ok: false,
      status: 409,
      error: "Não há nenhum caixa aberto para registrar movimentação.",
    };
  }

  const amount = roundCurrency(parsed.data.amount);
  if (amount <= 0) {
    return {
      ok: false,
      status: 400,
      error: "O valor da movimentação deve ser maior que zero.",
    };
  }

  if (parsed.data.type === "WITHDRAWAL") {
    const [orders, movements] = await Promise.all([
      repo.getRegisterOrders(openRegister.id),
      repo.getRegisterMovements(openRegister.id),
    ]);

    const availableCash = Math.max(
      0,
      calculateAvailableDrawerCash({
        openingBalance: openRegister.opening_balance,
        orders,
        movements,
      })
    );

    if (amount > availableCash + 0.001) {
      return {
        ok: false,
        status: 400,
        error: `Valor excede o saldo disponível em caixa (${formatBRL(availableCash)}).`,
      };
    }
  }

  const movement = await repo.insertMovement({
    cash_register_id: openRegister.id,
    type: parsed.data.type,
    amount,
    reason: parsed.data.reason.trim(),
    created_by: userId,
  });

  return { ok: true, status: 201, data: { movement } };
}

export async function closeCashRegisterService(
  rawBody: unknown,
  userId: string,
  repo: CashRegisterRepository,
  now: Date = new Date()
): Promise<
  | { ok: true; status: 200; data: { register: CashRegister } }
  | {
      ok: false;
      status: 400 | 409;
      error: string;
      blockingOrders?: BlockingOrderForCashClose[];
    }
> {
  const parsed = closeCashRegisterSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      error:
        parsed.error.issues[0]?.message ?? "Dados de fechamento inválidos.",
    };
  }

  const openRegister = await repo.getOpenRegister();
  if (!openRegister) {
    return {
      ok: false,
      status: 409,
      error: "Não há nenhum caixa aberto para fechar.",
    };
  }

  const [orders, movements, globalCandidates] = await Promise.all([
    repo.getRegisterOrders(openRegister.id),
    repo.getRegisterMovements(openRegister.id),
    repo.getBlockingOrders ? repo.getBlockingOrders() : Promise.resolve([]),
  ]);

  const combinedById = new Map<string, Order>();
  for (const ord of orders) {
    combinedById.set(ord.id, ord);
  }
  for (const ord of globalCandidates) {
    combinedById.set(ord.id, ord);
  }

  const blockingOrders = findBlockingOrdersForCashClose(
    Array.from(combinedById.values())
  );

  if (blockingOrders.length > 0) {
    return {
      ok: false,
      status: 409,
      error: buildBlockingOrdersMessage(blockingOrders),
      blockingOrders,
    };
  }

  const countedCash = roundCurrency(parsed.data.countedCash);
  const summary = calculateCashRegisterSummary({
    openingBalance: openRegister.opening_balance,
    orders,
    movements,
    countedCash,
  });

  const mergedNotes = parsed.data.notes?.trim() || openRegister.notes || null;

  const closedRegister = await repo.closeRegister(openRegister.id, {
    closed_by: userId,
    closed_at: now.toISOString(),
    expected_cash: summary.drawer.expected_cash,
    counted_cash: countedCash,
    cash_difference: summary.drawer.cash_difference ?? 0,
    summary_json: summary,
    notes: mergedNotes,
  });

  return { ok: true, status: 200, data: { register: closedRegister } };
}
