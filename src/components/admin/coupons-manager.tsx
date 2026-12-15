"use client";

import * as React from "react";
import { Check, Copy, Edit2, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BottomSheetModal } from "@/components/ui/modal-sheet";
import { formatMaceioDateTime } from "@/lib/domain/order-status";
import { formatBRL } from "@/lib/utils/currency";
import type { Coupon, CouponDiscountType, UserRole } from "@/types/database";

interface CouponsManagerProps {
  userRole?: UserRole;
}

export function CouponsManager({ userRole = "ADMIN" }: CouponsManagerProps) {
  const isReadOnly = userRole === "ATTENDANT";

  const [coupons, setCoupons] = React.useState<Coupon[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Coupon | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);

  const [code, setCode] = React.useState("");
  const [discountType, setDiscountType] =
    React.useState<CouponDiscountType>("PERCENTAGE");
  const [discountValue, setDiscountValue] = React.useState("10");
  const [minOrderValue, setMinOrderValue] = React.useState("30");
  const [maxUses, setMaxUses] = React.useState("");
  const [expiresAt, setExpiresAt] = React.useState("");
  const [active, setActive] = React.useState(true);

  const loadData = React.useCallback(async () => {
    try {
      setError(null);
      const res = await fetch("/api/admin/coupons", { cache: "no-store" });
      const data = (await res.json()) as { coupons?: Coupon[]; error?: string };
      if (!res.ok) {
        setError(data.error ?? "Erro ao carregar cupons.");
        return;
      }
      setCoupons(data.coupons ?? []);
    } catch {
      setError("Erro de conexão ao carregar cupons.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCopyCode = async (coupon: Coupon) => {
    try {
      await navigator.clipboard.writeText(coupon.code);
      setCopiedId(coupon.id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === coupon.id ? null : prev));
      }, 1500);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  };

  const openCreate = () => {
    if (isReadOnly) return;
    setEditing(null);
    setCode("");
    setDiscountType("PERCENTAGE");
    setDiscountValue("10");
    setMinOrderValue("30");
    setMaxUses("");
    setExpiresAt("");
    setActive(true);
    setModalOpen(true);
  };

  const openEdit = (coupon: Coupon) => {
    if (isReadOnly) return;
    setEditing(coupon);
    setCode(coupon.code);
    setDiscountType(coupon.discount_type);
    setDiscountValue(String(coupon.discount_value));
    setMinOrderValue(String(coupon.min_order_value));
    setMaxUses(coupon.max_uses !== null ? String(coupon.max_uses) : "");
    setExpiresAt(coupon.expires_at ? coupon.expires_at.slice(0, 16) : "");
    setActive(coupon.active);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly || saving) return;
    setSaving(true);
    setError(null);
    try {
      const payload = {
        code: code.trim().toUpperCase(),
        discount_type: discountType,
        discount_value: Number(discountValue.replace(",", ".")),
        min_order_value: Number(minOrderValue.replace(",", ".")) || 0,
        max_uses: maxUses.trim() ? Number(maxUses) : null,
        expires_at: expiresAt.trim()
          ? new Date(expiresAt).toISOString()
          : null,
        active,
      };
      const url = editing
        ? `/api/admin/coupons/${editing.id}`
        : "/api/admin/coupons";
      const res = await fetch(url, {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(body.error ?? "Erro ao salvar cupom.");
        return;
      }
      setModalOpen(false);
      await loadData();
    } catch {
      setError("Erro de conexão ao salvar cupom.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (isReadOnly || deletingId) return;
    setDeletingId(id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/coupons/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "Erro ao excluir cupom.");
        return;
      }
      await loadData();
    } catch {
      setError("Erro de conexão ao excluir cupom.");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/10 bg-white p-4 shadow-xs">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">
            Cupons de Desconto
          </h1>
          <p className="text-xs text-gray-500">
            {isReadOnly
              ? "Consulte códigos, regras de valor mínimo e validade dos cupons."
              : "Crie cupons percentuais ou de valor fixo com limite de uso e validade."}
          </p>
        </div>
        {!isReadOnly ? (
          <Button type="button" size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Novo Cupom
          </Button>
        ) : null}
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
              <th className="px-4 py-3">Código</th>
              <th className="px-4 py-3">Desconto</th>
              <th className="px-4 py-3">Pedido Mín.</th>
              <th className="px-4 py-3">Usos</th>
              <th className="px-4 py-3">Validade</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-gray-500">
                  Carregando...
                </td>
              </tr>
            ) : coupons.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-gray-500">
                  Nenhum cupom cadastrado.
                </td>
              </tr>
            ) : (
              coupons.map((c) => (
                <tr key={c.id} className="hover:bg-gray-50/60">
                  <td className="px-4 py-3 font-mono font-bold text-gray-900">
                    {c.code}
                  </td>
                  <td className="px-4 py-3">
                    {c.discount_type === "PERCENTAGE"
                      ? `${c.discount_value}%`
                      : formatBRL(c.discount_value)}
                  </td>
                  <td className="px-4 py-3">{formatBRL(c.min_order_value)}</td>
                  <td className="px-4 py-3">
                    {c.current_uses}
                    {c.max_uses !== null ? ` / ${c.max_uses}` : " / ∞"}
                  </td>
                  <td className="px-4 py-3">
                    {c.expires_at
                      ? formatMaceioDateTime(c.expires_at)
                      : "Sem validade"}
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={c.active ? "success" : "neutral"}>
                      {c.active ? "Ativo" : "Inativo"}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        title="Copiar código"
                        onClick={() => handleCopyCode(c)}
                      >
                        {copiedId === c.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                            <span className="text-[11px] text-emerald-700">
                              Copiado
                            </span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            {isReadOnly ? (
                              <span className="text-[11px]">Copiar</span>
                            ) : null}
                          </>
                        )}
                      </Button>
                      {!isReadOnly ? (
                        <>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => openEdit(c)}
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={deletingId === c.id}
                            onClick={() => handleDelete(c.id)}
                            className="text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {!isReadOnly ? (
        <BottomSheetModal
          open={modalOpen}
          onOpenChange={setModalOpen}
          title={editing ? "Editar Cupom" : "Novo Cupom"}
        >
          <form
            onSubmit={handleSave}
            className="max-h-[85dvh] space-y-3.5 overflow-y-auto p-5"
          >
            <h3 className="text-base font-semibold text-gray-900">
              {editing ? "Editar Cupom" : "Novo Cupom"}
            </h3>

            <div>
              <Label htmlFor="coup-code" className="mb-1">
                Código *
              </Label>
              <Input
                id="coup-code"
                required
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                className="uppercase"
                placeholder="EX: DELIS10"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="coup-type" className="mb-1">
                  Tipo
                </Label>
                <select
                  id="coup-type"
                  value={discountType}
                  onChange={(e) =>
                    setDiscountType(e.target.value as CouponDiscountType)
                  }
                  className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm"
                >
                  <option value="PERCENTAGE">Percentual (%)</option>
                  <option value="FIXED">Valor Fixo (R$)</option>
                </select>
              </div>
              <div>
                <Label htmlFor="coup-val" className="mb-1">
                  Valor *
                </Label>
                <Input
                  id="coup-val"
                  type="number"
                  step="0.01"
                  required
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="coup-min" className="mb-1">
                  Pedido Mínimo (R$)
                </Label>
                <Input
                  id="coup-min"
                  type="number"
                  step="0.01"
                  value={minOrderValue}
                  onChange={(e) => setMinOrderValue(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="coup-max" className="mb-1">
                  Limite de Usos
                </Label>
                <Input
                  id="coup-max"
                  type="number"
                  placeholder="Ilimitado"
                  value={maxUses}
                  onChange={(e) => setMaxUses(e.target.value)}
                />
              </div>
            </div>

            <div>
              <Label htmlFor="coup-exp" className="mb-1">
                Validade (opcional)
              </Label>
              <Input
                id="coup-exp"
                type="datetime-local"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer">
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
              />
              Cupom ativo
            </label>

            <Button type="submit" disabled={saving} className="w-full">
              {saving ? "Salvando..." : "Salvar Cupom"}
            </Button>
          </form>
        </BottomSheetModal>
      ) : null}
    </div>
  );
}
