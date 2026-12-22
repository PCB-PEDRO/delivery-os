"use client";

import * as React from "react";
import { CheckCircle2, CreditCard, Printer } from "lucide-react";
import type { OrderWithItems } from "@/app/api/admin/orders/route";
import { printUrlViaHiddenIframe } from "@/components/admin/silent-iframe-printer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BottomSheetModal } from "@/components/ui/modal-sheet";
import { formatMaceioDateTime } from "@/lib/domain/order-status";
import { buildReceiptUrl } from "@/lib/domain/receipt";
import { formatBRL } from "@/lib/utils/currency";
import type { PaymentMethod } from "@/types/database";

interface SettlePaymentModalProps {
  order: OrderWithItems | null;
  onOpenChange: (open: boolean) => void;
  onSettled: () => Promise<void> | void;
}

export function SettlePaymentModal({
  order,
  onOpenChange,
  onSettled,
}: SettlePaymentModalProps) {
  const [paymentMethod, setPaymentMethod] =
    React.useState<PaymentMethod>("PIX");
  const [paymentNotes, setPaymentNotes] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [printingReceipt, setPrintingReceipt] = React.useState(false);
  const [printError, setPrintError] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!order) return;
    setPaymentMethod("PIX");
    setPaymentNotes(order.payment_notes ?? "");
    setError(null);
    setPrintError(null);
  }, [order]);

  const handlePrintConference = async () => {
    if (!order || printingReceipt) return;
    setPrintingReceipt(true);
    setPrintError(null);
    try {
      const res = await printUrlViaHiddenIframe(
        buildReceiptUrl(order.id, "delivery", false)
      );
      if (!res.ok) {
        setPrintError(res.error);
      }
    } finally {
      setPrintingReceipt(false);
    }
  };

  const handleConfirm = async () => {
    if (!order || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/orders/${order.id}/payment`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentMethod,
          paymentNotes: paymentNotes.trim() || undefined,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(body.error ?? "Não foi possível dar baixa no pagamento.");
        return;
      }
      await onSettled();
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
        order ? `Fechar Comanda #${order.display_number}` : "Fechar Comanda"
      }
    >
      {order ? (
        <div className="max-h-[85dvh] space-y-4 overflow-y-auto p-5">
          <div className="pr-8">
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">
              Fechamento de Comanda (Consumo no Local)
            </p>
            <h3 className="mt-0.5 text-lg font-bold text-gray-900">
              Pedido #{order.display_number} — {order.customer_name}
            </h3>
            <p className="text-xs text-gray-500">
              {formatMaceioDateTime(order.created_at)}
              {order.table_number ? ` • Mesa ${order.table_number}` : ""}
            </p>
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-center">
            <p className="text-xs font-medium text-amber-800">Valor a receber</p>
            <p className="mt-1 text-2xl font-bold text-amber-950">
              {formatBRL(order.total)}
            </p>
          </div>

          <div>
            <label className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-gray-700">
              <CreditCard className="h-3.5 w-3.5" />
              Forma de pagamento recebida
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: "PIX", label: "PIX" },
                  { id: "CARD_ON_DELIVERY", label: "Cartão" },
                  { id: "CASH", label: "Dinheiro" },
                ] as const
              ).map((pm) => (
                <button
                  key={pm.id}
                  type="button"
                  onClick={() => setPaymentMethod(pm.id)}
                  className={`min-h-[44px] rounded-lg border px-3 text-xs font-semibold transition cursor-pointer ${
                    paymentMethod === pm.id
                      ? "border-emerald-700 bg-emerald-700 text-white"
                      : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  {pm.label}
                </button>
              ))}
            </div>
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
              disabled={submitting}
              onClick={handleConfirm}
              className="min-h-[46px] w-full bg-emerald-700 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting ? "Registrando..." : "Confirmar Recebimento"}
            </Button>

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
              className="min-h-[40px] w-full border-black/15 text-xs font-semibold text-gray-700 hover:bg-gray-50"
            >
              <Printer className="h-3.5 w-3.5" />
              {printingReceipt
                ? "Imprimindo..."
                : "Imprimir Conferência 80mm"}
            </Button>
          </div>
        </div>
      ) : null}
    </BottomSheetModal>
  );
}
