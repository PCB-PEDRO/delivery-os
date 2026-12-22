"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  CheckCircle2,
  ExternalLink,
  Lock,
  Printer,
  RefreshCw,
  Unlock,
  Wallet,
} from "lucide-react";
import { printUrlViaHiddenIframe } from "@/components/admin/silent-iframe-printer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BottomSheetModal } from "@/components/ui/modal-sheet";
import type { BlockingOrderForCashClose } from "@/lib/domain/cash-register";
import {
  formatMaceioDateTime,
  getOrderStatusLabel,
} from "@/lib/domain/order-status";
import { formatBRL, roundCurrency } from "@/lib/utils/currency";
import type {
  CashMovementType,
  CashRegister,
  CashRegisterMovement,
  CashRegisterSummary,
} from "@/types/database";

interface CashRegisterResponse {
  migrationMissing?: boolean;
  openCashRegister?: CashRegister | null;
  openRegister: CashRegister | null;
  liveSummary: CashRegisterSummary | null;
  blockingOrders?: BlockingOrderForCashClose[];
  movements: CashRegisterMovement[];
  history?: CashRegister[];
  recentClosed: CashRegister[];
  operatorNames: Record<string, string>;
  error?: string;
  detail?: string;
}

export function CashRegisterManager() {
  const [data, setData] = React.useState<CashRegisterResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [printToast, setPrintToast] = React.useState<string | null>(null);
  const [printError, setPrintError] = React.useState<{
    message: string;
    url: string;
    label: string;
  } | null>(null);
  const [printingUrl, setPrintingUrl] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const triggerSilentReceiptPrint = React.useCallback(
    async (url: string, label: string) => {
      if (printingUrl) return;
      setPrintingUrl(url);
      setPrintError(null);
      setPrintToast(`Imprimindo ${label}...`);
      try {
        const res = await printUrlViaHiddenIframe(url);
        if (!res.ok) {
          setPrintToast(null);
          setPrintError({ message: res.error, url, label });
        } else {
          setTimeout(() => setPrintToast(null), 2500);
        }
      } finally {
        setPrintingUrl(null);
      }
    },
    [printingUrl]
  );

  // Open register form
  const [openingBalanceStr, setOpeningBalanceStr] = React.useState("0");
  const [openNotes, setOpenNotes] = React.useState("");

  // Movement modal
  const [movementType, setMovementType] =
    React.useState<CashMovementType | null>(null);
  const [movementAmountStr, setMovementAmountStr] = React.useState("");
  const [movementReason, setMovementReason] = React.useState("");

  // Close register modal
  const [closeModalOpen, setCloseModalOpen] = React.useState(false);
  const [countedCashStr, setCountedCashStr] = React.useState("");
  const [closeNotes, setCloseNotes] = React.useState("");
  const [blockingOrders, setBlockingOrders] = React.useState<
    BlockingOrderForCashClose[]
  >([]);

  const fetchCashRegister = React.useCallback(async () => {
    try {
      setError(null);
      const res = await fetch(`/api/admin/cash-register?_t=${Date.now()}`, {
        cache: "no-store",
      });
      const body = (await res.json()) as CashRegisterResponse;
      if (!res.ok) {
        setError(
          body.error ??
            (body.detail
              ? `Erro ao carregar estado do caixa: ${body.detail}`
              : "Erro ao carregar estado do caixa.")
        );
        return;
      }
      setData(body);
      setBlockingOrders(body.blockingOrders ?? []);
    } catch {
      setError("Erro de conexão ao buscar dados do caixa.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    fetchCashRegister();
  }, [fetchCashRegister]);

  const parseCurrencyInput = (raw: string): number => {
    const normalized = raw.trim().replace(",", ".");
    if (!normalized) return Number.NaN;
    return roundCurrency(Number(normalized));
  };

  const handleOpenRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const openingBalance = parseCurrencyInput(openingBalanceStr);
    if (Number.isNaN(openingBalance) || openingBalance < 0) {
      setError("Informe um valor válido para o fundo de troco.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/cash-register/open", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          openingBalance,
          notes: openNotes.trim() || undefined,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(body.error ?? "Não foi possível abrir o caixa.");
        return;
      }
      setOpeningBalanceStr("0");
      setOpenNotes("");
      await fetchCashRegister();
    } catch {
      setError("Erro de conexão ao abrir caixa.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!movementType || submitting) return;
    const amount = parseCurrencyInput(movementAmountStr);
    if (Number.isNaN(amount) || amount <= 0) {
      setError("Informe um valor maior que zero.");
      return;
    }
    if (
      movementType === "WITHDRAWAL" &&
      amount > availableDrawerCash + 0.001
    ) {
      setError(
        `Valor excede o saldo disponível em caixa (${formatBRL(availableDrawerCash)}).`
      );
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/cash-register/movement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: movementType,
          amount,
          reason: movementReason.trim(),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(body.error ?? "Não foi possível registrar movimentação.");
        return;
      }
      setMovementType(null);
      setMovementAmountStr("");
      setMovementReason("");
      await fetchCashRegister();
    } catch {
      setError("Erro de conexão ao registrar movimentação.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const countedCash = parseCurrencyInput(countedCashStr);
    if (Number.isNaN(countedCash) || countedCash < 0) {
      setError("Informe o valor conferido na gaveta.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/cash-register/close", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          countedCash,
          notes: closeNotes.trim() || undefined,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        register?: CashRegister;
        blockingOrders?: BlockingOrderForCashClose[];
        error?: string;
      };
      if (!res.ok || !body.register) {
        if (Array.isArray(body.blockingOrders)) {
          setBlockingOrders(body.blockingOrders);
        }
        setError(body.error ?? "Não foi possível fechar o caixa.");
        return;
      }

      setCloseModalOpen(false);
      setCountedCashStr("");
      setCloseNotes("");
      await fetchCashRegister();
      void triggerSilentReceiptPrint(
        `/admin/caixa/${body.register.id}/cupom`,
        "Fechamento 80mm"
      );
    } catch {
      setError("Erro de conexão ao fechar caixa.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-black/10 bg-white p-10 text-center text-sm text-gray-500">
        Carregando controle de caixa...
      </div>
    );
  }

  const openReg = data?.openCashRegister ?? data?.openRegister ?? null;
  const live = data?.liveSummary ?? null;
  const movements = data?.movements ?? [];
  const recentClosed = data?.history ?? data?.recentClosed ?? [];
  const names = data?.operatorNames ?? {};
  const availableDrawerCash = Math.max(
    0,
    roundCurrency(live?.drawer.expected_cash ?? openReg?.opening_balance ?? 0)
  );
  const parsedMovementAmount = parseCurrencyInput(movementAmountStr);
  const withdrawalExceedsBalance =
    movementType === "WITHDRAWAL" &&
    (availableDrawerCash <= 0 ||
      (!Number.isNaN(parsedMovementAmount) &&
        parsedMovementAmount > availableDrawerCash + 0.001));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 rounded-xl border border-black/10 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold text-gray-900">
              Controle de Caixa
            </h1>
            <Badge variant={openReg ? "success" : "danger"}>
              {openReg ? "Caixa Aberto (Loja Operando)" : "Caixa Fechado (Vitrine Pausada)"}
            </Badge>
          </div>
          <p className="mt-0.5 text-xs text-gray-500">
            A vitrine pública aceita pedidos apenas enquanto houver um caixa aberto.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => fetchCashRegister()}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Atualizar
        </Button>
      </div>

      {data?.migrationMissing ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900">
          Execute a migração{" "}
          <code>supabase/migrations/0005_cash_register.sql</code> no SQL Editor
          do Supabase para ativar a tabela de caixas.
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700"
        >
          {error}
        </div>
      ) : null}

      {printToast ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-900"
        >
          <Printer className="h-4 w-4 shrink-0 text-emerald-700" />
          <span>{printToast}</span>
        </div>
      ) : null}

      {printError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-900"
        >
          <span>Erro na impressão ({printError.label}): {printError.message}</span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                void triggerSilentReceiptPrint(printError.url, printError.label)
              }
              className="h-7 border-rose-300 bg-white px-2.5 text-[11px] font-semibold text-rose-800 hover:bg-rose-100"
            >
              Tentar novamente
            </Button>
            <button
              type="button"
              onClick={() => setPrintError(null)}
              className="text-[11px] underline text-rose-700 cursor-pointer"
            >
              Fechar
            </button>
          </div>
        </div>
      ) : null}

      {/* Open or Closed Panel */}
      {!openReg ? (
        <section className="rounded-xl border border-black/10 bg-white p-6 shadow-xs">
          <div className="max-w-lg space-y-4">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-gray-900">
                  Abrir Novo Turno de Caixa
                </h2>
                <p className="text-xs text-gray-500">
                  Informe o fundo de troco inicial da gaveta para liberar os pedidos da loja.
                </p>
              </div>
            </div>

            <form onSubmit={handleOpenRegister} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-700">
                  Fundo de Troco Inicial (R$)
                </label>
                <Input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  required
                  value={openingBalanceStr}
                  onChange={(e) => setOpeningBalanceStr(e.target.value)}
                  className="h-10 max-w-xs text-sm font-semibold"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-gray-700">
                  Observação de abertura (opcional)
                </label>
                <Input
                  value={openNotes}
                  onChange={(e) => setOpenNotes(e.target.value)}
                  placeholder="Ex: Turno noite - operador João"
                  className="h-10 text-xs"
                />
              </div>

              <Button
                type="submit"
                disabled={submitting || Boolean(data?.migrationMissing)}
                className="min-h-[44px] bg-emerald-700 px-6 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                <Unlock className="h-4 w-4" />
                {submitting ? "Abrindo..." : "Abrir Caixa e Liberar Loja"}
              </Button>
            </form>
          </div>
        </section>
      ) : (
        <div className="space-y-5">
          {/* Open Register Banner & Action Buttons */}
          <section className="rounded-xl border border-emerald-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                  Turno Atual Aberto
                </p>
                <p className="text-sm font-bold text-gray-900">
                  Aberto em {formatMaceioDateTime(openReg.opened_at)} por{" "}
                  {(openReg.opened_by && names[openReg.opened_by]) || "Admin"}
                </p>
                <p className="text-xs text-gray-500">
                  Fundo de troco inicial: {formatBRL(openReg.opening_balance)}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  title="Adicionar dinheiro ao caixa"
                  aria-label="Adicionar dinheiro ao caixa"
                  onClick={() => {
                    setError(null);
                    setMovementAmountStr("");
                    setMovementReason("");
                    setMovementType("SUPPLY");
                  }}
                  className="min-h-[40px] border-emerald-300 text-emerald-800 hover:bg-emerald-50"
                >
                  <ArrowUpCircle className="h-4 w-4" />
                  Adicionar
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  title="Retirar dinheiro do caixa"
                  aria-label="Retirar dinheiro do caixa"
                  onClick={() => {
                    setError(null);
                    setMovementAmountStr("");
                    setMovementReason("");
                    setMovementType("WITHDRAWAL");
                  }}
                  className="min-h-[40px] border-rose-300 text-rose-700 hover:bg-rose-50"
                >
                  <ArrowDownCircle className="h-4 w-4" />
                  Retirar
                </Button>
                <button
                  type="button"
                  disabled={Boolean(printingUrl)}
                  onClick={() =>
                    void triggerSilentReceiptPrint(
                      `/admin/caixa/${openReg.id}/cupom`,
                      "Prévia 80mm"
                    )
                  }
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-black/12 bg-white px-3 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 cursor-pointer"
                >
                  <Printer className="h-4 w-4" />
                  Prévia 80mm
                </button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setError(null);
                    setCountedCashStr(
                      String(live?.drawer.expected_cash ?? openReg.opening_balance)
                    );
                    setCloseModalOpen(true);
                  }}
                  className="min-h-[40px] bg-zinc-900 px-4 text-xs font-semibold text-white hover:bg-zinc-800"
                >
                  <Lock className="h-4 w-4" />
                  Fechar Caixa
                </Button>
              </div>
            </div>

            {blockingOrders.length > 0 ? (
              <div
                data-testid="blocking-orders-banner"
                className="flex flex-col gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div>
                    <p className="font-semibold">
                      Existem {blockingOrders.length} pedido(s)/comanda(s) em
                      aberto (
                      {blockingOrders
                        .slice(0, 6)
                        .map((o) => `#${o.displayNumber}`)
                        .join(", ")}
                      {blockingOrders.length > 6
                        ? ` e mais ${blockingOrders.length - 6}`
                        : ""}
                      ).
                    </p>
                    <p className="mt-0.5 text-[11px] text-amber-800">
                      Finalize, receba o pagamento ou cancele todos no KDS antes
                      de fechar o caixa.
                    </p>
                  </div>
                </div>
                <Link
                  href="/admin"
                  className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 rounded-md bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800"
                >
                  Ir para o KDS
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </div>
            ) : live && live.open_tabs.count > 0 ? (
              <div className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div>
                  <p className="font-semibold">
                    Existem {live.open_tabs.count} comanda(s) aberta(s) neste
                    turno ({formatBRL(live.open_tabs.total)}).
                  </p>
                  <p className="text-[11px] text-amber-800">
                    Feche as comandas pendentes no KDS antes de encerrar o caixa
                    para contabilizar no faturamento do turno.
                  </p>
                </div>
              </div>
            ) : null}

            {/* Live KPIs */}
            {live ? (
              <>
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
                    <p className="text-[11px] font-medium text-gray-500">
                      Faturamento do Turno
                    </p>
                    <p className="mt-1 text-lg font-bold text-gray-900">
                      {formatBRL(live.gross_revenue)}
                    </p>
                    <p className="text-[11px] text-gray-500">
                      {live.completed_orders_count} pedido(s) • Ticket médio{" "}
                      {formatBRL(live.average_ticket)}
                    </p>
                  </div>

                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
                    <p className="text-[11px] font-medium text-emerald-800">
                      Dinheiro Esperado na Gaveta
                    </p>
                    <p className="mt-1 text-lg font-bold text-emerald-950">
                      {formatBRL(live.drawer.expected_cash)}
                    </p>
                    <p className="text-[11px] text-emerald-800">
                      Troco {formatBRL(live.drawer.opening_balance)} + Dinheiro{" "}
                      {formatBRL(live.drawer.cash_sales_paid)}
                    </p>
                  </div>

                  <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
                    <p className="text-[11px] font-medium text-gray-500">
                      Entradas / Retiradas
                    </p>
                    <p className="mt-1 flex items-center gap-1 text-sm font-bold text-emerald-700">
                      <ArrowUpCircle className="h-3.5 w-3.5 shrink-0" />
                      +{formatBRL(live.drawer.total_supplies)} (
                      {live.movements.supplies_count})
                    </p>
                    <p className="flex items-center gap-1 text-sm font-bold text-rose-700">
                      <ArrowDownCircle className="h-3.5 w-3.5 shrink-0" />
                      -{formatBRL(live.drawer.total_withdrawals)} (
                      {live.movements.withdrawals_count})
                    </p>
                  </div>

                  <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
                    <p className="text-[11px] font-medium text-gray-500">
                      Cancelamentos & Taxas
                    </p>
                    <p className="mt-1 text-sm font-bold text-rose-700">
                      {live.cancelled.count} cancelado(s) (
                      {formatBRL(live.cancelled.total)})
                    </p>
                    <p className="text-[11px] text-gray-600">
                      Taxas entrega: {formatBRL(live.total_delivery_fees)}
                    </p>
                  </div>
                </div>

                {/* Live Channel & Payment Breakdown */}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="rounded-lg border border-gray-200 p-4 text-xs space-y-2">
                    <h3 className="font-bold uppercase tracking-wide text-gray-700">
                      Vendas por Canal (Ao Vivo)
                    </h3>
                    <div className="flex justify-between">
                      <span>
                        Delivery Próprio ({live.channels.own_delivery.count})
                      </span>
                      <strong>
                        {formatBRL(live.channels.own_delivery.total)}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span>iFood ({live.channels.ifood.count})</span>
                      <strong>{formatBRL(live.channels.ifood.total)}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span>
                        99Food (
                        {(live.channels.ninety_nine_food ?? { count: 0, total: 0 }).count}
                        )
                      </span>
                      <strong>
                        {formatBRL(
                          (live.channels.ninety_nine_food ?? { count: 0, total: 0 }).total
                        )}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span>
                        Local — Balcão / Mesa / Retirada (
                        {live.channels.local.count})
                      </span>
                      <strong>{formatBRL(live.channels.local.total)}</strong>
                    </div>
                  </div>

                  <div className="rounded-lg border border-gray-200 p-4 text-xs space-y-2">
                    <h3 className="font-bold uppercase tracking-wide text-gray-700">
                      Vendas por Pagamento (Ao Vivo)
                    </h3>
                    <div className="flex justify-between">
                      <span>Dinheiro ({live.payments.CASH.count})</span>
                      <strong>{formatBRL(live.payments.CASH.total)}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span>PIX ({live.payments.PIX.count})</span>
                      <strong>{formatBRL(live.payments.PIX.total)}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span>
                        Cartão ({live.payments.CARD_ON_DELIVERY.count})
                      </span>
                      <strong>
                        {formatBRL(live.payments.CARD_ON_DELIVERY.total)}
                      </strong>
                    </div>
                  </div>
                </div>
              </>
            ) : null}

            {/* Movements list */}
            {movements.length > 0 ? (
              <div className="rounded-lg border border-gray-200 p-4">
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-gray-700">
                  Movimentações da Gaveta ({movements.length})
                </h3>
                <div className="divide-y divide-gray-100 text-xs">
                  {movements.map((mov) => (
                    <div
                      key={mov.id}
                      className="flex items-center justify-between py-2"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                            mov.type === "SUPPLY"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-rose-100 text-rose-800"
                          }`}
                        >
                          {mov.type === "SUPPLY" ? (
                            <ArrowUpCircle className="h-3 w-3" />
                          ) : (
                            <ArrowDownCircle className="h-3 w-3" />
                          )}
                          {mov.type === "SUPPLY" ? "Entrada" : "Retirada"}
                        </span>
                        <span className="font-medium text-gray-800">
                          {mov.reason}
                        </span>
                        <span className="text-[11px] text-gray-400">
                          {formatMaceioDateTime(mov.created_at)}
                        </span>
                      </div>
                      <span
                        className={`font-bold ${
                          mov.type === "SUPPLY"
                            ? "text-emerald-700"
                            : "text-rose-700"
                        }`}
                      >
                        {mov.type === "SUPPLY" ? "+" : "-"}
                        {formatBRL(mov.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </section>
        </div>
      )}

      {/* History of closed registers */}
      <section className="rounded-xl border border-black/10 bg-white p-5 shadow-xs">
        <div className="mb-3 flex items-center gap-2">
          <Wallet className="h-4 w-4 text-gray-600" />
          <h2 className="text-sm font-bold text-gray-900">
            Histórico de Fechamentos
          </h2>
        </div>

        {recentClosed.length === 0 ? (
          <p className="py-6 text-center text-xs text-gray-400">
            Nenhum fechamento de caixa registrado ainda.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-gray-200 text-gray-500">
                  <th className="py-2 pr-3 font-medium">Abertura</th>
                  <th className="py-2 pr-3 font-medium">Fechamento</th>
                  <th className="py-2 pr-3 font-medium">Operador</th>
                  <th className="py-2 pr-3 font-medium">Faturamento</th>
                  <th className="py-2 pr-3 font-medium">Esperado</th>
                  <th className="py-2 pr-3 font-medium">Conferido</th>
                  <th className="py-2 pr-3 font-medium">Diferença</th>
                  <th className="py-2 text-right font-medium">Cupom</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {recentClosed.map((reg) => {
                  const diff = Number(reg.cash_difference ?? 0);
                  return (
                    <tr key={reg.id}>
                      <td className="py-2.5 pr-3">
                        {formatMaceioDateTime(reg.opened_at)}
                      </td>
                      <td className="py-2.5 pr-3">
                        {reg.closed_at
                          ? formatMaceioDateTime(reg.closed_at)
                          : "-"}
                      </td>
                      <td className="py-2.5 pr-3">
                        {(reg.closed_by && names[reg.closed_by]) || "Admin"}
                      </td>
                      <td className="py-2.5 pr-3 font-semibold text-gray-900">
                        {formatBRL(reg.summary_json?.gross_revenue ?? 0)}
                      </td>
                      <td className="py-2.5 pr-3">
                        {formatBRL(reg.expected_cash ?? 0)}
                      </td>
                      <td className="py-2.5 pr-3">
                        {formatBRL(reg.counted_cash ?? 0)}
                      </td>
                      <td
                        className={`py-2.5 pr-3 font-bold ${
                          diff === 0
                            ? "text-emerald-700"
                            : diff > 0
                            ? "text-blue-700"
                            : "text-rose-700"
                        }`}
                      >
                        {diff > 0 ? "+" : ""}
                        {formatBRL(diff)}
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          disabled={Boolean(printingUrl)}
                          onClick={() =>
                            void triggerSilentReceiptPrint(
                              `/admin/caixa/${reg.id}/cupom`,
                              "Fechamento 80mm"
                            )
                          }
                          className="inline-flex items-center gap-1 rounded border border-black/12 px-2.5 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 cursor-pointer"
                        >
                          <Printer className="h-3 w-3" />
                          80mm
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Movement Modal */}
      <BottomSheetModal
        open={Boolean(movementType)}
        onOpenChange={(open) => {
          if (!open) setMovementType(null);
        }}
        title={
          movementType === "SUPPLY"
            ? "Adicionar dinheiro ao caixa"
            : "Retirar dinheiro do caixa"
        }
      >
        <form
          onSubmit={handleRecordMovement}
          className="max-h-[85dvh] space-y-4 overflow-y-auto p-5"
        >
          <div className="flex items-start gap-2.5 pr-8">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                movementType === "SUPPLY"
                  ? "bg-emerald-100 text-emerald-700"
                  : "bg-rose-100 text-rose-700"
              }`}
            >
              {movementType === "SUPPLY" ? (
                <ArrowUpCircle className="h-5 w-5" />
              ) : (
                <ArrowDownCircle className="h-5 w-5" />
              )}
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-900">
                {movementType === "SUPPLY"
                  ? "Adicionar dinheiro ao caixa"
                  : "Retirar dinheiro do caixa"}
              </h3>
              <p className="text-xs text-gray-500">
                {movementType === "SUPPLY"
                  ? "Entrada avulsa de dinheiro na gaveta (ex: reforço de troco)."
                  : "Retirada de dinheiro da gaveta (ex: pagamento fornecedor, depósito)."}
              </p>
            </div>
          </div>

          {movementType === "WITHDRAWAL" ? (
            <div className="flex items-center justify-between rounded-lg border border-black/10 bg-gray-50 px-3 py-2 text-xs">
              <span className="text-gray-600">Saldo disponível em caixa</span>
              <strong
                data-testid="available-drawer-cash"
                className={
                  availableDrawerCash <= 0
                    ? "text-rose-700"
                    : "text-emerald-700"
                }
              >
                {formatBRL(availableDrawerCash)}
              </strong>
            </div>
          ) : null}

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-700">
              Valor (R$) *
            </label>
            <Input
              type="number"
              inputMode="decimal"
              min="0.01"
              max={
                movementType === "WITHDRAWAL" ? availableDrawerCash : undefined
              }
              step="0.01"
              required
              value={movementAmountStr}
              onChange={(e) => setMovementAmountStr(e.target.value)}
              placeholder="0,00"
              className="h-10 text-sm font-semibold"
            />
          </div>

          {withdrawalExceedsBalance ? (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
            >
              {availableDrawerCash <= 0
                ? "Não há saldo disponível em dinheiro no caixa para retirada."
                : `Valor excede o saldo disponível em caixa (${formatBRL(availableDrawerCash)}).`}
            </div>
          ) : null}

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-700">
              Motivo / Descrição *
            </label>
            <Input
              required
              minLength={2}
              value={movementReason}
              onChange={(e) => setMovementReason(e.target.value)}
              placeholder="Ex: Compra de gelo / Reforço troco"
              className="h-10 text-xs"
            />
          </div>

          <Button
            type="submit"
            disabled={submitting || withdrawalExceedsBalance}
            className={`min-h-[44px] w-full text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 ${
              movementType === "SUPPLY"
                ? "bg-emerald-700 hover:bg-emerald-800"
                : "bg-rose-700 hover:bg-rose-800"
            }`}
          >
            {submitting
              ? "Salvando..."
              : movementType === "SUPPLY"
              ? "Confirmar Entrada"
              : "Confirmar Retirada"}
          </Button>
        </form>
      </BottomSheetModal>

      {/* Close Register Modal */}
      <BottomSheetModal
        open={closeModalOpen}
        onOpenChange={setCloseModalOpen}
        title="Conferência de Fechamento de Caixa"
      >
        <form
          onSubmit={handleCloseRegister}
          className="max-h-[85dvh] space-y-4 overflow-y-auto p-5"
        >
          <div className="pr-8">
            <h3 className="text-base font-bold text-gray-900">
              Fechar Caixa do Turno
            </h3>
            <p className="text-xs text-gray-500">
              Conte as cédulas e moedas da gaveta e confirme o fechamento para imprimir o cupom 80mm.
            </p>
          </div>

          {live ? (
            <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span>Fundo de troco</span>
                <span>{formatBRL(live.drawer.opening_balance)}</span>
              </div>
              <div className="flex justify-between">
                <span>(+) Vendas em dinheiro</span>
                <span>{formatBRL(live.drawer.cash_sales_paid)}</span>
              </div>
              <div className="flex justify-between">
                <span>(+) Entradas</span>
                <span>{formatBRL(live.drawer.total_supplies)}</span>
              </div>
              <div className="flex justify-between">
                <span>(-) Retiradas</span>
                <span>-{formatBRL(live.drawer.total_withdrawals)}</span>
              </div>
              <div className="flex justify-between border-t border-gray-200 pt-1.5 text-sm font-bold text-gray-900">
                <span>(=) Dinheiro Esperado</span>
                <span>{formatBRL(live.drawer.expected_cash)}</span>
              </div>
            </div>
          ) : null}

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-700">
              Dinheiro Conferido na Gaveta (R$) *
            </label>
            <Input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              required
              value={countedCashStr}
              onChange={(e) => setCountedCashStr(e.target.value)}
              className="h-11 text-base font-bold"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-700">
              Observações de fechamento (opcional)
            </label>
            <Input
              value={closeNotes}
              onChange={(e) => setCloseNotes(e.target.value)}
              placeholder="Ex: Diferença justificada ou ocorrências do turno"
              className="h-10 text-xs"
            />
          </div>

          {blockingOrders.length > 0 ? (
            <div className="space-y-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <div>
                  <p className="font-bold">
                    Fechamento bloqueado: {blockingOrders.length}{" "}
                    pendência(s) em aberto
                  </p>
                  <p className="mt-0.5 text-[11px] text-rose-800">
                    Conclua ou cancele os pedidos abaixo e receba as comandas
                    antes de encerrar o turno:
                  </p>
                </div>
              </div>

              <ul className="max-h-36 space-y-1 overflow-y-auto rounded-md border border-rose-200 bg-white p-2 text-[11px]">
                {blockingOrders.map((bo) => (
                  <li
                    key={bo.id}
                    className="flex items-center justify-between gap-2 border-b border-rose-100 pb-1 last:border-b-0 last:pb-0"
                  >
                    <span className="font-semibold text-gray-900">
                      #{bo.displayNumber} • {bo.customerName}
                    </span>
                    <span className="shrink-0 text-rose-700">
                      {getOrderStatusLabel(bo.status)} •{" "}
                      {bo.paymentStatus === "PAY_LATER"
                        ? "Comanda Aberta"
                        : bo.paymentStatus === "PENDING"
                          ? "Pgto Pendente"
                          : "Pago"}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Link
                  href="/admin"
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-md bg-rose-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-800"
                >
                  Ir para o KDS
                  <ExternalLink className="h-3 w-3" />
                </Link>
                <button
                  type="button"
                  onClick={() => void fetchCashRegister()}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-100 cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  Reverificar pendências
                </button>
              </div>
            </div>
          ) : null}

          <Button
            type="submit"
            disabled={submitting || blockingOrders.length > 0}
            className="min-h-[46px] w-full bg-zinc-900 text-sm font-semibold text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" />
            {submitting
              ? "Fechando..."
              : "Confirmar Fechamento e Imprimir 80mm"}
          </Button>
        </form>
      </BottomSheetModal>
    </div>
  );
}
