"use client";

import * as React from "react";
import {
  AlertTriangle,
  Archive,
  Calendar,
  CheckCircle2,
  Database,
  Download,
  Loader2,
  MapPinOff,
  RefreshCw,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BottomSheetModal } from "@/components/ui/modal-sheet";
import { formatBRL } from "@/lib/utils/currency";
import type { MonthlySalesSummary } from "@/types/database";

interface StorageOverviewResponse {
  totalOrdersCount: number;
  oldestOrderDate: string | null;
  staleGpsLogsCount: number;
  summariesTableReady: boolean;
  summaries: MonthlySalesSummary[];
}

const PAYMENT_LABELS: Record<string, string> = {
  PIX: "PIX",
  CARD_ON_DELIVERY: "Cartão",
  CASH: "Dinheiro",
  PAY_LATER: "Comanda",
};

function formatYearMonth(ym: string): string {
  const [year, month] = ym.split("-");
  if (!year || !month) return ym;
  const monthNames = [
    "Jan",
    "Fev",
    "Mar",
    "Abr",
    "Mai",
    "Jun",
    "Jul",
    "Ago",
    "Set",
    "Out",
    "Nov",
    "Dez",
  ];
  const idx = Number(month) - 1;
  return `${monthNames[idx] ?? month}/${year}`;
}

function formatDatePtBr(iso: string | null): string {
  if (!iso) return "Nenhum pedido";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Maceio",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);
}

function formatPaymentSummary(
  breakdown: MonthlySalesSummary["payment_breakdown_json"]
): string {
  const entries = Object.entries(breakdown ?? {})
    .filter(([, stats]) => (stats?.count ?? 0) > 0)
    .sort((a, b) => (b[1]?.total ?? 0) - (a[1]?.total ?? 0));
  if (entries.length === 0) return "—";
  return entries
    .slice(0, 3)
    .map(
      ([method, stats]) =>
        `${PAYMENT_LABELS[method] ?? method}: ${formatBRL(stats.total)}`
    )
    .join(" • ");
}

