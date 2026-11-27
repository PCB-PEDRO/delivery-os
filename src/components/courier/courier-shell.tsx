"use client";

import { Bike, LogOut, Wallet } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { hasPublicSupabaseEnv } from "@/lib/supabase/config";
import { cn } from "@/lib/utils/cn";

interface CourierShellProps {
  storeName: string;
  courierName: string;
  children: React.ReactNode;
}

export function CourierShell({
  storeName,
  courierName,
  children,
}: CourierShellProps) {
  const pathname = usePathname();
  const router = useRouter();

  const handleLogout = async () => {
    if (hasPublicSupabaseEnv()) {
      const supabase = createClient();
      await supabase.auth.signOut();
    }
    router.replace("/entregador/login");
    router.refresh();
  };

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[430px] flex-col bg-zinc-950 text-white">
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-white/10 bg-zinc-900 px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-xs font-bold uppercase tracking-wider text-amber-400">
            {storeName}
          </p>
          <p className="truncate text-sm font-semibold text-white">
            Olá, {courierName}
          </p>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          aria-label="Sair do aplicativo"
          className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/15 bg-zinc-800 px-3 text-xs font-semibold text-zinc-200 hover:bg-zinc-700 cursor-pointer"
        >
          <LogOut className="h-4 w-4 text-rose-400" />
          Sair
        </button>
      </header>

      <main className="flex-1 px-3.5 pb-24 pt-4">{children}</main>

      {/* High-contrast bottom mobile navigation */}
      <nav
        aria-label="Navegação do entregador"
        className="fixed inset-x-0 bottom-0 z-40 mx-auto grid h-16 w-full max-w-[430px] grid-cols-2 border-t border-white/15 bg-zinc-900"
      >
        <Link
          href="/entregador"
          className={cn(
            "flex flex-col items-center justify-center gap-1 text-xs font-bold transition",
            pathname === "/entregador"
              ? "text-amber-400"
              : "text-zinc-400 hover:text-zinc-200"
          )}
        >
          <Bike className="h-5 w-5" />
          Entregas
        </Link>

        <Link
          href="/entregador/ganhos"
          className={cn(
            "flex flex-col items-center justify-center gap-1 text-xs font-bold transition",
            pathname.startsWith("/entregador/ganhos")
              ? "text-amber-400"
              : "text-zinc-400 hover:text-zinc-200"
          )}
        >
          <Wallet className="h-5 w-5" />
          Ganhos
        </Link>
      </nav>
    </div>
  );
}
