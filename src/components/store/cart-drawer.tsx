"use client";

import * as React from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Loader2,
  MapPin,
  Minus,
  Plus,
  QrCode,
  ShoppingBag,
  Store,
  Tag,
  Truck,
} from "lucide-react";
import { useForm } from "react-hook-form";
import { NeighborhoodCombobox } from "@/components/shared/neighborhood-combobox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SideDrawer } from "@/components/ui/modal-sheet";
import {
  expandSelectedAddonIds,
  formatSelectedAddonLabel,
  shouldShowIndividualAddonPrice,
} from "@/lib/domain/addons";
import {
  calculateOrderTotals,
  createCheckoutFormSchema,
  validateCoupon,
  type CheckoutFormValues,
} from "@/lib/domain/checkout";
import type { StoreOpenStatus } from "@/lib/domain/store-hours";
import { saveActiveOrderTracking } from "@/lib/store/active-order-storage";
import { useCartStore } from "@/lib/store/cart-store";
import { formatBRL } from "@/lib/utils/currency";
import type { CreateOrderResponseData } from "@/lib/orders/types";
import type {
  Coupon,
  DeliveryType,
  Neighborhood,
  PaymentMethod,
  StoreSettings,
} from "@/types/database";

interface CartDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: StoreSettings;
  storeStatus: StoreOpenStatus;
  neighborhoods: Neighborhood[];
  coupons: Coupon[];
}

interface CompletedOrderPreview {
  orderId: string;
  displayNumber: number;
  message: string;
  whatsappUrl: string;
  total: number;
}

const PAYMENT_OPTIONS: {
  id: PaymentMethod;
  label: string;
  icon: typeof QrCode;
}[] = [
  { id: "PIX", label: "PIX", icon: QrCode },
  { id: "CARD_ON_DELIVERY", label: "Cartão", icon: CreditCard },
  { id: "CASH", label: "Dinheiro", icon: Banknote },
];