export function StorageMaintenanceSection() {
  const [overview, setOverview] = React.useState<StorageOverviewResponse | null>(
    null
  );
  const [loading, setLoading] = React.useState(true);
  const [busyAction, setBusyAction] = React.useState<
    null | "consolidate" | "gps" | "export" | "purge"
  >(null);
  const [error, setError] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<string | null>(null);

  const [exportFrom, setExportFrom] = React.useState("");
  const [exportTo, setExportTo] = React.useState("");

  const [purgeModalOpen, setPurgeModalOpen] = React.useState(false);
  const [olderThanDays, setOlderThanDays] = React.useState<90 | 180 | 365>(365);
  const [confirmText, setConfirmText] = React.useState("");
  const [purgeError, setPurgeError] = React.useState<string | null>(null);

  const loadOverview = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/maintenance/storage", {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => ({}))) as StorageOverviewResponse & {
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Erro ao carregar dados de armazenamento.");
        return;
      }
      setOverview(data);
    } catch {
      setError("Erro de conexão ao consultar armazenamento.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleConsolidate = async () => {
    if (busyAction) return;
    setBusyAction("consolidate");
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/maintenance/consolidate", {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        updatedMonths?: string[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Erro ao consolidar resumos mensais.");
        return;
      }
      setFeedback(
        `Resumos mensais atualizados (${data.updatedMonths?.length ?? 0} mês(es) consolidado(s)).`
      );
      await loadOverview();
    } catch {
      setError("Erro de conexão ao consolidar resumos.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleCleanupGps = async () => {
    if (busyAction) return;
    setBusyAction("gps");
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/maintenance/cleanup-gps", {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        totalDeleted?: number;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Erro ao limpar logs antigos de GPS.");
        return;
      }
      setFeedback(
        `Limpeza de GPS concluída: ${data.totalDeleted ?? 0} registro(s) antigo(s) removido(s).`
      );
      await loadOverview();
    } catch {
      setError("Erro de conexão ao limpar logs de GPS.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportCsv = async () => {
    if (busyAction) return;
    setBusyAction("export");
    setError(null);
    setFeedback(null);
    try {
      const params = new URLSearchParams();
      if (exportFrom) params.set("from", exportFrom);
      if (exportTo) params.set("to", exportTo);
      const url = `/api/admin/maintenance/export-csv${
        params.toString() ? `?${params.toString()}` : ""
      }`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "Erro ao exportar CSV.");
        return;
      }
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") ?? "";
      const match = disposition.match(/filename="([^"]+)"/);
      const filename = match?.[1] ?? "historico-pedidos.csv";

      const dlUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = dlUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(dlUrl);
      setFeedback(`Exportação concluída: ${filename}`);
    } catch {
      setError("Erro de conexão ao exportar CSV.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmPurge = async () => {
    if (busyAction || confirmText !== "ARQUIVAR") return;
    setBusyAction("purge");
    setPurgeError(null);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/maintenance/purge-orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          olderThanDays,
          confirmText,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        archivedMonths?: string[];
        deletedOrdersCount?: number;
        error?: string;
      };
      if (!res.ok) {
        setPurgeError(data.error ?? "Não foi possível arquivar os pedidos.");
        return;
      }
      setPurgeModalOpen(false);
      setConfirmText("");
      setFeedback(
        data.deletedOrdersCount && data.deletedOrdersCount > 0
          ? `Arquivamento concluído: ${data.deletedOrdersCount} pedido(s) antigo(s) removido(s) com resumos salvos em ${data.archivedMonths?.length ?? 0} mês(es).`
          : "Nenhum pedido elegível encontrado para o período selecionado."
      );
      await loadOverview();
    } catch {
      setPurgeError("Erro de conexão ao arquivar pedidos.");
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <section className="mt-8 rounded-2xl border border-black/10 bg-white p-5 shadow-xs space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-gray-900">
            <Database className="h-5 w-5 text-zinc-700" />
            Armazenamento & Histórico Mensal
          </h2>
          <p className="mt-0.5 text-xs text-gray-500">
            Consolide o faturamento mensal, limpe logs antigos de GPS, exporte
            histórico em CSV e arquive pedidos antigos com segurança.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loading || Boolean(busyAction)}
          onClick={loadOverview}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Atualizar dados
        </Button>
      </div>

      {error ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
          {error}
        </div>
      ) : null}

      {feedback ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {feedback}
          </span>
          <button
            type="button"
            aria-label="Fechar aviso"
            onClick={() => setFeedback(null)}
            className="rounded p-0.5 hover:bg-emerald-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {overview && !overview.summariesTableReady ? (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            A tabela <code>monthly_sales_summaries</code> ainda não foi criada no
            Supabase. Execute a migração{" "}
            <code>0015_monthly_summaries_and_retention.sql</code> para habilitar
            os resumos mensais e o arquivamento seguro.
          </span>
        </div>
      ) : null}

      {/* Overview Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-black/10 bg-gray-50/70 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
            Total de Pedidos no Banco
          </p>
          <p className="mt-1 text-2xl font-bold text-gray-900">
            {loading ? "—" : overview?.totalOrdersCount ?? 0}
          </p>
        </div>

        <div className="rounded-xl border border-black/10 bg-gray-50/70 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
            Pedido Mais Antigo
          </p>
          <p className="mt-1 text-2xl font-bold text-gray-900">
            {loading ? "—" : formatDatePtBr(overview?.oldestOrderDate ?? null)}
          </p>
        </div>

        <div className="rounded-xl border border-black/10 bg-gray-50/70 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
            Logs de GPS Pendentes (&gt;48h)
          </p>
          <p className="mt-1 text-2xl font-bold text-gray-900">
            {loading ? "—" : overview?.staleGpsLogsCount ?? 0}
          </p>
        </div>
      </div>

      {/* Actions Bar */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-black/10 bg-gray-50/50 p-4 lg:grid-cols-[1fr_auto] lg:items-end">
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <Label htmlFor="csv-from" className="mb-1 text-[11px]">
              <Calendar className="mr-1 inline h-3 w-3" />
              Exportar de
            </Label>
            <Input
              id="csv-from"
              type="date"
              value={exportFrom}
              onChange={(e) => setExportFrom(e.target.value)}
              className="h-9 w-36 bg-white text-xs"
            />
          </div>
          <div>
            <Label htmlFor="csv-to" className="mb-1 text-[11px]">
              Até
            </Label>
            <Input
              id="csv-to"
              type="date"
              value={exportTo}
              onChange={(e) => setExportTo(e.target.value)}
              className="h-9 w-36 bg-white text-xs"
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={Boolean(busyAction)}
            onClick={handleExportCsv}
          >
            {busyAction === "export" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            Exportar histórico (CSV)
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={Boolean(busyAction) || !overview?.summariesTableReady}
            onClick={handleConsolidate}
          >
            {busyAction === "consolidate" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            Atualizar resumos mensais
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={Boolean(busyAction)}
            onClick={handleCleanupGps}
          >
            {busyAction === "gps" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <MapPinOff className="h-4 w-4" />
            )}
            Limpar logs de GPS antigos
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={Boolean(busyAction) || !overview?.summariesTableReady}
            onClick={() => {
              setPurgeError(null);
              setConfirmText("");
              setPurgeModalOpen(true);
            }}
            className="border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
          >
            <Archive className="h-4 w-4" />
            Arquivar pedidos antigos
          </Button>
        </div>
      </div>

      {/* Monthly Summaries Table */}
      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-gray-800">
          Histórico Mensal Consolidado
        </h3>
        <div className="overflow-x-auto rounded-xl border border-black/10">
          <table className="w-full min-w-[640px] border-collapse text-left text-xs">
            <thead className="bg-gray-50 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-4 py-2.5">Mês</th>
                <th className="px-4 py-2.5">Pedidos</th>
                <th className="px-4 py-2.5">Cancelados</th>
                <th className="px-4 py-2.5">Faturamento Líquido</th>
                <th className="px-4 py-2.5">Ticket Médio</th>
                <th className="px-4 py-2.5">Principais Formas de Pagamento</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/5 bg-white">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-gray-500">
                    Carregando histórico mensal...
                  </td>
                </tr>
              ) : (overview?.summaries.length ?? 0) === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-gray-500">
                    Nenhum resumo mensal consolidado ainda. Clique em
                    &ldquo;Atualizar resumos mensais&rdquo;.
                  </td>
                </tr>
              ) : (
                overview!.summaries.map((summary) => (
                  <tr key={summary.year_month} className="hover:bg-gray-50/70">
                    <td className="px-4 py-3 font-semibold text-gray-900">
                      {formatYearMonth(summary.year_month)}
                    </td>
                    <td className="px-4 py-3 text-gray-700">
                      {summary.orders_count}
                    </td>
                    <td className="px-4 py-3">
                      {summary.canceled_count > 0 ? (
                        <Badge variant="danger" className="text-[10px]">
                          {summary.canceled_count}
                        </Badge>
                      ) : (
                        <span className="text-gray-400">0</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-semibold text-emerald-700">
                      {formatBRL(summary.net_revenue)}
                    </td>
                    <td className="px-4 py-3 text-gray-700">
                      {formatBRL(summary.average_ticket)}
                    </td>
                    <td className="px-4 py-3 text-gray-600">
                      {formatPaymentSummary(summary.payment_breakdown_json)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Double Confirmation Archive Modal */}
      <BottomSheetModal
        open={purgeModalOpen}
        onOpenChange={setPurgeModalOpen}
        title="Arquivar pedidos antigos"
        hideDefaultClose={true}
        className="sm:max-w-lg"
      >
        <div className="flex items-start justify-between gap-3 border-b border-black/10 px-6 py-4">
          <div className="flex items-center gap-2">
            <Archive className="h-4 w-4 text-amber-700" />
            <h3 className="text-base font-semibold text-gray-900">
              Arquivar pedidos antigos
            </h3>
          </div>
          <button
            type="button"
            aria-label="Fechar modal"
            onClick={() => setPurgeModalOpen(false)}
            className="flex h-8 w-8 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-6 text-xs text-gray-700">
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900 space-y-1">
            <p className="font-semibold">
              Os totais financeiros mensais ficam salvos permanentemente.
            </p>
            <p>
              Antes de remover qualquer pedido antigo, o sistema consolida os
              números em <code>monthly_sales_summaries</code>. Apenas pedidos{" "}
              <strong>CONCLUDED</strong> ou <strong>CANCELLED</strong> fora de
              caixas abertos serão removidos.
            </p>
            <p className="font-medium">
              Recomendação: exporte o histórico em CSV antes de arquivar.
            </p>
          </div>

          {purgeError ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 font-medium text-rose-700">
              {purgeError}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="purge-window">Período de corte</Label>
            <select
              id="purge-window"
              value={olderThanDays}
              onChange={(e) =>
                setOlderThanDays(Number(e.target.value) as 90 | 180 | 365)
              }
              className="h-10 w-full rounded-lg border border-black/15 bg-white px-3 text-xs text-gray-800"
            >
              <option value={365}>Mais de 12 meses (recomendado)</option>
              <option value={180}>Mais de 6 meses</option>
              <option value={90}>Mais de 3 meses</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="purge-confirm-input">
              Digite <strong>ARQUIVAR</strong> para confirmar
            </Label>
            <Input
              id="purge-confirm-input"
              placeholder="ARQUIVAR"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value.toUpperCase())}
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-black/10 bg-gray-50/70 px-6 py-4">
          <Button
            type="button"
            variant="outline"
            onClick={() => setPurgeModalOpen(false)}
            disabled={busyAction === "purge"}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={confirmText !== "ARQUIVAR" || busyAction === "purge"}
            onClick={handleConfirmPurge}
            className="bg-amber-600 text-white hover:bg-amber-700"
          >
            {busyAction === "purge" ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Arquivando...
              </>
            ) : (
              "Confirmar arquivamento"
            )}
          </Button>
        </div>
      </BottomSheetModal>
    </section>
  );
}
