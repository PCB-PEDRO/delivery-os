"use client";

import * as React from "react";
import { ArrowLeft, Printer } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  formatSelectedAddonLabel,
  shouldShowIndividualAddonPrice,
} from "@/lib/domain/addons";
import { formatMaceioDateTime, formatMaceioTime } from "@/lib/domain/order-status";
import {
  buildReceiptUrl,
  type ReceiptMode,
  type ReceiptType,
} from "@/lib/domain/receipt";
import { formatBRL } from "@/lib/utils/currency";
import { formatPhoneBR } from "@/lib/utils/whatsapp";
import type { Order, OrderItem, StoreSettings } from "@/types/database";

interface ThermalReceiptProps {
  order: Order;
  items: OrderItem[];
  settings: StoreSettings;
  autoPrint: boolean;
  receiptType?: ReceiptType;
  receiptMode?: ReceiptMode;
  isAddition?: boolean;
}

function formatPayment(method: string): string {
  if (method === "PIX") return "PIX";
  if (method === "CARD_ON_DELIVERY") return "Cartão";
  if (method === "PAY_LATER") return "Comanda Aberta (Pagar ao final)";
  return "Dinheiro";
}

function formatOriginLabel(origin: Order["origin"]): string {
  if (origin === "IFOOD") return "IFOOD";
  if (origin === "99FOOD") return "99FOOD";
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
  receiptType = "delivery",
  receiptMode,
  isAddition = false,
}: ThermalReceiptProps) {
  const effectiveMode: ReceiptMode =
    receiptMode ?? (isAddition ? "addition" : "normal");
  React.useEffect(() => {
    if (!autoPrint) return;
    // When rendered inside the hidden same-origin iframe, the parent controls printing & cleanup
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

  const isCounterOrTable =
    order.origin === "COUNTER" ||
    order.delivery_type === "COUNTER" ||
    order.delivery_type === "TABLE" ||
    Boolean(order.table_number);

  const isPayLater = order.payment_status === "PAY_LATER";

  return (
    <div className="min-h-dvh bg-gray-200 py-6 print:bg-white print:py-0">
      {/* Screen-only actions */}
      <div className="mx-auto mb-4 flex w-[80mm] flex-col gap-2 print:hidden">
        <div className="flex items-center justify-between gap-2">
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

        <div className="grid grid-cols-2 gap-1.5 rounded-md border border-black/10 bg-white p-1 text-xs font-medium">
          <Link
            href={buildReceiptUrl(order.id, "kitchen", false)}
            className={`rounded py-1.5 text-center ${receiptType === "kitchen"
                ? "bg-zinc-900 text-white"
                : "text-gray-600 hover:bg-gray-100"
              }`}
          >
            Comanda Cozinha
          </Link>
          <Link
            href={buildReceiptUrl(order.id, "delivery", false)}
            className={`rounded py-1.5 text-center ${receiptType === "delivery"
                ? "bg-zinc-900 text-white"
                : "text-gray-600 hover:bg-gray-100"
              }`}
          >
            Cupom Cliente/Motoboy
          </Link>
        </div>
      </div>

      {/* Exact 80mm Thermal Cupom */}
      {receiptType === "kitchen" ? (
        <article className="mx-auto w-[80mm] bg-white p-[3mm] font-mono text-[13px] leading-snug text-black shadow-md print:m-0 print:w-[80mm] print:shadow-none">
          <div className="mb-2 bg-black py-1.5 text-center text-[13px] font-bold tracking-wider text-white">
            {effectiveMode === "edit"
              ? `*** ALTERAÇÃO DE PEDIDO #${order.display_number} ***`
              : effectiveMode === "addition"
              ? `*** ACRÉSCIMO NO PEDIDO #${order.display_number} ***`
              : "*** COMANDA COZINHA ***"}
            {effectiveMode === "normal" && order.origin === "IFOOD"
              ? " (IFOOD)"
              : ""}
            {effectiveMode === "normal" && order.origin === "99FOOD"
              ? " (99FOOD)"
              : ""}
          </div>

          <section className="border-b-2 border-dashed border-black pb-2.5 text-center">
            <p className="text-[32px] font-black leading-none tracking-tight">
              #{order.display_number}
            </p>
            <p className="mt-1.5 text-[14px] font-bold uppercase">
              {formatDeliveryLabel(order)} • {formatOriginLabel(order.origin)}
            </p>
            <p className="mt-0.5 text-[12px]">
              Hora:{" "}
              {formatMaceioTime(
                effectiveMode === "edit" && order.updated_at
                  ? order.updated_at
                  : order.created_at
              )}{" "}
              • {order.customer_name}
            </p>
            {order.payment_notes ? (
              <p className="mt-1.5 border border-black px-1.5 py-0.5 text-[12px] font-bold uppercase">
                OBS PEDIDO: {order.payment_notes}
              </p>
            ) : null}
          </section>

          <section className="py-2.5">
            <div className="space-y-3">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="border-b border-dashed border-black/40 pb-2 last:border-b-0 last:pb-0"
                >
                  {effectiveMode === "edit" ? (
                    <p className="mb-0.5 text-[11px] font-black uppercase tracking-wide">
                      [ITEM ALTERADO]
                    </p>
                  ) : null}
                  <p className="text-[16px] font-black leading-tight uppercase">
                    {item.quantity}x {item.product_name}
                  </p>
                  {item.addons_json.length > 0 ? (
                    <div className="mt-1 space-y-0.5 pl-2">
                      {item.addons_json.map((addon, idx) => (
                        <p key={idx} className="text-[13px] font-semibold">
                          + {formatSelectedAddonLabel(addon, item.addons_json)}
                        </p>
                      ))}
                    </div>
                  ) : null}
                  {item.notes ? (
                    <p className="mt-1 border border-black px-1.5 py-0.5 text-[13px] font-bold uppercase">
                      OBS: {item.notes}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
        </article>
      ) : (
        <article className="mx-auto w-[80mm] bg-white p-[3mm] font-mono text-[12px] leading-snug text-black shadow-md print:m-0 print:w-[80mm] print:shadow-none">
          {order.origin === "IFOOD" ? (
            <div className="mb-2 bg-black py-1 text-center text-[12px] font-bold tracking-wider text-white">
              *** PEDIDO IFOOD ***
            </div>
          ) : order.origin === "99FOOD" ? (
            <div className="mb-2 bg-black py-1 text-center text-[12px] font-bold tracking-wider text-white">
              *** PEDIDO 99FOOD ***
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
            {settings.whatsapp ? (
              <p className="text-[10px]">
                WhatsApp: {formatPhoneBR(settings.whatsapp)}
              </p>
            ) : null}
          </header>

          <section className="border-b border-dashed border-black py-2 text-center">
            <p className="text-[16px] font-bold">
              PEDIDO #{order.display_number}
            </p>
            <p className="text-[11px]">{formatMaceioDateTime(order.created_at)}</p>
            <p className="mt-0.5 text-[11px] font-bold uppercase">
              ORIGEM: {formatOriginLabel(order.origin)} •{" "}
              {formatDeliveryLabel(order)}
            </p>
            {(order.origin === "IFOOD" || order.origin === "99FOOD") &&
            order.external_id ? (
              <p className="mt-0.5 text-[10px] font-semibold">
                Cód. Externo: {order.external_id}
              </p>
            ) : null}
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
                  {item.addons_json.map((addon, idx) => {
                    const addonTotal =
                      addon.price * Math.max(1, addon.quantity || 1);
                    return (
                      <p key={idx} className="pl-2 text-[11px]">
                        + {formatSelectedAddonLabel(addon, item.addons_json)}
                        {shouldShowIndividualAddonPrice(addon)
                          ? ` (${formatBRL(addonTotal)})`
                          : ""}
                      </p>
                    );
                  })}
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
                COMANDA ABERTA (PAGAR AO FINAL)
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
      )}
    </div>
  );
}
