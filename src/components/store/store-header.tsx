"use client";

import Image from "next/image";
import {
  AlertCircle,
  Clock,
  Instagram,
  MapPin,
  MessageCircle,
  ShoppingBag,
  Sparkles,
} from "lucide-react";
import {
  formatInstagramDisplayLabel,
  normalizeInstagramInput,
} from "@/lib/domain/store-settings";
import type { StoreOpenStatus } from "@/lib/domain/store-hours";
import { formatBRL } from "@/lib/utils/currency";
import { buildWhatsAppContactUrl } from "@/lib/utils/whatsapp";
import type { Neighborhood, StoreSettings } from "@/types/database";

interface StoreHeaderProps {
  settings: StoreSettings;
  storeStatus: StoreOpenStatus;
  neighborhoods: Neighborhood[];
}

export function StoreHeader({
  settings,
  storeStatus,
  neighborhoods,
}: StoreHeaderProps) {
  const activeNeighborhoods = neighborhoods.filter((n) => n.active);
  const minMinutes =
    activeNeighborhoods.length > 0
      ? Math.min(...activeNeighborhoods.map((n) => n.estimated_minutes))
      : 30;
  const maxMinutes =
    activeNeighborhoods.length > 0
      ? Math.max(...activeNeighborhoods.map((n) => n.estimated_minutes))
      : 50;

  const isDarkHeader = settings.theme_json.header_style === "dark";
  const instagramResult = normalizeInstagramInput(settings.instagram_url);
  const instagramUrl =
    instagramResult.ok && instagramResult.value ? instagramResult.value : null;
  const instagramLabel = instagramUrl
    ? formatInstagramDisplayLabel(instagramUrl)
    : "Instagram";
  const whatsappUrl = buildWhatsAppContactUrl(
    settings.whatsapp,
    `Olá! Vim pelo cardápio digital de ${settings.name}.`
  );
  const storeInitial = settings.name.trim().charAt(0).toUpperCase() || "L";

  return (
    <header
      style={{ borderColor: "var(--brand-border)" }}
      className="relative pb-1 lg:overflow-hidden lg:rounded-b-2xl lg:border-x lg:border-b lg:pb-0 lg:shadow-xs"
    >
      {/* Top brand accent strip */}
      <div
        className="h-1.5 w-full"
        style={{ backgroundColor: "var(--brand-primary)" }}
      />

      {/* Cover banner */}
      <div
        className="relative h-40 w-full overflow-hidden lg:h-52 xl:h-60"
        style={{
          background: !settings.banner_url
            ? "linear-gradient(135deg, var(--brand-primary), var(--brand-secondary))"
            : "var(--brand-surface-muted)",
        }}
      >
        {settings.banner_url ? (
          <Image
            src={settings.banner_url}
            alt={`Capa ${settings.name}`}
            fill
            priority
            className="object-cover object-center"
          />
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-black/10" />
      </div>

      {/* Store identity & meta card (vertical on mobile, horizontal on desktop) */}
      <div
        style={
          isDarkHeader
            ? undefined
            : {
                backgroundColor: "var(--brand-surface)",
                color: "var(--brand-text)",
              }
        }
        className={`relative z-20 -mt-4 flex w-full flex-col items-center rounded-2xl px-4 pb-3.5 shadow-sm lg:mt-0 lg:rounded-none lg:px-6 lg:py-5 lg:shadow-none ${
          isDarkHeader ? "bg-zinc-950 text-white" : ""
        }`}
      >
        <div className="flex w-full flex-col items-center lg:flex-row lg:items-center lg:justify-between lg:gap-6">
          {/* Left + Center: Logo & Store Identity */}
          <div className="flex w-full flex-col items-center lg:min-w-0 lg:flex-1 lg:flex-row lg:items-center lg:gap-5">
            <div
              className="relative -mt-10 flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full ring-2 ring-white shadow lg:-mt-14 lg:h-24 lg:w-24 lg:ring-4"
              style={{
                background:
                  "linear-gradient(to top, #ffffff, var(--brand-header, var(--brand-primary)))",
              }}
            >
              {settings.logo_url ? (
                <Image
                  src={settings.logo_url}
                  alt={settings.name}
                  fill
                  priority
                  className="object-cover"
                />
              ) : (
                <span
                  className="text-2xl font-bold lg:text-3xl"
                  style={{ color: "var(--brand-primary-foreground)" }}
                >
                  {storeInitial}
                </span>
              )}
            </div>

            <div className="mt-2 flex min-w-0 flex-col items-center text-center lg:mt-0 lg:items-start lg:text-left">
              <h1 className="text-xl font-semibold leading-7 lg:text-2xl">
                {settings.name}
              </h1>

              {settings.description ? (
                <p className="mt-1 max-w-[340px] text-xs font-light leading-relaxed opacity-80 lg:max-w-xl lg:text-sm">
                  {settings.description}
                </p>
              ) : null}

              {/* Clean Meta + Social Links Row (icon + text, zero bubbles) */}
              {settings.address_text || whatsappUrl || instagramUrl ? (
                <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[12px] font-medium lg:justify-start lg:text-[13px]">
                  {settings.address_text ? (
                    <span className="inline-flex items-center gap-1.5 opacity-85">
                      <MapPin
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: "var(--brand-primary)" }}
                      />
                      <span className="line-clamp-1">
                        {settings.address_text}
                      </span>
                    </span>
                  ) : null}

                  {whatsappUrl ? (
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="store-whatsapp-link"
                      className="inline-flex items-center gap-1.5 hover:underline"
                    >
                      <MessageCircle
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: "var(--brand-primary)" }}
                      />
                      <span>WhatsApp</span>
                    </a>
                  ) : null}

                  {instagramUrl ? (
                    <a
                      href={instagramUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="store-instagram-link"
                      className="inline-flex items-center gap-1.5 hover:underline"
                    >
                      <Instagram
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: "var(--brand-secondary)" }}
                      />
                      <span>{instagramLabel}</span>
                    </a>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          {/* Mobile Status Line */}
          <div
            data-testid="store-status-badge"
            className={`mt-2.5 inline-flex items-center gap-1.5 text-[13px] font-semibold lg:hidden ${
              storeStatus.isOpen ? "text-emerald-600" : "text-amber-500"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                storeStatus.isOpen ? "bg-emerald-500" : "bg-amber-500"
              }`}
            />
            {storeStatus.isOpen ? "Aberto agora" : "Fechado no momento"}
          </div>

          {/* Delivery / Min Order / Free Delivery Bar (bottom on mobile, right-aligned on desktop) */}
          <div
            style={{
              borderColor: isDarkHeader
                ? "rgba(255,255,255,0.12)"
                : "var(--brand-border)",
            }}
            className="mt-3 flex w-full flex-wrap items-center justify-center gap-x-4 gap-y-1.5 border-t pt-2.5 text-[13px] font-medium lg:mt-0 lg:w-auto lg:shrink-0 lg:flex-col lg:items-end lg:border-t-0 lg:pt-0"
          >
            <div
              className={`hidden items-center gap-1.5 text-sm font-semibold lg:inline-flex ${
                storeStatus.isOpen ? "text-emerald-600" : "text-amber-500"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  storeStatus.isOpen ? "bg-emerald-500" : "bg-amber-500"
                }`}
              />
              {storeStatus.isOpen ? "Aberto agora" : "Fechado no momento"}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 lg:justify-end">
              <span className="inline-flex items-center gap-1">
                <Clock
                  className="h-3.5 w-3.5"
                  style={{ color: "var(--brand-primary)" }}
                />
                {minMinutes}–{maxMinutes} min
              </span>

              <span className="inline-flex items-center gap-1">
                <ShoppingBag
                  className="h-3.5 w-3.5"
                  style={{ color: "var(--brand-primary)" }}
                />
                Pedido mín. {formatBRL(settings.min_order_value)}
              </span>
            </div>

            {settings.free_delivery_min_value !== null &&
            settings.free_delivery_min_value > 0 ? (
              <span
                style={{
                  backgroundColor: "var(--brand-primary-soft)",
                  borderColor: "var(--brand-primary)",
                }}
                className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold"
              >
                <Sparkles
                  className="h-3.5 w-3.5"
                  style={{ color: "var(--brand-primary)" }}
                />
                Frete grátis acima de{" "}
                {formatBRL(settings.free_delivery_min_value)}
              </span>
            ) : null}
          </div>
        </div>

        {!storeStatus.isOpen ? (
          <div
            role="alert"
            className="mt-3 flex w-full items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-left text-xs text-amber-900"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <p className="leading-relaxed">
              {settings.features_json.closed_message}
            </p>
          </div>
        ) : null}
      </div>
    </header>
  );
}
