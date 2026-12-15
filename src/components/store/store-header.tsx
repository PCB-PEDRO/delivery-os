"use client";

import Image from "next/image";
import {
  AlertCircle,
  Clock,
  Instagram,
  MapPin,
  ShoppingBag,
  Sparkles,
} from "lucide-react";
import { isSafeExternalUrl } from "@/lib/domain/store-settings";
import type { StoreOpenStatus } from "@/lib/domain/store-hours";
import { formatBRL } from "@/lib/utils/currency";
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
  const hasInstagram =
    Boolean(settings.instagram_url.trim()) &&
    isSafeExternalUrl(settings.instagram_url);
  const storeInitial = settings.name.trim().charAt(0).toUpperCase() || "L";

  return (
    <header className="relative pb-1">
      {/* Cover banner (Oxe Menu 160px mobile height) */}
      <div
        className="relative h-40 w-full overflow-hidden bg-gray-200"
        style={
          !settings.banner_url
            ? {
                background:
                  "linear-gradient(135deg, var(--brand-primary), var(--brand-secondary))",
              }
            : undefined
        }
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
        className={`relative z-20 -mt-4 flex w-full flex-col items-center rounded-2xl px-4 pb-3.5 shadow-sm ${
          isDarkHeader ? "bg-zinc-950 text-white" : "bg-white text-[var(--brand-text)]"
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
        <h1
          className={`mt-2 text-center text-xl font-semibold leading-7 ${
            isDarkHeader ? "text-white" : "text-[var(--brand-text)]"
          }`}
        >
          {settings.name}
        </h1>

        {/* Meta Info Row */}
        <div
          className={`mt-1.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[13px] font-medium ${
            isDarkHeader ? "text-zinc-300" : "text-gray-600"
          }`}
        >
          {settings.address_text ? (
            <span className="inline-flex items-center gap-1 text-center">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--brand-primary)]" />
              <span className="line-clamp-1">{settings.address_text}</span>
            </span>
          ) : null}

          {hasInstagram ? (
            <a
              href={settings.instagram_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 hover:underline"
            >
              <Instagram className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
              <span>Instagram</span>
            </a>
          ) : null}
        </div>

        <p
          className={`mt-1 max-w-[340px] text-center text-xs font-light leading-relaxed ${
            isDarkHeader ? "text-zinc-400" : "text-gray-500"
          }`}
        >
          {settings.description}
        </p>

        {/* Open / Closed Status Line (Oxe Menu centered semibold text) */}
        <div
          data-testid="store-status-badge"
          className={`mt-2 inline-flex items-center gap-1.5 text-[13px] font-semibold ${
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
          className={`mt-3 flex w-full flex-wrap items-center justify-center gap-x-4 gap-y-1.5 border-t pt-2.5 text-[13px] font-medium ${
            isDarkHeader
              ? "border-white/10 text-zinc-200"
              : "border-black/10 text-gray-700"
          }`}
        >
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3.5 w-3.5 text-gray-500" />
            {minMinutes}–{maxMinutes} min
          </span>

          <span className="inline-flex items-center gap-1">
            <ShoppingBag className="h-3.5 w-3.5 text-gray-500" />
            Pedido mín. {formatBRL(settings.min_order_value)}
          </span>

          {settings.free_delivery_min_value !== null &&
          settings.free_delivery_min_value > 0 ? (
            <span className="inline-flex items-center gap-1 font-semibold text-[var(--brand-primary)]">
              <Sparkles className="h-3.5 w-3.5" />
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
