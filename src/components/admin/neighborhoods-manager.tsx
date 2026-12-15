"use client";

import * as React from "react";
import { Edit2, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BottomSheetModal } from "@/components/ui/modal-sheet";
import { formatBRL } from "@/lib/utils/currency";
import type { Neighborhood } from "@/types/database";

export function NeighborhoodsManager() {
  const [neighborhoods, setNeighborhoods] = React.useState<Neighborhood[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Neighborhood | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);

  const [name, setName] = React.useState("");
  const [deliveryFee, setDeliveryFee] = React.useState("5");
  const [courierFee, setCourierFee] = React.useState("4");
  const [estimatedMinutes, setEstimatedMinutes] = React.useState("35");
  const [active, setActive] = React.useState(true);

  const loadData = React.useCallback(async () => {
    try {
      setError(null);
      const res = await fetch("/api/admin/neighborhoods", { cache: "no-store" });
      const data = (await res.json()) as {
        neighborhoods?: Neighborhood[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Erro ao carregar bairros.");
        return;
      }
      setNeighborhoods(data.neighborhoods ?? []);
    } catch {
      setError("Erro de conexão ao carregar bairros.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    loadData();
  }, [loadData]);

  const openCreate = () => {
    setEditing(null);
    setName("");
    setDeliveryFee("5");
    setCourierFee("4");
    setEstimatedMinutes("35");
    setActive(true);
    setModalOpen(true);
  };

  const openEdit = (nb: Neighborhood) => {
    setEditing(nb);
    setName(nb.name);
    setDeliveryFee(String(nb.delivery_fee));
    setCourierFee(String(nb.courier_fee));
    setEstimatedMinutes(String(nb.estimated_minutes));
    setActive(nb.active);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: name.trim(),
        delivery_fee: Number(deliveryFee.replace(",", ".")),
        courier_fee: Number(courierFee.replace(",", ".")),
        estimated_minutes: Number(estimatedMinutes),
        active,
      };
      const url = editing
        ? `/api/admin/neighborhoods/${editing.id}`
        : "/api/admin/neighborhoods";
      const res = await fetch(url, {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(body.error ?? "Erro ao salvar bairro.");
        return;
      }
      setModalOpen(false);
      await loadData();
    } catch {
      setError("Erro de conexão ao salvar bairro.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (deletingId) return;
    setDeletingId(id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/neighborhoods/${id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "Erro ao excluir bairro.");
        return;
      }
      await loadData();
    } catch {
      setError("Erro de conexão ao excluir bairro.");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between rounded-xl border border-black/10 bg-white p-4 shadow-xs">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">
            Bairros & Taxas de Entrega
          </h1>
          <p className="text-xs text-gray-500">
            Configure taxa cobrada do cliente, repasse do motoboy e tempo
            estimado.
          </p>
        </div>
        <Button type="button" size="sm" onClick={openCreate}>
          <Plus className="h-4 w-4" />
          Novo Bairro
        </Button>
      </div>

      {error ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
          {error}
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-black/10 bg-white shadow-xs">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-gray-200 bg-gray-50 text-gray-600 uppercase">
            <tr>
              <th className="px-4 py-3">Bairro</th>
              <th className="px-4 py-3">Taxa Cliente</th>
              <th className="px-4 py-3">Repasse Motoboy</th>
              <th className="px-4 py-3">Tempo Est.</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-gray-500">
                  Carregando...
                </td>
              </tr>
            ) : (
              neighborhoods.map((nb) => (
                <tr key={nb.id} className="hover:bg-gray-50/60">
                  <td className="px-4 py-3 font-semibold text-gray-900">
                    {nb.name}
                  </td>
                  <td className="px-4 py-3">{formatBRL(nb.delivery_fee)}</td>
                  <td className="px-4 py-3">{formatBRL(nb.courier_fee)}</td>
                  <td className="px-4 py-3">{nb.estimated_minutes} min</td>
                  <td className="px-4 py-3">
                    <Badge variant={nb.active ? "success" : "neutral"}>
                      {nb.active ? "Ativo" : "Inativo"}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => openEdit(nb)}
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={deletingId === nb.id}
                        onClick={() => handleDelete(nb.id)}
                        className="text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <BottomSheetModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={editing ? "Editar Bairro" : "Novo Bairro"}
      >
        <form
          onSubmit={handleSave}
          className="max-h-[85dvh] space-y-3.5 overflow-y-auto p-5"
        >
          <h3 className="text-base font-semibold text-gray-900">
            {editing ? "Editar Bairro" : "Novo Bairro"}
          </h3>

          <div>
            <Label htmlFor="nb-name" className="mb-1">
              Nome do Bairro *
            </Label>
            <Input
              id="nb-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label htmlFor="nb-fee" className="mb-1">
                Taxa (R$)
              </Label>
              <Input
                id="nb-fee"
                type="number"
                step="0.01"
                value={deliveryFee}
                onChange={(e) => setDeliveryFee(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="nb-courier" className="mb-1">
                Motoboy (R$)
              </Label>
              <Input
                id="nb-courier"
                type="number"
                step="0.01"
                value={courierFee}
                onChange={(e) => setCourierFee(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="nb-min" className="mb-1">
                Minutos
              </Label>
              <Input
                id="nb-min"
                type="number"
                value={estimatedMinutes}
                onChange={(e) => setEstimatedMinutes(e.target.value)}
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
            />
            Bairro ativo para delivery
          </label>

          <Button type="submit" disabled={saving} className="w-full">
            {saving ? "Salvando..." : "Salvar Bairro"}
          </Button>
        </form>
      </BottomSheetModal>
    </div>
  );
}
