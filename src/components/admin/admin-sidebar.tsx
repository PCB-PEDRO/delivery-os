"use client";

import * as React from "react";
import {
  BarChart3,
  ChefHat,
  ExternalLink,
  LogOut,
  MapPin,
  Menu,
  Package,
  Palette,
  Smartphone,
  Tag,
  Users,
  UtensilsCrossed,
  Wallet,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { hasPublicSupabaseEnv } from "@/lib/supabase/config";
import { cn } from "@/lib/utils/cn";
import type { UserRole } from "@/types/database";

interface AdminSidebarProps {
  storeName: string;
  storeLogoUrl?: string;
  adminName: string;
  userRole: UserRole;
}

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  exact?: boolean;
  staffAllowed?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  {
    href: "/admin",
    label: "Pedidos (KDS)",
    icon: ChefHat,
    exact: true,
    staffAllowed: true,
  },
  {
    href: "/admin/caixa",
    label: "Caixa",
    icon: Wallet,
    staffAllowed: true,
  },
  { href: "/admin/vendas", label: "Vendas", icon: BarChart3 },
  {
    href: "/admin/cardapio",
    label: "Cardápio",
    icon: UtensilsCrossed,
    staffAllowed: true,
  },
  { href: "/admin/estoque", label: "Estoque", icon: Package },
  { href: "/admin/bairros", label: "Bairros & Taxas", icon: MapPin },
  {
    href: "/admin/cupons",
    label: "Cupons",
    icon: Tag,
    staffAllowed: true,
  },
  { href: "/admin/equipe", label: "Equipe", icon: Users },
];

export function AdminSidebar({
  storeName,
  storeLogoUrl,
  adminName,
  userRole,
}: AdminSidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  const isAttendant = userRole === "ATTENDANT";
  const visibleItems =
    userRole === "ADMIN"
      ? NAV_ITEMS
      : NAV_ITEMS.filter((item) => item.staffAllowed);
  const roleLabel = isAttendant ? "Atendente" : "Admin";

  const handleLogout = async () => {
    if (hasPublicSupabaseEnv()) {
      const supabase = createClient();
      await supabase.auth.signOut();
    }
    router.replace("/admin/login");
    router.refresh();
  };

  const isCustomizationActive =
    pathname.startsWith("/admin/configuracoes") ||
    pathname.startsWith("/admin/personalizacao");

  const navContent = (
    <div className="flex h-full flex-col bg-zinc-950 text-zinc-100">
      <div className="shrink-0 border-b border-white/10 px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-medium uppercase tracking-wider text-amber-400">
            {isAttendant ? "Operação Loja" : "Gestor Admin"}
          </p>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
              isAttendant
                ? "bg-sky-500/20 text-sky-300"
                : "bg-amber-500/20 text-amber-300"
            )}
          >
            {roleLabel}
          </span>
        </div>
        <div className="mt-1 flex items-center gap-2">
          {storeLogoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={storeLogoUrl}
              alt={storeName}
              className="h-7 w-7 shrink-0 rounded-full border border-white/15 bg-white object-cover"
            />
          ) : null}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-white">
              {storeName}
            </p>
            <p className="truncate text-[11px] text-zinc-400">{adminName}</p>
          </div>
        </div>
      </div>

      <nav
        className="flex-1 space-y-0.5 overflow-y-auto px-2.5 py-2"
        aria-label="Menu administrativo"
      >
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const isActive = item.exact
            ? pathname === item.href || pathname === "/admin/pedidos"
            : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={cn(
                "flex min-h-[38px] items-center gap-2.5 rounded-lg px-3 py-1.5 text-sm font-medium transition",
                isActive
                  ? "bg-amber-500 font-semibold text-zinc-950"
                  : "text-zinc-300 hover:bg-white/10 hover:text-white"
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div
        className={cn(
          "grid shrink-0 gap-1.5 border-t border-white/10 p-2.5",
          !isAttendant ? "grid-cols-4" : "grid-cols-3"
        )}
      >
        <Link
          href="/garcom"
          onClick={() => setMobileOpen(false)}
          title="Modo Garçom"
          aria-label="Modo Garçom"
          className="flex h-10 items-center justify-center rounded-lg border border-amber-400/35 bg-amber-500/10 text-amber-300 transition hover:bg-amber-500/20"
        >
          <Smartphone className="h-4 w-4" />
        </Link>

        {!isAttendant ? (
          <Link
            href="/admin/personalizacao"
            onClick={() => setMobileOpen(false)}
            title="Personalização"
            aria-label="Personalização"
            className={cn(
              "flex h-10 items-center justify-center rounded-lg transition",
              isCustomizationActive
                ? "bg-amber-500 text-zinc-950"
                : "border border-white/10 text-zinc-300 hover:bg-white/10 hover:text-white"
            )}
          >
            <Palette className="h-4 w-4" />
          </Link>
        ) : null}

        <a
          href="/"
          target="_blank"
          rel="noopener noreferrer"
          title="Abrir Vitrine"
          aria-label="Abrir Vitrine"
          className="flex h-10 items-center justify-center rounded-lg border border-white/10 text-zinc-300 transition hover:bg-white/10 hover:text-white"
        >
          <ExternalLink className="h-4 w-4" />
        </a>

        <button
          type="button"
          onClick={handleLogout}
          title="Sair"
          aria-label="Sair"
          className="flex h-10 items-center justify-center rounded-lg border border-white/10 text-zinc-300 transition hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-300 cursor-pointer"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile Top Bar */}
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-black/10 bg-zinc-950 px-4 py-3 text-white lg:hidden">
        <div className="flex min-w-0 items-center gap-2.5">
          {storeLogoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={storeLogoUrl}
              alt={storeName}
              className="h-8 w-8 shrink-0 rounded-full border border-white/15 bg-white object-cover"
            />
          ) : null}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="truncate text-sm font-semibold">{storeName}</p>
              <span
                className={cn(
                  "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase",
                  isAttendant
                    ? "bg-sky-500/20 text-sky-300"
                    : "bg-amber-500/20 text-amber-300"
                )}
              >
                {roleLabel}
              </span>
            </div>
            <p className="truncate text-[11px] text-zinc-400">{adminName}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-label="Abrir menu"
          className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/10"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="h-full w-64 shadow-2xl">{navContent}</div>
          <div
            className="flex-1 bg-black/50"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      ) : null}

      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 lg:sticky lg:top-0 lg:block lg:h-dvh">
        {navContent}
      </aside>
    </>
  );
}
