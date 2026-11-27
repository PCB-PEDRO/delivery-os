"use client";

import * as React from "react";
import {
  BarChart3,
  ChefHat,
  ExternalLink,
  LogOut,
  MapPin,
  Menu,
  Palette,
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

interface AdminSidebarProps {
  storeName: string;
  adminName: string;
}

const NAV_ITEMS = [
  { href: "/admin", label: "Pedidos (KDS)", icon: ChefHat, exact: true },
  { href: "/admin/caixa", label: "Caixa", icon: Wallet },
  { href: "/admin/vendas", label: "Vendas", icon: BarChart3 },
  { href: "/admin/cardapio", label: "Cardápio", icon: UtensilsCrossed },
  { href: "/admin/bairros", label: "Bairros & Taxas", icon: MapPin },
  { href: "/admin/cupons", label: "Cupons", icon: Tag },
  { href: "/admin/equipe", label: "Equipe", icon: Users },
  { href: "/admin/configuracoes", label: "Personalização", icon: Palette },
];

export function AdminSidebar({ storeName, adminName }: AdminSidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  const handleLogout = async () => {
    if (hasPublicSupabaseEnv()) {
      const supabase = createClient();
      await supabase.auth.signOut();
    }
    router.replace("/admin/login");
    router.refresh();
  };

  const navContent = (
    <div className="flex h-full flex-col justify-between bg-zinc-950 text-zinc-100">
      <div>
        <div className="border-b border-white/10 px-4 py-4">
          <p className="text-xs font-medium uppercase tracking-wider text-amber-400">
            Gestor Admin
          </p>
          <p className="mt-0.5 truncate text-base font-semibold text-white">
            {storeName}
          </p>
          <p className="mt-0.5 truncate text-xs text-zinc-400">{adminName}</p>
        </div>

        <nav className="space-y-1 p-3" aria-label="Menu administrativo">
          {NAV_ITEMS.map((item) => {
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
                  "flex min-h-[42px] items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition",
                  isActive
                    ? "bg-amber-500 text-zinc-950 font-semibold"
                    : "text-zinc-300 hover:bg-white/10 hover:text-white"
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="space-y-2 border-t border-white/10 p-3">
        <a
          href="/"
          target="_blank"
          rel="noopener noreferrer"
          className="flex min-h-[40px] w-full items-center justify-between rounded-lg border border-white/15 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-white/10"
        >
          <span>Abrir Vitrine</span>
          <ExternalLink className="h-3.5 w-3.5" />
        </a>

        <button
          type="button"
          onClick={handleLogout}
          className="flex min-h-[40px] w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-rose-300 transition hover:bg-rose-500/15 cursor-pointer"
        >
          <LogOut className="h-4 w-4" />
          <span>Sair</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile Top Bar */}
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-black/10 bg-zinc-950 px-4 py-3 text-white lg:hidden">
        <div>
          <p className="text-sm font-semibold">{storeName}</p>
          <p className="text-[11px] text-zinc-400">Painel Administrativo</p>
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
          <div className="w-64 shadow-2xl">{navContent}</div>
          <div
            className="flex-1 bg-black/50"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      ) : null}

      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 lg:block">{navContent}</aside>
    </>
  );
}
