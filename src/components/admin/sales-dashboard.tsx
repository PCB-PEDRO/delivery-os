"use client";

import * as React from "react";
import {
  BarChart3,
  Bike,
  Calendar,
  CreditCard,
  RefreshCw,
  ShoppingBag,
  TrendingUp,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type {
  DashboardPeriod,
  SalesDashboardData,
} from "@/lib/domain/sales-dashboard";
import { formatBRL } from "@/lib/utils/currency";

export function SalesDashboard() {
  const [period, setPeriod] = React.useState<DashboardPeriod>("today");
  const [customStart, setCustomStart] = React.useState("");
  const [customEnd, setCustomEnd] = React.useState("");
  const [data, setData] = React.useState<SalesDashboardData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const fetchDashboard = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ period });
      if (period === "custom" && customStart) {
        params.set("start", customStart);
        if (customEnd) params.set("end", customEnd);
      }

      const res = await fetch(
        `/api/admin/dashboard?${params.toString()}&_t=${Date.now()}`,
        { cache: "no-store" }
      );
      const body = (await res.json()) as SalesDashboardData & { error?: string };
      if (!res.ok) {
        setError(body.error ?? "Erro ao carregar dashboard de vendas.");
        return;
      }
      setData(body);
      if (!customStart) setCustomStart(body.range.startDate);
      if (!customEnd) setCustomEnd(body.range.endDate);
    } catch {
      setError("Erro de conexão ao consultar vendas.");
    } finally {
      setLoading(false);
    }
  }, [period, customStart, customEnd]);

  React.useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const maxDailyRevenue = React.useMemo(() => {
    if (!data) return 0;
    return Math.max(0, ...data.dailySeries.map((d) => d.revenue));
  }, [data]);

  const totalRevenue = data?.kpis.totalRevenue ?? 0;
  const pct = (value: number) =>
    totalRevenue > 0 ? Math.round((value / totalRevenue) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Header & Period Filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-black/10 bg-white p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold text-gray-900">
            <BarChart3 className="h-5 w-5 text-amber-600" />
            Dashboard de Vendas
          </h1>
          <p className="mt-0.5 text-xs text-gray-500">
            Consolidado financeiro por período, canal, pagamento e produtos (fuso America/Maceio).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-md border border-black/12 bg-gray-50 p-0.5 text-xs font-medium">
            {(
              [
                { id: "today", label: "Hoje" },
                { id: "7d", label: "Últimos 7 dias" },
                { id: "30d", label: "Últimos 30 dias" },
                { id: "custom", label: "Personalizado" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPeriod(tab.id)}
                className={`rounded px-2.5 py-1.5 cursor-pointer ${
                  period === tab.id
                    ? "bg-white text-gray-900 shadow-xs"
                    : "text-gray-500"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {period === "custom" ? (
            <div className="flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-gray-400" />
              <Input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="h-9 w-36 text-xs"
              />
              <span className="text-xs text-gray-400">até</span>
              <Input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="h-9 w-36 text-xs"
              />
            </div>
          ) : null}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fetchDashboard()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Atualizar
          </Button>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700"
        >
          {error}
        </div>
      ) : null}

      {loading || !data ? (
        <div className="rounded-xl border border-black/10 bg-white p-10 text-center text-sm text-gray-500">
          Calculando indicadores de vendas...
        </div>
      ) : (
        <>
          {/* 5 KPI Cards */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <div className="rounded-xl border border-black/10 bg-white p-4 shadow-xs">
              <p className="flex items-center gap-1.5 text-xs font-medium text-gray-500">
                <TrendingUp className="h-3.5 w-3.5 text-emerald-600" />
                Faturamento Total
              </p>
              <p className="mt-1.5 text-xl font-bold text-gray-900">
                {formatBRL(data.kpis.totalRevenue)}
              </p>
              <p className="mt-0.5 text-[11px] text-gray-400">
                Descontos: -{formatBRL(data.kpis.totalDiscounts)}
              </p>
            </div>

            <div className="rounded-xl border border-black/10 bg-white p-4 shadow-xs">
              <p className="flex items-center gap-1.5 text-xs font-medium text-gray-500">
                <ShoppingBag className="h-3.5 w-3.5 text-blue-600" />
                Pedidos Válidos
              </p>
              <p className="mt-1.5 text-xl font-bold text-gray-900">
                {data.kpis.completedOrdersCount}
              </p>
              <p className="mt-0.5 text-[11px] text-gray-400">
                Exclui cancelados
              </p>
            </div>

            <div className="rounded-xl border border-black/10 bg-white p-4 shadow-xs">
              <p className="text-xs font-medium text-gray-500">Ticket Médio</p>
              <p className="mt-1.5 text-xl font-bold text-gray-900">
                {formatBRL(data.kpis.averageTicket)}
              </p>
              <p className="mt-0.5 text-[11px] text-gray-400">Por pedido</p>
            </div>

            <div className="rounded-xl border border-black/10 bg-white p-4 shadow-xs">
              <p className="flex items-center gap-1.5 text-xs font-medium text-gray-500">
                <Bike className="h-3.5 w-3.5 text-amber-600" />
                Taxas de Entrega
              </p>
              <p className="mt-1.5 text-xl font-bold text-gray-900">
                {formatBRL(data.kpis.totalDeliveryFees)}
              </p>
              <p className="mt-0.5 text-[11px] text-gray-400">
                Frete arrecadado
              </p>
            </div>

            <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-4 shadow-xs">
              <p className="flex items-center gap-1.5 text-xs font-medium text-rose-700">
                <XCircle className="h-3.5 w-3.5" />
                Cancelamentos
              </p>
              <p className="mt-1.5 text-xl font-bold text-rose-900">
                {data.kpis.cancelledCount}
              </p>
              <p className="mt-0.5 text-[11px] text-rose-700">
                {formatBRL(data.kpis.cancelledTotal)} não faturado
              </p>
            </div>
          </div>

          {/* Channels + Payments */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="rounded-xl border border-black/10 bg-white p-5 shadow-xs space-y-3">
              <h2 className="text-sm font-bold text-gray-900">
                Faturamento por Canal
              </h2>
              {[
                {
                  label: "Delivery Próprio (Site + WhatsApp/PDV)",
                  entry: data.channels.own_delivery,
                  barColor: "bg-zinc-900",
                },
                {
                  label: "iFood",
                  entry: data.channels.ifood,
                  barColor: "bg-red-600",
                },
                {
                  label: "99Food",
                  entry: data.channels.ninety_nine_food ?? { count: 0, total: 0 },
                  barColor: "bg-amber-500",
                },
                {
                  label: "Local (Balcão / Mesa / Retirada)",
                  entry: data.channels.local,
                  barColor: "bg-indigo-600",
                },
              ].map((row) => {
                const share = pct(row.entry.total);
                return (
                  <div key={row.label} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-gray-800">
                        {row.label} ({row.entry.count} ped.)
                      </span>
                      <span className="font-bold text-gray-900">
                        {formatBRL(row.entry.total)} ({share}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100">
                      <div
                        className={`h-full ${row.barColor}`}
                        style={{ width: `${share}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </section>

            <section className="rounded-xl border border-black/10 bg-white p-5 shadow-xs space-y-3">
              <h2 className="flex items-center gap-1.5 text-sm font-bold text-gray-900">
                <CreditCard className="h-4 w-4 text-gray-600" />
                Por Forma de Pagamento
              </h2>
              {[
                {
                  label: "PIX",
                  entry: data.payments.PIX,
                  barColor: "bg-emerald-600",
                },
                {
                  label: "Cartão",
                  entry: data.payments.CARD_ON_DELIVERY,
                  barColor: "bg-blue-600",
                },
                {
                  label: "Dinheiro",
                  entry: data.payments.CASH,
                  barColor: "bg-amber-500",
                },
                {
                  label: "Comanda Aberta",
                  entry: data.payments.PAY_LATER,
                  barColor: "bg-orange-600",
                },
              ].map((row) => {
                const share = pct(row.entry.total);
                return (
                  <div key={row.label} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-gray-800">
                        {row.label} ({row.entry.count} ped.)
                      </span>
                      <span className="font-bold text-gray-900">
                        {formatBRL(row.entry.total)} ({share}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100">
                      <div
                        className={`h-full ${row.barColor}`}
                        style={{ width: `${share}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </section>
          </div>

          {/* Daily Evolution + Top 10 Products */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <section className="rounded-xl border border-black/10 bg-white p-5 shadow-xs lg:col-span-6">
              <h2 className="mb-3 text-sm font-bold text-gray-900">
                Evolução Diária ({data.range.startDate} até{" "}
                {data.range.endDate})
              </h2>
              {data.dailySeries.length === 0 ? (
                <p className="py-8 text-center text-xs text-gray-400">
                  Sem dados no período.
                </p>
              ) : (
                <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                  {data.dailySeries.map((day) => {
                    const widthPct =
                      maxDailyRevenue > 0
                        ? Math.round((day.revenue / maxDailyRevenue) * 100)
                        : 0;
                    return (
                      <div key={day.dateKey} className="space-y-1 text-xs">
                        <div className="flex justify-between">
                          <span className="font-medium text-gray-700">
                            {day.label} • {day.ordersCount} ped.
                          </span>
                          <span className="font-semibold text-gray-900">
                            {formatBRL(day.revenue)}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100">
                          <div
                            className="h-full bg-amber-500"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-black/10 bg-white p-5 shadow-xs lg:col-span-6">
              <h2 className="mb-3 text-sm font-bold text-gray-900">
                Top 10 Produtos Mais Vendidos
              </h2>
              {data.topProducts.length === 0 ? (
                <p className="py-8 text-center text-xs text-gray-400">
                  Nenhum item vendido no período selecionado.
                </p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-gray-200 text-gray-500">
                      <th className="py-2 pr-2 font-medium">#</th>
                      <th className="py-2 pr-2 font-medium">Produto</th>
                      <th className="py-2 pr-2 text-right font-medium">Qtd</th>
                      <th className="py-2 text-right font-medium">Receita</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {data.topProducts.map((prod, idx) => (
                      <tr key={prod.productName}>
                        <td className="py-2 pr-2 font-semibold text-gray-400">
                          {idx + 1}
                        </td>
                        <td className="py-2 pr-2 font-medium text-gray-900">
                          {prod.productName}
                        </td>
                        <td className="py-2 pr-2 text-right font-semibold">
                          {prod.quantity}
                        </td>
                        <td className="py-2 text-right font-bold text-gray-900">
                          {formatBRL(prod.revenue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
