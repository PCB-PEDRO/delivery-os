"use client";

import * as React from "react";
import {
  Bike,
  Edit2,
  Headset,
  KeyRound,
  MapPin,
  Plus,
  ShieldCheck,
} from "lucide-react";
import type { TeamMemberRecord } from "@/app/api/admin/team/route";
import { CourierLiveMapModal } from "@/components/admin/courier-live-map-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BottomSheetModal } from "@/components/ui/modal-sheet";
import type { UserRole } from "@/types/database";

interface TeamManagerProps {
  initialRoleFilter?: "ALL" | UserRole;
  title?: string;
  subtitle?: string;
}

export function TeamManager({
  initialRoleFilter = "ALL",
  title = "Gestão de Equipe",
  subtitle = "Cadastre administradores, atendentes e entregadores (motoboys) e gerencie acessos e senhas.",
}: TeamManagerProps) {
  const [members, setMembers] = React.useState<TeamMemberRecord[]>([]);
  const [currentAdminId, setCurrentAdminId] = React.useState<string>("");
  const [roleFilter, setRoleFilter] = React.useState<"ALL" | UserRole>(
    initialRoleFilter
  );
  const [liveMapCourier, setLiveMapCourier] = React.useState<{
    id: string;
    name: string;
  } | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [togglingId, setTogglingId] = React.useState<string | null>(null);

  // Create modal
  const [createOpen, setCreateOpen] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const [newEmail, setNewEmail] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [newPhone, setNewPhone] = React.useState("");
  const [newRole, setNewRole] = React.useState<UserRole>("COURIER");

  // Edit modal
  const [editing, setEditing] = React.useState<TeamMemberRecord | null>(null);
  const [editName, setEditName] = React.useState("");
  const [editPhone, setEditPhone] = React.useState("");
  const [editRole, setEditRole] = React.useState<UserRole>("COURIER");
  const [editActive, setEditActive] = React.useState(true);
  const [editPassword, setEditPassword] = React.useState("");

  const loadTeam = React.useCallback(async () => {
    try {
      setError(null);
      const res = await fetch("/api/admin/team", { cache: "no-store" });
      const data = (await res.json()) as {
        members?: TeamMemberRecord[];
        currentAdminId?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Erro ao carregar equipe.");
        return;
      }
      setMembers(data.members ?? []);
      setCurrentAdminId(data.currentAdminId ?? "");
    } catch {
      setError("Erro de conexão ao carregar equipe.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    loadTeam();
  }, [loadTeam]);

  const openCreateModal = () => {
    setNewName("");
    setNewEmail("");
    setNewPassword("");
    setNewPhone("");
    setNewRole("COURIER");
    setError(null);
    setCreateOpen(true);
  };

  const openEditModal = (member: TeamMemberRecord) => {
    setEditing(member);
    setEditName(member.full_name);
    setEditPhone(member.phone ?? "");
    setEditRole(member.role);
    setEditActive(member.active);
    setEditPassword("");
    setError(null);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: newName.trim(),
          email: newEmail.trim(),
          password: newPassword,
          phone: newPhone.trim(),
          role: newRole,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Não foi possível cadastrar o membro.");
        return;
      }
      setCreateOpen(false);
      await loadTeam();
    } catch {
      setError("Erro de conexão ao cadastrar membro.");
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/team/${editing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: editName.trim(),
          phone: editPhone.trim(),
          role: editRole,
          active: editActive,
          password: editPassword.trim() ? editPassword : undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Erro ao atualizar membro.");
        return;
      }
      setEditing(null);
      await loadTeam();
    } catch {
      setError("Erro de conexão ao atualizar membro.");
    } finally {
      setSaving(false);
    }
  };

  const handleQuickToggleActive = async (member: TeamMemberRecord) => {
    if (togglingId) return;
    setTogglingId(member.id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/team/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: !member.active }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Não foi possível alterar o status.");
        return;
      }
      await loadTeam();
    } catch {
      setError("Erro de conexão ao alterar status do membro.");
    } finally {
      setTogglingId(null);
    }
  };

  const filteredMembers =
    roleFilter === "ALL"
      ? members
      : members.filter((m) => m.role === roleFilter);

  const isEditingSelf = editing?.id === currentAdminId;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-xl border border-black/10 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">{title}</h1>
          <p className="text-xs text-gray-500">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-md border border-black/12 bg-gray-50 p-0.5 text-xs font-medium">
            {(
              [
                ["ALL", "Todos"],
                ["ADMIN", "Admins"],
                ["ATTENDANT", "Atendentes"],
                ["COURIER", "Entregadores"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setRoleFilter(key)}
                className={`rounded px-2.5 py-1.5 cursor-pointer ${
                  roleFilter === key
                    ? "bg-white text-gray-900 shadow-xs"
                    : "text-gray-500"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <Button type="button" size="sm" onClick={openCreateModal}>
            <Plus className="h-4 w-4" />
            Novo Membro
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

      <div className="overflow-x-auto rounded-xl border border-black/10 bg-white shadow-xs">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-gray-200 bg-gray-50 text-gray-600 uppercase">
            <tr>
              <th className="px-4 py-3">Nome</th>
              <th className="px-4 py-3">E-mail</th>
              <th className="px-4 py-3">Telefone</th>
              <th className="px-4 py-3">Função</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-gray-500">
                  Carregando equipe...
                </td>
              </tr>
            ) : filteredMembers.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-gray-500">
                  Nenhum membro encontrado.
                </td>
              </tr>
            ) : (
              filteredMembers.map((member) => {
                const isSelf = member.id === currentAdminId;
                return (
                  <tr key={member.id} className="hover:bg-gray-50/60">
                    <td className="px-4 py-3 font-semibold text-gray-900">
                      {member.full_name}
                      {isSelf ? (
                        <span className="ml-1.5 rounded bg-zinc-200 px-1.5 py-0.5 text-[10px] font-medium text-zinc-700">
                          Você
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-gray-600">
                      {member.email || "—"}
                    </td>
                    <td className="px-4 py-3 text-gray-600">
                      {member.phone || "—"}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          member.role === "ADMIN" ? "secondary" : "soft"
                        }
                      >
                        {member.role === "ADMIN" ? (
                          <>
                            <ShieldCheck className="h-3 w-3" />
                            Admin
                          </>
                        ) : member.role === "ATTENDANT" ? (
                          <>
                            <Headset className="h-3 w-3" />
                            Atendente
                          </>
                        ) : (
                          <>
                            <Bike className="h-3 w-3" />
                            Entregador
                          </>
                        )}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={member.active ? "success" : "danger"}>
                        {member.active ? "Ativo" : "Inativo"}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {member.role === "COURIER" ? (
                          (member.dispatchedOrdersCount ?? 0) > 0 ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                setLiveMapCourier({
                                  id: member.id,
                                  name: member.full_name,
                                })
                              }
                              className="border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                            >
                              <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                              Ver ao vivo ({member.dispatchedOrdersCount})
                            </Button>
                          ) : (
                            <span className="rounded-md bg-gray-100 px-2 py-1 text-[11px] font-medium text-gray-500">
                              Fora de rota
                            </span>
                          )
                        ) : null}

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isSelf || togglingId === member.id}
                          title={
                            isSelf
                              ? "Não é possível desativar sua própria conta"
                              : undefined
                          }
                          onClick={() => handleQuickToggleActive(member)}
                        >
                          {member.active ? "Desativar" : "Ativar"}
                        </Button>

                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => openEditModal(member)}
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                          Editar
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Create Member Modal */}
      <BottomSheetModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="Novo Membro da Equipe"
      >
        <form
          onSubmit={handleCreate}
          className="max-h-[85dvh] space-y-3.5 overflow-y-auto p-5"
        >
          <h3 className="text-base font-semibold text-gray-900">
            Novo Membro da Equipe
          </h3>

          <div>
            <Label htmlFor="member-name" className="mb-1">
              Nome completo *
            </Label>
            <Input
              id="member-name"
              required
              placeholder="Ex: Lucas Oliveira"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
          </div>

          <div>
            <Label htmlFor="member-email" className="mb-1">
              E-mail de acesso *
            </Label>
            <Input
              id="member-email"
              type="email"
              required
              placeholder="lucas@delisburger.com.br"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="member-pass" className="mb-1">
                Senha inicial *
              </Label>
              <Input
                id="member-pass"
                type="password"
                required
                minLength={6}
                placeholder="Mín. 6 caracteres"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>

            <div>
              <Label htmlFor="member-phone" className="mb-1">
                Telefone / WhatsApp
              </Label>
              <Input
                id="member-phone"
                type="tel"
                placeholder="(82) 99999-9999"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
              />
            </div>
          </div>

          <div>
            <Label htmlFor="member-role" className="mb-1">
              Função *
            </Label>
            <select
              id="member-role"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
              className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm"
            >
              <option value="COURIER">Entregador (App /entregador)</option>
              <option value="ATTENDANT">Atendente (KDS e Caixa)</option>
              <option value="ADMIN">Administrador (Painel completo)</option>
            </select>
          </div>

          <Button type="submit" disabled={saving} className="w-full">
            {saving ? "Cadastrando..." : "Cadastrar Membro"}
          </Button>
        </form>
      </BottomSheetModal>

      {/* Edit Member / Reset Password Modal */}
      <BottomSheetModal
        open={Boolean(editing)}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        title={editing ? `Editar: ${editing.full_name}` : "Editar Membro"}
      >
        {editing ? (
          <form
            onSubmit={handleEdit}
            className="max-h-[85dvh] space-y-3.5 overflow-y-auto p-5"
          >
            <div className="pr-8">
              <h3 className="text-base font-semibold text-gray-900">
                Editar Membro
              </h3>
              <p className="text-xs text-gray-500">{editing.email}</p>
            </div>

            <div>
              <Label htmlFor="edit-member-name" className="mb-1">
                Nome completo *
              </Label>
              <Input
                id="edit-member-name"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label htmlFor="edit-member-phone" className="mb-1">
                  Telefone
                </Label>
                <Input
                  id="edit-member-phone"
                  type="tel"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                />
              </div>

              <div>
                <Label htmlFor="edit-member-role" className="mb-1">
                  Função
                </Label>
                <select
                  id="edit-member-role"
                  disabled={isEditingSelf}
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value as UserRole)}
                  className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm disabled:bg-gray-100"
                >
                  <option value="COURIER">Entregador</option>
                  <option value="ATTENDANT">Atendente</option>
                  <option value="ADMIN">Administrador</option>
                </select>
              </div>
            </div>

            <div>
              <Label
                htmlFor="edit-member-pass"
                className="mb-1 flex items-center gap-1"
              >
                <KeyRound className="h-3.5 w-3.5" />
                Redefinir senha (opcional)
              </Label>
              <Input
                id="edit-member-pass"
                type="password"
                placeholder="Deixe vazio para manter a atual"
                value={editPassword}
                onChange={(e) => setEditPassword(e.target.value)}
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer">
              <input
                type="checkbox"
                disabled={isEditingSelf}
                checked={editActive}
                onChange={(e) => setEditActive(e.target.checked)}
              />
              Conta ativa
              {isEditingSelf ? (
                <span className="text-[11px] text-gray-400">
                  (você não pode desativar a si mesmo)
                </span>
              ) : null}
            </label>

            <Button type="submit" disabled={saving} className="w-full">
              {saving ? "Salvando..." : "Salvar Alterações"}
            </Button>
          </form>
        ) : null}
      </BottomSheetModal>
      {/* Live Courier Map Modal */}
      <CourierLiveMapModal
        open={Boolean(liveMapCourier)}
        onOpenChange={(open) => {
          if (!open) setLiveMapCourier(null);
        }}
        courierId={liveMapCourier?.id ?? null}
        initialLabel={liveMapCourier?.name}
      />
    </div>
  );
}
