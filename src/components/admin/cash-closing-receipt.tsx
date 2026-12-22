"use client";

import * as React from "react";
import { ArrowLeft, Printer } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { formatMaceioDateTime } from "@/lib/domain/order-status";
import { formatBRL } from "@/lib/utils/currency";
import type {
  CashRegister,
  CashRegisterSummary,
  StoreSettings,
} from "@/types/database";

interface CashClosingReceiptProps {
  register: CashRegister;
  summary: CashRegisterSummary;
  settings: StoreSettings;
  openedByName: string;
  closedByName: string;
  autoPrint: boolean;
}

export function CashClosingReceipt({
  register,
  summary,
  settings,
  openedByName,
  closedByName,
  autoPrint,
}: CashClosingReceiptProps) {
  React.useEffect(() => {
    if (!autoPrint) return;
    const isTopLevelWindow = window.self === window.top;
    if (!isTopLevelWindow) return;

    const handleAfterPrint = () => {
      if (window.self === window.top && window.opener) {
        window.close();
      }
    };
    window.addEventListener("afterprint", handleAfterPrint);

    const timer = setTimeout(() => {
      window.print();
    }, 300);

    return () => {
      clearTimeout(timer);
      window.removeEventListener("afterprint", handleAfterPrint);
    };
  }, [autoPrint]);

  const diff = summary.drawer.cash_difference ?? register.cash_difference ?? 0;

  return (
    <div className="min-h-dvh bg-gray-200 py-6 print:bg-white print:py-0">
      {/* Screen-only actions */}
      <div className="mx-auto mb-4 flex w-[80mm] items-center justify-between gap-2 print:hidden">
        <Link
          href="/admin/caixa"
          className="inline-flex h-10 items-center gap-1.5 rounded-md border border-black/15 bg-white px-3 text-xs font-medium text-gray-700 hover:bg-gray-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Voltar ao Caixa
        </Link>
        <Button
          type="button"
          size="sm"
          onClick={() => window.print()}
          className="bg-black text-white hover:bg-gray-800"
        >
          <Printer className="h-3.5 w-3.5" />
          Imprimir 80mm
        </Button>
      </div>

      {/* Exact 80mm Thermal Closing Receipt */}
      <article className="mx-auto w-[80mm] bg-white p-[3mm] font-mono text-[11.5px] leading-snug text-black shadow-md print:m-0 print:w-[80mm] print:shadow-none">
        <div className="mb-2 bg-black py-1 text-center text-[12px] font-bold tracking-wider text-white">
          *** FECHAMENTO DE CAIXA ***
        </div>

        <header className="border-b border-dashed border-black pb-2 text-center">
          <h1 className="text-[14px] font-bold uppercase">{settings.name}</h1>
          {settings.address_text ? (
            <p className="mt-0.5 text-[10px]">{settings.address_text}</p>
          ) : null}
          <p className="text-[10px]">
            Status: {register.status === "OPEN" ? "PARCIAL (ABERTO)" : "FECHADO"}
          </p>
        </header>

        <section className="space-y-0.5 border-b border-dashed border-black py-2">
          <p>
            <strong>Abertura:</strong> {formatMaceioDateTime(register.opened_at)}
          </p>
          <p>
            <strong>Abriu:</strong> {openedByName}
          </p>
          {register.closed_at ? (
            <>
              <p>
                <strong>Fechamento:</strong>{" "}
                {formatMaceioDateTime(register.closed_at)}
              </p>
              <p>
                <strong>Fechou:</strong> {closedByName}
              </p>
            </>
          ) : null}
        </section>

        {/* Explicit 4-channel breakdown */}
        <section className="space-y-1 border-b border-dashed border-black py-2">
          <p className="font-bold uppercase">VENDAS POR CANAL</p>
          <div className="flex justify-between gap-2">
            <span>Delivery Próprio ({summary.channels.own_delivery.count})</span>
            <span>{formatBRL(summary.channels.own_delivery.total)}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>iFood ({summary.channels.ifood.count})</span>
            <span>{formatBRL(summary.channels.ifood.total)}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>
              99Food ({(summary.channels.ninety_nine_food ?? { count: 0, total: 0 }).count})
            </span>
            <span>
              {formatBRL((summary.channels.ninety_nine_food ?? { count: 0, total: 0 }).total)}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Local ({summary.channels.local.count})</span>
            <span>{formatBRL(summary.channels.local.total)}</span>
          </div>
          <div className="mt-1 flex justify-between border-t border-black pt-1 font-bold">
            <span>TOTAL VENDAS ({summary.completed_orders_count})</span>
            <span>{formatBRL(summary.gross_revenue)}</span>
          </div>
        </section>

        {/* Payment methods breakdown */}
        <section className="space-y-1 border-b border-dashed border-black py-2">
          <p className="font-bold uppercase">VENDAS POR PAGAMENTO</p>
          <div className="flex justify-between">
            <span>Dinheiro ({summary.payments.CASH.count})</span>
            <span>{formatBRL(summary.payments.CASH.total)}</span>
          </div>
          <div className="flex justify-between">
            <span>PIX ({summary.payments.PIX.count})</span>
            <span>{formatBRL(summary.payments.PIX.total)}</span>
          </div>
          <div className="flex justify-between">
            <span>Cartão ({summary.payments.CARD_ON_DELIVERY.count})</span>
            <span>{formatBRL(summary.payments.CARD_ON_DELIVERY.total)}</span>
          </div>
        </section>

        {/* Operational metrics & cancellations */}
        <section className="space-y-0.5 border-b border-dashed border-black py-2">
          <div className="flex justify-between">
            <span>Pedidos Concluídos</span>
            <span>{summary.completed_orders_count}</span>
          </div>
          <div className="flex justify-between">
            <span>Ticket Médio</span>
            <span>{formatBRL(summary.average_ticket)}</span>
          </div>
          <div className="flex justify-between">
            <span>Taxas de Entrega</span>
            <span>{formatBRL(summary.total_delivery_fees)}</span>
          </div>
          <div className="flex justify-between">
            <span>Descontos Concedidos</span>
            <span>-{formatBRL(summary.total_discounts)}</span>
          </div>
          <div className="flex justify-between">
            <span>Cancelamentos ({summary.cancelled.count})</span>
            <span>{formatBRL(summary.cancelled.total)}</span>
          </div>
          {summary.open_tabs.count > 0 ? (
            <div className="flex justify-between font-bold">
              <span>Comandas Abertas ({summary.open_tabs.count})</span>
              <span>{formatBRL(summary.open_tabs.total)}</span>
            </div>
          ) : null}
        </section>

        {/* Drawer reconciliation */}
        <section className="space-y-1 border-b border-dashed border-black py-2">
          <p className="font-bold uppercase">CONFERÊNCIA DE GAVETA</p>
          <div className="flex justify-between">
            <span>Fundo de Troco</span>
            <span>{formatBRL(summary.drawer.opening_balance)}</span>
          </div>
          <div className="flex justify-between">
            <span>(+) Vendas Dinheiro</span>
            <span>{formatBRL(summary.drawer.cash_sales_paid)}</span>
          </div>
          <div className="flex justify-between">
            <span>(+) Entradas ({summary.movements.supplies_count})</span>
            <span>{formatBRL(summary.drawer.total_supplies)}</span>
          </div>
          <div className="flex justify-between">
            <span>(-) Retiradas ({summary.movements.withdrawals_count})</span>
            <span>-{formatBRL(summary.drawer.total_withdrawals)}</span>
          </div>
          <div className="flex justify-between border-t border-black pt-1 font-bold">
            <span>(=) Dinheiro Esperado</span>
            <span>{formatBRL(summary.drawer.expected_cash)}</span>
          </div>
          {summary.drawer.counted_cash !== null ? (
            <>
              <div className="flex justify-between font-bold">
                <span>Dinheiro Conferido</span>
                <span>{formatBRL(summary.drawer.counted_cash)}</span>
              </div>
              <div className="flex justify-between border-t border-dashed border-black pt-1 font-bold">
                <span>
                  Diferença ({diff >= 0 ? "Sobra" : "Falta"})
                </span>
                <span>
                  {diff > 0 ? "+" : ""}
                  {formatBRL(diff)}
                </span>
              </div>
            </>
          ) : null}
        </section>

        {register.notes ? (
          <section className="border-b border-dashed border-black py-2">
            <p>
              <strong>Obs:</strong> {register.notes}
            </p>
          </section>
        ) : null}

        <footer className="pt-6 text-center text-[10px]">
          <div className="mx-auto mb-1 w-4/5 border-t border-black" />
          <p>Assinatura do Operador / Responsável</p>
          <p className="mt-1 text-[9px]">{closedByName}</p>
        </footer>
      </article>
    </div>
  );
}
