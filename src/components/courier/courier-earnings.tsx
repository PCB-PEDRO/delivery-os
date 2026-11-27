"use client";

import * as React from "react";
import { Calendar, CheckCircle2, Wallet } from "lucide-react";
import type {
  CourierDeliveryEarningItem,
  EarningsPeriod,
} from "@/lib/domain/courier";
import { formatMaceioDateTime } from "@/lib/domain/order-status";
import { formatBRL } from "@/lib/utils/currency";

interface EarningsPayload {
  period: EarningsPeriod;
  label: string;
  completedCount: number;
  totalEarnings: number;
  deliveries: CourierDeliveryEarningItem[];
  error?: string;
}

const PERIOD_TABS: { id: EarningsPeriod; label: string }[] = [
  { id: "today", label: "Hoje" },
  { id: "week", label: "Semana" },
  { id: "month", label: "Mês" },
];

export function CourierEarnings() {
  const [period, setPeriod] = React.useState<EarningsPeriod>("today");
  const [data, setData] = React.useState<EarningsPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const loadEarnings = React.useCallback(async (selected: EarningsPeriod) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/courier/earnings?period=${selected}`, {
        cache: "no-store",
      });
      const body = (await res.json()) as EarningsPayload;
      if (!res.ok) {
        setError(body.error ?? "Erro ao carregar ganhos.");
        return;
      }
      setData(body);
    } catch {
      setError("Erro de conexão ao consultar extrato.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    loadEarnings(period);
  }, [period, loadEarnings]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold text-white">Extrato de Ganhos</h1>
        <span className="inline-flex items-center gap-1 text-xs text-zinc-400">
          <Calendar className="h-3.5 w-3.5" />
          America/Maceio
        </span>
      </div>

      {/* Period Filter */}
      <div className="grid grid-cols-3 gap-2 rounded-2xl bg-zinc-900 p-1.5">
        {PERIOD_TABS.map((tab) => {
          const active = period === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setPeriod(tab.id)}
              className={`min-h-[44px] rounded-xl text-xs font-bold transition cursor-pointer ${
                active
                  ? "bg-amber-400 text-zinc-950"
                  : "text-zinc-300 hover:bg-zinc-800"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {error ? (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 p-3 text-xs text-rose-200">
          {error}
        </div>
      ) : null}

      {/* KPI Summary */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-emerald-500/30 bg-zinc-900 p-4">
          <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-emerald-400">
            <Wallet className="h-3.5 w-3.5" />
            Total Ganho
          </p>
          <p className="mt-1.5 text-2xl font-extrabold text-white">
            {formatBRL(data?.totalEarnings ?? 0)}
          </p>
          <p className="mt-0.5 text-[11px] text-zinc-400">
            {data?.label ?? "—"}
          </p>
        </div>

        <div className="rounded-2xl border border-white/10 bg-zinc-900 p-4">
          <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-amber-400">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Entregas
          </p>
          <p className="mt-1.5 text-2xl font-extrabold text-white">
            {data?.completedCount ?? 0}
          </p>
          <p className="mt-0.5 text-[11px] text-zinc-400">Concluídas</p>
        </div>
      </div>

      {/* Delivery History */}
      <section className="rounded-2xl border border-white/10 bg-zinc-900 p-4">
        <h2 className="mb-3 text-sm font-bold text-white">
          Histórico de Corridas
        </h2>

        {loading ? (
          <p className="py-6 text-center text-xs text-zinc-400">
            Carregando histórico...
          </p>
        ) : !data || data.deliveries.length === 0 ? (
          <p className="py-6 text-center text-xs text-zinc-400">
            Nenhuma entrega concluída neste período.
          </p>
        ) : (
          <div className="divide-y divide-white/10">
            {data.deliveries.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white">
                    #{item.display_number} • {item.neighborhood_name}
                  </p>
                  <p className="truncate text-xs text-zinc-400">
                    {item.customer_name} •{" "}
                    {formatMaceioDateTime(item.delivered_at)}
                  </p>
                </div>

                <span className="shrink-0 text-sm font-extrabold text-emerald-400">
                  + {formatBRL(item.courier_fee)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
