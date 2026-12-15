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
import { normalizeInstagramInput } from "@/lib/domain/store-settings";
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
  const whatsappUrl = buildWhatsAppContactUrl(
    settings.whatsapp,
    `Olá! Vim pelo cardápio digital de ${settings.name}.`
  );
  const storeInitial = settings.name.trim().charAt(0).toUpperCase() || "L";

  return (
    <header className="relative pb-1">
      {/* Top brand accent strip */}
      <div
        className="h-1.5 w-full"
        style={{ backgroundColor: "var(--brand-primary)" }}
      />

      {/* Cover banner (160px mobile height) */}
      <div
        className="relative h-40 w-full overflow-hidden"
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

      {/* Overlapping rounded-2xl store card */}
      <div
        style={
          isDarkHeader
            ? undefined
            : {
                backgroundColor: "var(--brand-surface)",
                color: "var(--brand-text)",
              }
        }
        className={`relative z-20 -mt-4 flex w-full flex-col items-center rounded-2xl px-4 pb-3.5 shadow-sm ${
          isDarkHeader ? "bg-zinc-950 text-white" : ""
        }`}
      >
        {/* Centered circular 80x80 logo */}
        <div
          className="relative -mt-10 flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full ring-2 ring-white shadow"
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
              className="text-2xl font-bold"
              style={{ color: "var(--brand-primary-foreground)" }}
            >
              {storeInitial}
            </span>
          )}
        </div>

        {/* Store Name */}
        <h1 className="mt-2 text-center text-xl font-semibold leading-7">
          {settings.name}
        </h1>

        {/* Address */}
        {settings.address_text ? (
          <div className="mt-1 flex items-center justify-center gap-1 text-center text-[12px] font-medium opacity-80">
            <MapPin
              className="h-3.5 w-3.5 shrink-0"
              style={{ color: "var(--brand-primary)" }}
            />
            <span className="line-clamp-1">{settings.address_text}</span>
          </div>
        ) : null}

        {settings.description ? (
          <p className="mt-1.5 max-w-[340px] text-center text-xs font-light leading-relaxed opacity-80">
            {settings.description}
          </p>
        ) : null}

        {/* Social & Contact Pills (WhatsApp + Instagram) */}
        {whatsappUrl || instagramUrl ? (
          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
            {whatsappUrl ? (
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="store-whatsapp-link"
                style={{
                  backgroundColor: "var(--brand-primary)",
                  color: "var(--brand-primary-foreground)",
                }}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold shadow-xs transition hover:opacity-90"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                WhatsApp
              </a>
            ) : null}

            {instagramUrl ? (
              <a
                href={instagramUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="store-instagram-link"
                style={{
                  backgroundColor: "var(--brand-secondary)",
                  color: "var(--brand-secondary-foreground)",
                }}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold shadow-xs transition hover:opacity-90"
              >
                <Instagram className="h-3.5 w-3.5" />
                Instagram
              </a>
            ) : null}
          </div>
        ) : null}

        {/* Open / Closed Status Line */}
        <div
          data-testid="store-status-badge"
          className={`mt-2.5 inline-flex items-center gap-1.5 text-[13px] font-semibold ${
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

        {/* Delivery / Min Order / Free Delivery Bar */}
        <div
          style={{
            borderColor: isDarkHeader
              ? "rgba(255,255,255,0.12)"
              : "var(--brand-border)",
          }}
          className="mt-3 flex w-full flex-wrap items-center justify-center gap-x-4 gap-y-1.5 border-t pt-2.5 text-[13px] font-medium"
        >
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
