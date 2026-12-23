"use client";

import * as React from "react";
import { Banknote, CheckCircle2, CreditCard, Printer, Smartphone } from "lucide-react";
import type { OrderWithItems } from "@/app/api/admin/orders/route";
import { printUrlViaHiddenIframe } from "@/components/admin/silent-iframe-printer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BottomSheetModal } from "@/components/ui/modal-sheet";
import { formatMaceioDateTime } from "@/lib/domain/order-status";
import { buildReceiptUrl } from "@/lib/domain/receipt";
import { formatBRL, roundCurrency } from "@/lib/utils/currency";
import type { PaymentMethod } from "@/types/database";

type PaymentOptionId = "PIX" | "CASH" | "CARD_CREDIT" | "CARD_DEBIT";

function mapOptionToPaymentMethod(option: PaymentOptionId): PaymentMethod {
  if (option === "PIX") return "PIX";
  if (option === "CASH") return "CASH";
  return "CARD_ON_DELIVERY";
}

interface SettlePaymentModalProps {
  order: OrderWithItems | null;
  onOpenChange: (open: boolean) => void;
  onSettled: (result?: {
    printQueued?: boolean;
    concluded?: boolean;
    changeAmount?: number;
  }) => Promise<void> | void;
  isWaiterMode?: boolean;
}

