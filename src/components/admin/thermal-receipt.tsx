"use client";

import * as React from "react";
import { ArrowLeft, Printer } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { formatMaceioDateTime } from "@/lib/domain/order-status";
import { formatBRL } from "@/lib/utils/currency";
import type { Order, OrderItem, StoreSettings } from "@/types/database";

interface ThermalReceiptProps {
  order: Order;
  items: OrderItem[];
  settings: StoreSettings;
  autoPrint: boolean;
}

function formatPayment(method: string): string {
  if (method === "PIX") return "PIX";
  if (method === "CARD_ON_DELIVERY") return "Cartão";
  if (method === "PAY_LATER") return "Pagar Depois (Comanda)";
  return "Dinheiro";
}

function formatOriginLabel(origin: Order["origin"]): string {
  if (origin === "IFOOD") return "IFOOD";
  if (origin === "COUNTER") return "BALCÃO";
  return "CARDÁPIO PRÓPRIO";
}

function formatDeliveryLabel(order: Order): string {
  if (order.delivery_type === "DELIVERY") return "ENTREGA";
  if (order.delivery_type === "PICKUP") return "RETIRADA";
  if (order.delivery_type === "COUNTER") return "BALCÃO";
  if (order.delivery_type === "TABLE" || order.delivery_type === "DINE_IN") {
    return order.table_number ? `MESA ${order.table_number}` : "MESA";
  }
  return "BALCÃO";
}

export function ThermalReceipt({
  order,
  items,
  settings,
  autoPrint,
}: ThermalReceiptProps) {
  React.useEffect(() => {
    if (!autoPrint) return;
    const timer = setTimeout(() => {
      window.print();
    }, 300);
    return () => clearTimeout(timer);
  }, [autoPrint]);

  const isCounterOrTable =
    order.origin === "COUNTER" ||
    order.delivery_type === "COUNTER" ||
    order.delivery_type === "TABLE" ||
    Boolean(order.table_number);

  const isPayLater = order.payment_status === "PAY_LATER";

  return (
    <div className="min-h-dvh bg-gray-200 py-6 print:bg-white print:py-0">
      {/* Screen-only actions */}
      <div className="mx-auto mb-4 flex w-[80mm] items-center justify-between gap-2 print:hidden">
        <Link
          href="/admin"
          className="inline-flex h-10 items-center gap-1.5 rounded-md border border-black/15 bg-white px-3 text-xs font-medium text-gray-700 hover:bg-gray-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Voltar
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

      {/* Exact 80mm Thermal Cupom */}
      <article className="mx-auto w-[80mm] bg-white p-[3mm] font-mono text-[12px] leading-snug text-black shadow-md print:m-0 print:w-[80mm] print:shadow-none">
        {order.origin === "IFOOD" ? (
          <div className="mb-2 bg-black py-1 text-center text-[12px] font-bold tracking-wider text-white">
            *** PEDIDO IFOOD ***
          </div>
        ) : isCounterOrTable ? (
          <div className="mb-2 bg-black py-1 text-center text-[12px] font-bold tracking-wider text-white">
            {order.table_number
              ? `*** BALCÃO / MESA ${order.table_number.toUpperCase()} ***`
              : "*** PEDIDO BALCÃO ***"}
          </div>
        ) : null}

        <header className="border-b border-dashed border-black pb-2 text-center">
          <h1 className="text-[14px] font-bold uppercase">{settings.name}</h1>
          {settings.address_text ? (
            <p className="mt-0.5 text-[10px]">{settings.address_text}</p>
          ) : null}
          <p className="text-[10px]">WhatsApp: {settings.whatsapp}</p>
        </header>

        <section className="border-b border-dashed border-black py-2 text-center">
          <p className="text-[16px] font-bold">
            PEDIDO #{order.display_number}
          </p>
          <p className="text-[11px]">{formatMaceioDateTime(order.created_at)}</p>
          <p className="mt-0.5 text-[11px] font-bold uppercase">
            {formatOriginLabel(order.origin)} • {formatDeliveryLabel(order)}
          </p>
        </section>

        <section className="border-b border-dashed border-black py-2">
          <p>
            <strong>Cliente:</strong> {order.customer_name}
          </p>
          {order.customer_phone ? (
            <p>
              <strong>Tel:</strong> {order.customer_phone}
            </p>
          ) : null}
          {order.delivery_type === "DELIVERY" && order.address_json ? (
            <div className="mt-1">
              <p>
                <strong>End:</strong> {order.address_json.street},{" "}
                {order.address_json.number}
              </p>
              {order.address_json.complement ? (
                <p>Comp: {order.address_json.complement}</p>
              ) : null}
              <p>Bairro: {order.address_json.neighborhood_name}</p>
              {order.address_json.reference ? (
                <p>Ref: {order.address_json.reference}</p>
              ) : null}
            </div>
          ) : null}
        </section>

        <section className="border-b border-dashed border-black py-2">
          <p className="mb-1 font-bold uppercase">Itens</p>
          <div className="space-y-1.5">
            {items.map((item) => (
              <div key={item.id}>
                <div className="flex justify-between gap-2 font-bold">
                  <span>
                    {item.quantity}x {item.product_name}
                  </span>
                  <span>{formatBRL(item.unit_price * item.quantity)}</span>
                </div>
                {item.addons_json.map((addon, idx) => (
                  <p key={idx} className="pl-2 text-[11px]">
                    + {addon.item_name}
                    {addon.price > 0 ? ` (${formatBRL(addon.price)})` : ""}
                  </p>
                ))}
                {item.notes ? (
                  <p className="pl-2 text-[11px] font-bold">
                    Obs: {item.notes}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-0.5 border-b border-dashed border-black py-2">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span>{formatBRL(order.subtotal)}</span>
          </div>
          {order.discount_amount > 0 ? (
            <div className="flex justify-between">
              <span>
                Desconto (
                {order.coupon_code === "MANUAL"
                  ? "Manual"
                  : order.coupon_code ?? "Cupom"}
                )
              </span>
              <span>-{formatBRL(order.discount_amount)}</span>
            </div>
          ) : null}
          <div className="flex justify-between">
            <span>Taxa de entrega</span>
            <span>{formatBRL(order.delivery_fee)}</span>
          </div>
          <div className="mt-1 flex justify-between border-t border-black pt-1 text-[14px] font-bold">
            <span>TOTAL</span>
            <span>{formatBRL(order.total)}</span>
          </div>
        </section>

        <section className="border-b border-dashed border-black py-2">
          {isPayLater ? (
            <div className="border border-black bg-black px-2 py-1 text-center text-[11px] font-bold text-white">
              PAGAMENTO: PENDENTE (PAGAR DEPOIS)
            </div>
          ) : (
            <p>
              <strong>Pagamento:</strong> {formatPayment(order.payment_method)}
              {order.payment_status === "PAID" ? " (PAGO)" : ""}
            </p>
          )}
          {order.payment_method === "CASH" && !isPayLater ? (
            <p>
              <strong>Troco para:</strong>{" "}
              {order.change_for ? formatBRL(order.change_for) : "Não precisa"}
            </p>
          ) : null}
          {order.payment_notes ? (
            <p className="mt-1 text-[11px]">
              <strong>Obs Pgto:</strong> {order.payment_notes}
            </p>
          ) : null}
        </section>

        <footer className="pt-2 text-center text-[11px]">
          <p>{settings.features_json.receipt_footer_text}</p>
        </footer>
      </article>
    </div>
  );
}