export function CartDrawer({
  open,
  onOpenChange,
  settings,
  storeStatus,
  neighborhoods,
  coupons,
}: CartDrawerProps) {
  const router = useRouter();

  const {
    items,
    deliveryType,
    neighborhoodId,
    couponCode,
    paymentMethod,
    updateItemQuantity,
    removeItem,
    clearCart,
    setDeliveryType,
    setNeighborhoodId,
    setCouponCode,
    setPaymentMethod,
  } = useCartStore();

  const [couponInput, setCouponInput] = React.useState(couponCode);
  const [couponError, setCouponError] = React.useState<string | null>(null);
  const [copiedPix, setCopiedPix] = React.useState(false);
  const [copiedSummary, setCopiedSummary] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [completedOrder, setCompletedOrder] =
    React.useState<CompletedOrderPreview | null>(null);

  const activeNeighborhoods = React.useMemo(
    () => neighborhoods.filter((n) => n.active),
    [neighborhoods]
  );

  React.useEffect(() => {
    if (open) {
      setCouponInput(couponCode);
    }
  }, [open, couponCode]);

  const availableDeliveryModes = React.useMemo(() => {
    const modes: { id: DeliveryType; label: string; icon: typeof Truck }[] = [];
    if (settings.features_json.enable_delivery) {
      modes.push({ id: "DELIVERY", label: "Entrega", icon: Truck });
    }
    if (settings.features_json.enable_pickup) {
      modes.push({ id: "PICKUP", label: "Retirada", icon: Store });
    }
    if (settings.features_json.enable_dine_in) {
      modes.push({ id: "DINE_IN", label: "Mesa", icon: ShoppingBag });
    }
    return modes;
  }, [settings.features_json]);

  React.useEffect(() => {
    if (
      availableDeliveryModes.length > 0 &&
      !availableDeliveryModes.some((m) => m.id === deliveryType)
    ) {
      setDeliveryType(availableDeliveryModes[0].id);
    }
  }, [availableDeliveryModes, deliveryType, setDeliveryType]);

  const allowedPaymentMethods = settings.features_json.payment_methods;
  React.useEffect(() => {
    if (
      allowedPaymentMethods.length > 0 &&
      !allowedPaymentMethods.includes(paymentMethod)
    ) {
      setPaymentMethod(allowedPaymentMethods[0]);
    }
  }, [allowedPaymentMethods, paymentMethod, setPaymentMethod]);

  const hasAutoSelectedNeighborhoodRef = React.useRef(false);
  React.useEffect(() => {
    if (
      deliveryType === "DELIVERY" &&
      !neighborhoodId &&
      activeNeighborhoods.length > 0 &&
      !hasAutoSelectedNeighborhoodRef.current
    ) {
      hasAutoSelectedNeighborhoodRef.current = true;
      setNeighborhoodId(activeNeighborhoods[0].id);
    } else if (neighborhoodId) {
      hasAutoSelectedNeighborhoodRef.current = true;
    }
  }, [deliveryType, neighborhoodId, activeNeighborhoods, setNeighborhoodId]);

  const selectedNeighborhood =
    activeNeighborhoods.find((n) => n.id === neighborhoodId) ?? null;

  const currentSubtotal = items.reduce((sum, item) => sum + item.total_price, 0);

  const couponValidation = React.useMemo(() => {
    if (!settings.features_json.enable_coupons || !couponCode.trim()) {
      return null;
    }
    return validateCoupon(couponCode, coupons, currentSubtotal);
  }, [
    settings.features_json.enable_coupons,
    couponCode,
    coupons,
    currentSubtotal,
  ]);

  const appliedCoupon = couponValidation?.valid ? couponValidation.coupon : null;

  const totals = calculateOrderTotals({
    items,
    deliveryType,
    neighborhood: selectedNeighborhood,
    coupon: appliedCoupon,
    freeDeliveryMinValue: settings.free_delivery_min_value,
  });

  const checkoutSchema = React.useMemo(
    () =>
      createCheckoutFormSchema({
        deliveryType,
        total: totals.total,
        allowedPaymentMethods,
      }),
    [deliveryType, totals.total, allowedPaymentMethods]
  );

  const {
    register,
    handleSubmit,
    setValue,
    reset,
    formState: { errors },
  } = useForm<CheckoutFormValues>({
    resolver: zodResolver(checkoutSchema),
    defaultValues: {
      customerName: "",
      customerPhone: "",
      neighborhoodId,
      street: "",
      number: "",
      complement: "",
      reference: "",
      paymentMethod,
      changeFor: "",
    },
  });

  React.useEffect(() => {
    setValue("neighborhoodId", neighborhoodId, {
      shouldValidate: Boolean(errors.neighborhoodId),
    });
  }, [neighborhoodId, setValue, errors.neighborhoodId]);

  React.useEffect(() => {
    setValue("paymentMethod", paymentMethod);
  }, [paymentMethod, setValue]);

  const handleApplyCoupon = () => {
    const check = validateCoupon(couponInput, coupons, totals.subtotal);
    if (!check.valid) {
      setCouponError(check.error ?? "Cupom inválido.");
      return;
    }
    setCouponError(null);
    setCouponCode(check.coupon?.code ?? couponInput.trim().toUpperCase());
  };

  const handleRemoveCoupon = () => {
    setCouponCode("");
    setCouponInput("");
    setCouponError(null);
  };

  const handleCopyPix = async () => {
    try {
      await navigator.clipboard.writeText(settings.features_json.pix_key);
      setCopiedPix(true);
      setTimeout(() => setCopiedPix(false), 2000);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  const belowMinOrder = totals.subtotal < settings.min_order_value;
  const canSubmitOrder =
    storeStatus.isOpen && !belowMinOrder && items.length > 0 && !isSubmitting;

  const onSubmit = async (values: CheckoutFormValues) => {
    if (!canSubmitOrder) return;

    setIsSubmitting(true);
    setSubmitError(null);

    const parsedChange =
      values.paymentMethod === "CASH" &&
      values.changeFor &&
      values.changeFor.trim()
        ? Number(values.changeFor.replace(",", "."))
        : null;

    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          customerName: values.customerName.trim(),
          customerPhone: values.customerPhone.trim(),
          deliveryType,
          neighborhoodId:
            deliveryType === "DELIVERY" ? neighborhoodId : undefined,
          address:
            deliveryType === "DELIVERY"
              ? {
                  street: values.street?.trim() ?? "",
                  number: values.number?.trim() ?? "",
                  complement: values.complement?.trim() || undefined,
                  reference: values.reference?.trim() || undefined,
                }
              : undefined,
          couponCode: appliedCoupon?.code ?? (couponCode.trim() || undefined),
          paymentMethod: values.paymentMethod,
          changeFor: parsedChange,
          items: items.map((item) => ({
            productId: item.product_id,
            quantity: item.quantity,
            selectedAddonItemIds: expandSelectedAddonIds(item.selected_addons),
            notes: item.notes || undefined,
          })),
        }),
      });

      const payload = (await response.json()) as
        | CreateOrderResponseData
        | { error?: string };

      if (!response.ok || !("orderId" in payload)) {
        setSubmitError(
          "error" in payload && payload.error
            ? payload.error
            : "Não foi possível registrar seu pedido. Tente novamente."
        );
        return;
      }

      clearCart();
      reset();
      setCouponError(null);

      if (payload.trackingToken) {
        saveActiveOrderTracking({
          trackingToken: payload.trackingToken,
          orderNumber: payload.displayNumber,
          createdAt: new Date().toISOString(),
        });
        onOpenChange(false);
        router.push(`/pedido/${payload.trackingToken}`);
        return;
      }

      setCompletedOrder({
        orderId: payload.orderId,
        displayNumber: payload.displayNumber,
        message: payload.whatsappMessage,
        whatsappUrl: payload.whatsappUrl,
        total: payload.total,
      });
    } catch {
      setSubmitError(
        "Erro de conexão ao enviar o pedido. Verifique sua internet e tente novamente."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopySummary = async () => {
    if (!completedOrder) return;
    try {
      await navigator.clipboard.writeText(completedOrder.message);
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleCloseConfirmation = () => {
    setCompletedOrder(null);
    setSubmitError(null);
    onOpenChange(false);
  };

  return (
    <SideDrawer
      open={open}
      onOpenChange={(next) => {
        if (!next && completedOrder) {
          setCompletedOrder(null);
        }
        onOpenChange(next);
      }}
      title={completedOrder ? "Pedido pronto!" : settings.name}
      description={
        completedOrder
          ? "Envie o resumo no WhatsApp para confirmar seu pedido"
          : `Sua sacola • ${items.length} ${items.length === 1 ? "item" : "itens"}`
      }
    >
      {completedOrder ? (
        <div
          className="flex flex-1 flex-col justify-between overflow-y-auto p-4"
          data-testid="order-confirmation-panel"
        >
          <div className="space-y-4">
            <div className="flex flex-col items-center rounded-lg border border-black/[0.06] bg-white p-5 text-center shadow-xs">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                <CheckCircle2 className="h-7 w-7" />
              </div>
              <h3 className="mt-3 text-base font-semibold text-gray-800">
                Pedido{" "}
                <span data-testid="order-display-number">
                  #{completedOrder.displayNumber}
                </span>{" "}
                registrado!
              </h3>
              <p className="mt-1 text-xs text-gray-500">
                Total confirmado:{" "}
                <strong className="text-gray-800">
                  {formatBRL(completedOrder.total)}
                </strong>
              </p>
            </div>

            <div className="rounded-lg border border-black/12 bg-white p-3.5">
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-500">
                Prévia da mensagem
              </p>
              <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-gray-700">
                {completedOrder.message}
              </pre>
            </div>
          </div>

          <div className="mt-4 space-y-2 border-t border-black/10 pt-4">
            <Button variant="brand" size="lg" asChild className="w-full">
              <a
                href={completedOrder.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="whatsapp-order-link"
              >
                Enviar pedido no WhatsApp
                <ExternalLink className="h-4 w-4" />
              </a>
            </Button>

            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleCopySummary}
              >
                <Copy className="h-4 w-4" />
                {copiedSummary ? "Copiado!" : "Copiar resumo"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={handleCloseConfirmation}
              >
                Voltar ao cardápio
              </Button>
            </div>
          </div>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-gray-200 text-gray-500">
            <ShoppingBag className="h-8 w-8" />
          </div>
          <h3 className="mt-4 text-base font-medium text-gray-800">
            Sua sacola está vazia
          </h3>
          <p className="mt-1 text-xs text-gray-500">
            Adicione itens do cardápio para montar o seu pedido.
          </p>
          <Button
            type="button"
            variant="brand"
            className="mt-5"
            onClick={() => onOpenChange(false)}
          >
            Explorar cardápio
          </Button>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit(onSubmit)}
          className="flex flex-1 flex-col overflow-hidden"
          noValidate
        >
          <div className="flex-1 space-y-3 overflow-y-auto p-3">
            {/* Store Closed Alert */}
            {!storeStatus.isOpen ? (
              <div
                role="alert"
                data-testid="closed-checkout-alert"
                className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div>
                  <p className="font-semibold">Loja fechada no momento</p>
                  <p className="mt-0.5 leading-relaxed">
                    {settings.features_json.closed_message}
                  </p>
                </div>
              </div>
            ) : null}

            {/* Cart Items (Oxe Menu /sacola style) */}
            <section className="rounded-lg border border-black/[0.08] bg-white p-3.5 shadow-xs">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-base font-medium text-gray-700">
                  Sua sacola
                </h3>
                <button
                  type="button"
                  onClick={clearCart}
                  className="text-xs font-medium uppercase text-gray-700 hover:underline cursor-pointer"
                >
                  LIMPAR
                </button>
              </div>

              <div className="divide-y divide-gray-200">
                {items.map((item) => (
                  <div
                    key={item.cartItemId}
                    className="flex items-start justify-between gap-3 py-3 first:pt-1 last:pb-1"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-sm font-medium text-gray-700">
                          {item.quantity} x {item.product_name}
                        </p>
                        <span className="shrink-0 text-sm font-normal text-gray-700">
                          {formatBRL(item.total_price)}
                        </span>
                      </div>

                      {item.selected_addons.length > 0 ? (
                        <p className="mt-1 text-xs font-light leading-4 text-gray-600">
                          {item.selected_addons
                            .map((addon) => {
                              const addonTotal = addon.price * addon.quantity;
                              const label = formatSelectedAddonLabel(
                                addon,
                                item.selected_addons
                              );
                              return `${label}${
                                shouldShowIndividualAddonPrice(addon)
                                  ? ` (+${formatBRL(addonTotal)})`
                                  : ""
                              }`;
                            })
                            .join(", ")}
                        </p>
                      ) : null}

                      {item.notes ? (
                        <p className="mt-1 text-xs italic text-gray-500">
                          Obs: {item.notes}
                        </p>
                      ) : null}

                      <div className="mt-2.5 flex items-center gap-6">
                        <div className="flex items-center rounded-md bg-gray-100">
                          <button
                            type="button"
                            onClick={() =>
                              updateItemQuantity(
                                item.cartItemId,
                                item.quantity - 1
                              )
                            }
                            aria-label="Diminuir item"
                            className="flex h-8 w-8 items-center justify-center text-gray-700 hover:bg-gray-200 cursor-pointer"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="w-6 text-center text-xs font-medium text-gray-700">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              updateItemQuantity(
                                item.cartItemId,
                                item.quantity + 1
                              )
                            }
                            aria-label="Aumentar item"
                            className="flex h-8 w-8 items-center justify-center text-gray-700 hover:bg-gray-200 cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => removeItem(item.cartItemId)}
                          aria-label={`Remover ${item.product_name}`}
                          className="text-[13px] font-medium text-gray-400 hover:text-rose-600 cursor-pointer"
                        >
                          Remover
                        </button>
                      </div>
                    </div>

                    <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-md bg-gray-100">
                      <Image
                        src={item.product_image}
                        alt={item.product_name}
                        fill
                        className="object-cover"
                      />
                    </div>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="mt-2 block w-full rounded-md py-2.5 text-center text-sm font-medium text-[var(--brand-primary)] transition hover:bg-gray-100 cursor-pointer"
              >
                ADICIONAR MAIS ITENS
              </button>
            </section>

            {/* Coupon */}
            {settings.features_json.enable_coupons ? (
              <section className="rounded-lg border border-black/[0.08] bg-white p-3.5 shadow-xs">
                <Label
                  htmlFor="coupon-code-input"
                  className="mb-2 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-gray-500"
                >
                  <Tag className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
                  Tem um cupom? Insira o código
                </Label>

                {appliedCoupon ? (
                  <div className="flex items-center justify-between rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2">
                    <div>
                      <p className="text-xs font-semibold text-emerald-800">
                        {appliedCoupon.code} aplicado!
                      </p>
                      <p className="text-xs text-emerald-700">
                        Desconto de {formatBRL(totals.discountAmount)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleRemoveCoupon}
                      className="text-rose-600 hover:bg-rose-100"
                    >
                      Remover
                    </Button>
                  </div>
                ) : (
                  <div>
                    <div className="flex gap-2">
                      <Input
                        id="coupon-code-input"
                        value={couponInput}
                        onChange={(e) => {
                          setCouponInput(e.target.value.toUpperCase());
                          setCouponError(null);
                        }}
                        placeholder="Ex: DELIS10"
                        className="rounded-md border-black/12 uppercase"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleApplyCoupon}
                        data-testid="apply-coupon-btn"
                      >
                        Aplicar
                      </Button>
                    </div>
                    {couponError ? (
                      <p className="mt-1.5 text-xs font-medium text-rose-600">
                        {couponError}
                      </p>
                    ) : couponCode && couponValidation && !couponValidation.valid ? (
                      <p className="mt-1.5 text-xs font-medium text-rose-600">
                        {couponValidation.error}
                      </p>
                    ) : null}
                  </div>
                )}
              </section>
            ) : null}

            {/* Delivery Type & Address */}
            <section className="space-y-3 rounded-lg border border-black/[0.08] bg-white p-3.5 shadow-xs">
              <p className="text-xs font-medium uppercase tracking-wide text-gray-500">
                Como deseja receber?
              </p>

              <div className="grid grid-cols-2 gap-2">
                {availableDeliveryModes.map((mode) => {
                  const Icon = mode.icon;
                  const active = deliveryType === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setDeliveryType(mode.id)}
                      data-testid={`delivery-mode-${mode.id}`}
                      className={`flex min-h-[44px] items-center justify-center gap-2 rounded-md border px-3 py-2 text-xs font-medium transition cursor-pointer ${
                        active
                          ? "border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-text)]"
                          : "border-black/12 bg-white text-gray-600 hover:bg-gray-50"
                      }`}
                    >
                      <Icon className="h-4 w-4 text-[var(--brand-primary)]" />
                      {mode.label}
                    </button>
                  );
                })}
              </div>

              {deliveryType === "DELIVERY" ? (
                <div className="space-y-3 pt-1">
                  {settings.free_delivery_min_value !== null &&
                  settings.free_delivery_min_value > 0 ? (
                    <div className="rounded-md bg-gray-100 px-3 py-2 text-xs">
                      {totals.isFreeDelivery ? (
                        <span className="font-semibold text-emerald-700">
                          Parabéns! Você ganhou frete grátis neste pedido.
                        </span>
                      ) : (
                        <span className="text-gray-600">
                          Faltam{" "}
                          <strong className="text-gray-800">
                            {formatBRL(totals.freeDeliveryRemaining)}
                          </strong>{" "}
                          para ganhar frete grátis.
                        </span>
                      )}
                    </div>
                  ) : null}

                  <div>
                    <Label htmlFor="neighborhood-select" className="mb-1">
                      Bairro *
                    </Label>
                    <NeighborhoodCombobox
                      id="neighborhood-select"
                      dataTestId="neighborhood-select"
                      neighborhoods={activeNeighborhoods}
                      value={neighborhoodId}
                      onChange={setNeighborhoodId}
                      variant="store"
                      showEstimatedMinutes
                      hasError={Boolean(errors.neighborhoodId)}
                      placeholder="Digite ou selecione seu bairro..."
                    />
                    {errors.neighborhoodId ? (
                      <p className="mt-1 text-xs text-rose-600">
                        {errors.neighborhoodId.message}
                      </p>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2">
                      <Label htmlFor="street-input" className="mb-1">
                        Rua / Avenida *
                      </Label>
                      <Input
                        id="street-input"
                        placeholder="Ex: Rua Eng. Mário de Gusmão"
                        className="rounded-md border-black/12"
                        {...register("street")}
                      />
                      {errors.street ? (
                        <p className="mt-1 text-xs text-rose-600">
                          {errors.street.message}
                        </p>
                      ) : null}
                    </div>

                    <div>
                      <Label htmlFor="number-input" className="mb-1">
                        Número *
                      </Label>
                      <Input
                        id="number-input"
                        placeholder="420"
                        className="rounded-md border-black/12"
                        {...register("number")}
                      />
                      {errors.number ? (
                        <p className="mt-1 text-xs text-rose-600">
                          {errors.number.message}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label htmlFor="complement-input" className="mb-1">
                        Complemento
                      </Label>
                      <Input
                        id="complement-input"
                        placeholder="Apto 302"
                        className="rounded-md border-black/12"
                        {...register("complement")}
                      />
                    </div>
                    <div>
                      <Label htmlFor="reference-input" className="mb-1">
                        Ponto de referência
                      </Label>
                      <Input
                        id="reference-input"
                        placeholder="Próx. à praça"
                        className="rounded-md border-black/12"
                        {...register("reference")}
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-2 rounded-md bg-gray-100 p-3 text-xs text-gray-700">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
                  <div>
                    <p className="font-semibold text-gray-800">
                      Retirada no balcão (Taxa {formatBRL(0)})
                    </p>
                    <p className="mt-0.5">{settings.address_text}</p>
                  </div>
                </div>
              )}
            </section>

            {/* Customer Details */}
            <section className="space-y-3 rounded-lg border border-black/[0.08] bg-white p-3.5 shadow-xs">
              <p className="text-xs font-medium uppercase tracking-wide text-gray-500">
                Seus dados
              </p>

              <div>
                <Label htmlFor="customer-name" className="mb-1">
                  Nome completo *
                </Label>
                <Input
                  id="customer-name"
                  placeholder="Como devemos te chamar?"
                  className="rounded-md border-black/12"
                  {...register("customerName")}
                />
                {errors.customerName ? (
                  <p className="mt-1 text-xs text-rose-600">
                    {errors.customerName.message}
                  </p>
                ) : null}
              </div>

              <div>
                <Label htmlFor="customer-phone" className="mb-1">
                  WhatsApp *
                </Label>
                <Input
                  id="customer-phone"
                  type="tel"
                  placeholder="(82) 99999-9999"
                  className="rounded-md border-black/12"
                  {...register("customerPhone")}
                />
                {errors.customerPhone ? (
                  <p className="mt-1 text-xs text-rose-600">
                    {errors.customerPhone.message}
                  </p>
                ) : null}
              </div>
            </section>

            {/* Payment Method */}
            <section className="space-y-3 rounded-lg border border-black/[0.08] bg-white p-3.5 shadow-xs">
              <p className="text-xs font-medium uppercase tracking-wide text-gray-500">
                Forma de pagamento
              </p>

              <div className="grid grid-cols-3 gap-2">
                {PAYMENT_OPTIONS.filter((opt) =>
                  allowedPaymentMethods.includes(opt.id)
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = paymentMethod === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPaymentMethod(opt.id)}
                      data-testid={`payment-${opt.id}`}
                      className={`flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-md border px-2 py-2 text-xs font-medium transition cursor-pointer ${
                        active
                          ? "border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-text)]"
                          : "border-black/12 bg-white text-gray-600 hover:bg-gray-50"
                      }`}
                    >
                      <Icon className="h-4 w-4 text-[var(--brand-primary)]" />
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {paymentMethod === "PIX" && settings.features_json.pix_key ? (
                <div className="flex items-center justify-between gap-2 rounded-md bg-gray-100 p-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-800">
                      Chave PIX da loja
                    </p>
                    <p className="truncate text-gray-600">
                      {settings.features_json.pix_key}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleCopyPix}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {copiedPix ? "Copiado" : "Copiar"}
                  </Button>
                </div>
              ) : null}

              {paymentMethod === "CARD_ON_DELIVERY" &&
              settings.features_json.card_brands.length > 0 ? (
                <p className="rounded-md bg-gray-100 px-3 py-2 text-xs text-gray-600">
                  Bandeiras aceitas:{" "}
                  <strong className="text-gray-800">
                    {settings.features_json.card_brands.join(", ")}
                  </strong>
                </p>
              ) : null}

              {paymentMethod === "CASH" ? (
                <div>
                  <Label htmlFor="change-for-input" className="mb-1">
                    Troco para quanto? (opcional se não precisar)
                  </Label>
                  <Input
                    id="change-for-input"
                    data-testid="change-for-input"
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder={`Ex: ${Math.ceil(totals.total / 10) * 10}`}
                    className="rounded-md border-black/12"
                    {...register("changeFor")}
                  />
                  {errors.changeFor ? (
                    <p
                      data-testid="change-for-error"
                      className="mt-1 text-xs font-medium text-rose-600"
                    >
                      {errors.changeFor.message}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </section>

            {/* Totals Breakdown */}
            <section className="space-y-1.5 rounded-lg border border-black/[0.08] bg-white p-3.5 text-sm shadow-xs">
              <div className="flex justify-between text-gray-600">
                <span>Subtotal</span>
                <span data-testid="summary-subtotal">
                  {formatBRL(totals.subtotal)}
                </span>
              </div>

              {totals.discountAmount > 0 ? (
                <div className="flex justify-between text-emerald-700">
                  <span>
                    Desconto ({appliedCoupon?.code ?? "Cupom"})
                  </span>
                  <span data-testid="summary-discount">
                    -{formatBRL(totals.discountAmount)}
                  </span>
                </div>
              ) : null}

              <div className="flex justify-between text-gray-600">
                <span>Taxa de entrega</span>
                <span data-testid="summary-delivery-fee">
                  {deliveryType !== "DELIVERY" || totals.isFreeDelivery
                    ? totals.isFreeDelivery
                      ? "Grátis"
                      : formatBRL(0)
                    : selectedNeighborhood
                    ? formatBRL(totals.deliveryFee)
                    : "Selecione o bairro"}
                </span>
              </div>

              <div className="flex justify-between border-t border-gray-200 pt-2 text-base font-medium text-gray-700">
                <span>Total</span>
                <span data-testid="summary-total">
                  {formatBRL(totals.total)}
                </span>
              </div>
            </section>
          </div>

          {/* Sticky Checkout Submit */}
          <div className="border-t border-black/10 bg-white px-4 py-3">
            {submitError ? (
              <div
                role="alert"
                data-testid="submit-order-error"
                className="mb-2 flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{submitError}</span>
              </div>
            ) : null}

            {belowMinOrder ? (
              <div className="mb-2 flex items-center justify-between rounded-md bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                <span>
                  Pedido mínimo: {formatBRL(settings.min_order_value)}
                </span>
                <Badge variant="secondary">
                  Faltam {formatBRL(settings.min_order_value - totals.subtotal)}
                </Badge>
              </div>
            ) : null}

            <Button
              type="submit"
              variant="brand"
              size="lg"
              disabled={!canSubmitOrder}
              data-testid="submit-order-btn"
              className="h-12 w-full justify-between rounded-md text-base font-medium"
            >
              <span className="inline-flex items-center gap-2">
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Enviando pedido...
                  </>
                ) : !storeStatus.isOpen ? (
                  "Loja fechada no momento"
                ) : (
                  "Continuar pedido"
                )}
              </span>
              <span>{formatBRL(totals.total)}</span>
            </Button>
          </div>
        </form>
      )}
    </SideDrawer>
  );
}
