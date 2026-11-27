import { formatBRL } from "@/lib/utils/currency";
import type {
  AddressData,
  CartItem,
  DeliveryType,
  PaymentMethod,
} from "@/types/database";

export interface WhatsAppOrderPayload {
  displayNumber?: number;
  storeName: string;
  customerName: string;
  customerPhone: string;
  deliveryType: DeliveryType;
  address: AddressData | null;
  items: CartItem[];
  subtotal: number;
  couponCode: string | null;
  discountAmount: number;
  deliveryFee: number;
  total: number;
  paymentMethod: PaymentMethod;
  changeFor: number | null;
}

export function sanitizePhoneDigits(raw: string): string {
  return raw.replace(/\D/g, "");
}

export function formatPhoneBR(raw: string): string {
  const digits = sanitizePhoneDigits(raw);
  if (digits.length === 11) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return raw;
}

function getDeliveryLabel(deliveryType: DeliveryType): string {
  switch (deliveryType) {
    case "DELIVERY":
      return "Entrega (Delivery)";
    case "PICKUP":
      return "Retirada no Balcão";
    case "DINE_IN":
      return "Consumo no Local";
  }
}

function getPaymentLabel(method: PaymentMethod): string {
  switch (method) {
    case "PIX":
      return "PIX";
    case "CARD_ON_DELIVERY":
      return "Cartão na entrega/retirada";
    case "CASH":
      return "Dinheiro";
  }
}

export function buildWhatsAppOrderMessage(
  payload: WhatsAppOrderPayload
): string {
  const headerLine = payload.displayNumber
    ? `*Pedido #${payload.displayNumber} — ${payload.storeName}*`
    : `*Novo Pedido — ${payload.storeName}*`;

  const lines: string[] = [
    headerLine,
    "",
    `*Cliente:* ${payload.customerName}`,
    `*WhatsApp:* ${formatPhoneBR(payload.customerPhone)}`,
    `*Modalidade:* ${getDeliveryLabel(payload.deliveryType)}`,
  ];

  if (payload.deliveryType === "DELIVERY" && payload.address) {
    const addr = payload.address;
    lines.push(
      `*Endereço:* ${addr.street}, ${addr.number}${
        addr.complement ? ` (${addr.complement})` : ""
      } — ${addr.neighborhood_name}`
    );
    if (addr.reference) {
      lines.push(`*Referência:* ${addr.reference}`);
    }
  }

  lines.push("", "*Itens do pedido:*");

  for (const item of payload.items) {
    lines.push(
      `• ${item.quantity}x ${item.product_name} — ${formatBRL(item.total_price)}`
    );
    for (const addon of item.selected_addons) {
      const priceText =
        addon.price > 0 ? ` (+${formatBRL(addon.price)})` : "";
      lines.push(`   - ${addon.group_name}: ${addon.item_name}${priceText}`);
    }
    if (item.notes.trim()) {
      lines.push(`   _Obs: ${item.notes.trim()}_`);
    }
  }

  lines.push("", `*Subtotal:* ${formatBRL(payload.subtotal)}`);

  if (payload.discountAmount > 0) {
    lines.push(
      `*Desconto${
        payload.couponCode ? ` (${payload.couponCode})` : ""
      }:* -${formatBRL(payload.discountAmount)}`
    );
  }

  if (payload.deliveryType === "DELIVERY") {
    lines.push(
      `*Taxa de entrega:* ${
        payload.deliveryFee === 0 ? "Grátis" : formatBRL(payload.deliveryFee)
      }`
    );
  } else {
    lines.push(`*Taxa de entrega:* ${formatBRL(0)}`);
  }

  lines.push(`*Total:* ${formatBRL(payload.total)}`);
  lines.push(`*Pagamento:* ${getPaymentLabel(payload.paymentMethod)}`);

  if (payload.paymentMethod === "CASH") {
    lines.push(
      payload.changeFor && payload.changeFor > 0
        ? `*Troco para:* ${formatBRL(payload.changeFor)}`
        : "*Troco:* Não precisa (valor exato)"
    );
  }

  return lines.join("\n");
}

export function buildWhatsAppOrderUrl(
  storeWhatsapp: string,
  message: string
): string {
  const digits = sanitizePhoneDigits(storeWhatsapp);
  const fullNumber = digits.startsWith("55") ? digits : `55${digits}`;
  return `https://wa.me/${fullNumber}?text=${encodeURIComponent(message)}`;
}