export function SettlePaymentModal({
  order,
  onOpenChange,
  onSettled,
  isWaiterMode = false,
}: SettlePaymentModalProps) {
  const [selectedOption, setSelectedOption] =
    React.useState<PaymentOptionId>("PIX");
  const [cashReceivedStr, setCashReceivedStr] = React.useState("");
  const [paymentNotes, setPaymentNotes] = React.useState("");
  const [autoPrintReceipt, setAutoPrintReceipt] = React.useState(true);
  const [concludeOrder, setConcludeOrder] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [printingReceipt, setPrintingReceipt] = React.useState(false);
  const [printSuccess, setPrintSuccess] = React.useState<string | null>(null);
  const [printError, setPrintError] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!order) return;
    setSelectedOption("PIX");
    setCashReceivedStr("");
    setPaymentNotes(order.payment_notes ?? "");
    setAutoPrintReceipt(isWaiterMode);
    if (order.delivery_type === "DELIVERY" || order.status === "CONCLUDED") {
      setConcludeOrder(false);
    } else if (order.status === "READY") {
      setConcludeOrder(true);
    } else {
      // KDS cashier defaults to concluding in 1 click; waiter defaults to keeping in kitchen
      setConcludeOrder(!isWaiterMode);
    }
    setError(null);
    setPrintError(null);
    setPrintSuccess(null);
  }, [order, isWaiterMode]);

  const paymentMethod = mapOptionToPaymentMethod(selectedOption);
  const orderTotal = roundCurrency(Number(order?.total ?? 0));

  const parsedCashReceived = React.useMemo(() => {
    const trimmed = cashReceivedStr.trim().replace(",", ".");
    if (!trimmed) return null;
    const val = Number(trimmed);
    if (!Number.isFinite(val) || val <= 0) return Number.NaN;
    return roundCurrency(val);
  }, [cashReceivedStr]);

  const cashInvalid =
    paymentMethod === "CASH" &&
    parsedCashReceived !== null &&
    (Number.isNaN(parsedCashReceived) || parsedCashReceived < orderTotal);

  const changeAmount =
    paymentMethod === "CASH" &&
    parsedCashReceived !== null &&
    !Number.isNaN(parsedCashReceived) &&
    parsedCashReceived >= orderTotal
      ? roundCurrency(parsedCashReceived - orderTotal)
      : 0;

  const canChooseConclude =
    Boolean(order) &&
    order?.delivery_type !== "DELIVERY" &&
    order?.status !== "CONCLUDED";

  const handlePrintConference = async () => {
    if (!order || printingReceipt) return;
    setPrintingReceipt(true);
    setPrintError(null);
    setPrintSuccess(null);
    try {
      if (isWaiterMode) {
        const res = await fetch("/api/admin/print-jobs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            orderId: order.id,
            receiptType: "customer",
          }),
        });
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          setPrintError(
            body.error ?? "Não foi possível enviar a pré-conta ao balcão."
          );
          return;
        }
        setPrintSuccess("Pré-conta enviada para a impressora do balcão.");
        return;
      }

      const res = await printUrlViaHiddenIframe(
        buildReceiptUrl(order.id, "delivery", false)
      );
      if (!res.ok) {
        setPrintError(res.error);
      }
    } catch {
      setPrintError("Erro de conexão ao imprimir conferência.");
    } finally {
      setPrintingReceipt(false);
    }
  };

  const handleConfirm = async () => {
    if (!order || submitting || cashInvalid) return;
    setSubmitting(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        paymentMethod,
        paymentNotes: paymentNotes.trim() || undefined,
      };
      if (paymentMethod === "CASH" && parsedCashReceived !== null) {
        payload.changeFor = parsedCashReceived;
      }
      if (canChooseConclude) {
        payload.concludeOrder = concludeOrder;
      }
      if (isWaiterMode) {
        payload.autoPrintReceipt = autoPrintReceipt;
      }

      const res = await fetch(`/api/admin/orders/${order.id}/payment`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        printQueued?: boolean;
        changeAmount?: number;
        order?: { status?: string };
      };
      if (!res.ok) {
        setError(body.error ?? "Não foi possível dar baixa no pagamento.");
        return;
      }
      await onSettled({
        printQueued: Boolean(body.printQueued),
        concluded: body.order?.status === "CONCLUDED",
        changeAmount: body.changeAmount ?? changeAmount,
      });
      onOpenChange(false);
    } catch {
      setError("Erro de conexão ao confirmar pagamento.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <BottomSheetModal
      open={Boolean(order)}
      onOpenChange={onOpenChange}
      title={
        order ? `Receber Pedido #${order.display_number}` : "Receber Pagamento"
      }
    >
      {order ? (
        <div className="max-h-[85dvh] space-y-4 overflow-y-auto p-5">
          <div className="pr-8">
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">
              {isWaiterMode
                ? "Fechamento de Mesa / Conta"
                : "Fechamento de Comanda (Consumo no Local)"}
            </p>
            <h3 className="mt-0.5 text-lg font-bold text-gray-900">
              Pedido #{order.display_number} — {order.customer_name}
            </h3>
            <p className="text-xs text-gray-500">
              {formatMaceioDateTime(order.created_at)}
              {order.table_number ? ` • Mesa ${order.table_number}` : ""}
            </p>
          </div>

          {order.items.length > 0 ? (
            <div className="max-h-32 space-y-1 overflow-y-auto rounded-xl border border-black/[0.08] bg-gray-50 p-3 text-xs text-gray-700">
              {order.items.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="truncate">
                    <strong>{item.quantity}x</strong> {item.product_name}
                  </span>
                  <span className="shrink-0 font-semibold text-gray-900">
                    {formatBRL(item.unit_price * item.quantity)}
                  </span>
                </div>
              ))}
            </div>
          ) : null}

          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-center">
            <p className="text-xs font-medium text-amber-800">Total a pagar</p>
            <p className="mt-0.5 text-2xl font-bold text-amber-950">
              {formatBRL(order.total)}
            </p>
          </div>

          <div>
            <label className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-gray-700">
              <CreditCard className="h-3.5 w-3.5" />
              Forma de pagamento recebida
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: "PIX", label: "PIX", icon: Smartphone },
                  { id: "CASH", label: "Dinheiro", icon: Banknote },
                  {
                    id: "CARD_CREDIT",
                    label: "Cartão Crédito",
                    icon: CreditCard,
                  },
                  {
                    id: "CARD_DEBIT",
                    label: "Cartão Débito",
                    icon: CreditCard,
                  },
                ] as const
              ).map((pm) => {
                const Icon = pm.icon;
                const active = selectedOption === pm.id;
                return (
                  <button
                    key={pm.id}
                    type="button"
                    onClick={() => setSelectedOption(pm.id)}
                    className={`flex min-h-[46px] items-center justify-center gap-2 rounded-lg border px-3 text-xs font-semibold transition cursor-pointer ${
                      active
                        ? "border-emerald-700 bg-emerald-700 text-white"
                        : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {pm.label}
                  </button>
                );
              })}
            </div>
          </div>

          {paymentMethod === "CASH" ? (
            <div className="space-y-2.5 rounded-xl border border-gray-200 bg-gray-50 p-3">
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setCashReceivedStr(orderTotal.toFixed(2))}
                  className="min-h-[34px] rounded-md border border-black/15 bg-white px-2.5 text-[11px] font-semibold text-gray-800 hover:bg-gray-100 cursor-pointer"
                >
                  Valor exato
                </button>
                {[20, 50, 100].map((bill) => (
                  <button
                    key={bill}
                    type="button"
                    onClick={() => setCashReceivedStr(bill.toFixed(2))}
                    className="min-h-[34px] rounded-md border border-black/15 bg-white px-2.5 text-[11px] font-semibold text-gray-800 hover:bg-gray-100 cursor-pointer"
                  >
                    {formatBRL(bill)}
                  </button>
                ))}
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-700">
                  Valor recebido em dinheiro (opcional)
                </label>
                <Input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={cashReceivedStr}
                  onChange={(e) => setCashReceivedStr(e.target.value)}
                  placeholder={orderTotal.toFixed(2)}
                  className="h-11 bg-white text-sm font-semibold"
                />
              </div>
              {cashInvalid ? (
                <p className="text-xs font-semibold text-rose-700">
                  Valor recebido menor que o total ({formatBRL(orderTotal)}).
                </p>
              ) : parsedCashReceived !== null && changeAmount >= 0 ? (
                <div className="flex items-center justify-between rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                  <span className="font-semibold">Troco</span>
                  <span className="text-base font-bold">
                    {formatBRL(changeAmount)}
                  </span>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="space-y-2 rounded-xl border border-gray-200 bg-white p-3">
            {isWaiterMode ? (
              <label className="flex min-h-[36px] items-start gap-2.5 text-xs text-gray-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoPrintReceipt}
                  onChange={(e) => setAutoPrintReceipt(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-700"
                />
                <span>
                  <span className="block font-semibold">
                    Imprimir comprovante automaticamente no balcão
                  </span>
                  <span className="block text-[11px] text-gray-500">
                    Envia a via do cliente direto para a impressora 80mm.
                  </span>
                </span>
              </label>
            ) : null}

            {canChooseConclude ? (
              <label className="flex min-h-[36px] items-start gap-2.5 text-xs text-gray-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={concludeOrder}
                  onChange={(e) => setConcludeOrder(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-700"
                />
                <span>
                  <span className="block font-semibold">
                    Concluir pedido / Liberar mesa agora
                  </span>
                  <span className="block text-[11px] text-gray-500">
                    {order.status === "READY"
                      ? "Pedido já está pronto para encerramento."
                      : "Manter na cozinha até ficar pronto (desmarcado)."}
                  </span>
                </span>
              </label>
            ) : null}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-700">
              Observação do recebimento (opcional)
            </label>
            <Input
              value={paymentNotes}
              onChange={(e) => setPaymentNotes(e.target.value)}
              placeholder="Ex: Pago via Pix para o caixa"
              className="h-10 text-xs"
            />
          </div>

          {error ? (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
            >
              {error}
            </div>
          ) : null}

          <div className="space-y-2">
            <Button
              type="button"
              disabled={submitting || cashInvalid}
              onClick={handleConfirm}
              className="min-h-[48px] w-full bg-emerald-700 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting ? "Registrando..." : "Confirmar Recebimento"}
            </Button>

            {printSuccess ? (
              <div
                role="status"
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800"
              >
                {printSuccess}
              </div>
            ) : null}

            {printError ? (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
              >
                <span>{printError}</span>
                <button
                  type="button"
                  onClick={() => void handlePrintConference()}
                  className="font-semibold underline cursor-pointer"
                >
                  Tentar novamente
                </button>
              </div>
            ) : null}

            <Button
              type="button"
              variant="outline"
              disabled={printingReceipt}
              onClick={() => void handlePrintConference()}
              className="min-h-[42px] w-full border-black/15 text-xs font-semibold text-gray-700 hover:bg-gray-50"
            >
              <Printer className="h-3.5 w-3.5" />
              {printingReceipt
                ? "Enviando..."
                : isWaiterMode
                ? "Imprimir pré-conta no balcão"
                : "Imprimir Conferência 80mm"}
            </Button>
          </div>
        </div>
      ) : null}
    </BottomSheetModal>
  );
}
