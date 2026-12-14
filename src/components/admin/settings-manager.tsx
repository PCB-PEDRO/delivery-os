"use client";

import * as React from "react";
import { Check, Copy, Loader2, RefreshCw, Save, Sparkles, Upload } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { IfoodConfigStatus } from "@/lib/ifood/config";
import type { NinetyNineFoodConfigStatus } from "@/lib/integrations/99food/config";
import { mockStoreSettings } from "@/lib/mock-data";
import { formatBRL } from "@/lib/utils/currency";
import { buildThemeCssVariables } from "@/lib/utils/theme";
import type {
  ManualOverride,
  PaymentMethod,
  StoreSettings,
} from "@/types/database";

const DAY_LABELS = [
  "Domingo",
  "Segunda",
  "Terça",
  "Quarta",
  "Quinta",
  "Sexta",
  "Sábado",
];

export function SettingsManager() {
  const [settings, setSettings] =
    React.useState<StoreSettings>(mockStoreSettings);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [uploadingField, setUploadingField] = React.useState<string | null>(
    null
  );
  const [error, setError] = React.useState<string | null>(null);
  const [savedNotice, setSavedNotice] = React.useState(false);
  const [ifoodConfig, setIfoodConfig] = React.useState<IfoodConfigStatus | null>(
    null
  );
  const [ifoodSyncing, setIfoodSyncing] = React.useState(false);
  const [ifoodSimulating, setIfoodSimulating] = React.useState(false);
  const [ifoodFeedback, setIfoodFeedback] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [ninetyNineFoodConfig, setNinetyNineFoodConfig] =
    React.useState<NinetyNineFoodConfigStatus | null>(null);
  const [nnfSimulating, setNnfSimulating] = React.useState(false);
  const [nnfFeedback, setNnfFeedback] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [webhookCopied, setWebhookCopied] = React.useState(false);
  const [webhookUrl, setWebhookUrl] = React.useState("/api/99food/webhook");

  React.useEffect(() => {
    if (typeof window !== "undefined") {
      setWebhookUrl(`${window.location.origin}/api/99food/webhook`);
    }
    (async () => {
      try {
        const res = await fetch("/api/admin/settings", { cache: "no-store" });
        const data = (await res.json()) as {
          settings?: StoreSettings;
          ifoodConfig?: IfoodConfigStatus;
          ninetyNineFoodConfig?: NinetyNineFoodConfigStatus;
          error?: string;
        };
        if (res.ok && data.settings) {
          setSettings(data.settings);
        } else if (data.error) {
          setError(data.error);
        }
        if (data.ifoodConfig) {
          setIfoodConfig(data.ifoodConfig);
        }
        if (data.ninetyNineFoodConfig) {
          setNinetyNineFoodConfig(data.ninetyNineFoodConfig);
        }
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const handleSyncIfood = async () => {
    setIfoodSyncing(true);
    setIfoodFeedback(null);
    try {
      const res = await fetch("/api/ifood/poll", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as {
        eventsReceived?: number;
        createdCount?: number;
        duplicateCount?: number;
        error?: string;
      };
      if (!res.ok) {
        setIfoodFeedback({
          ok: false,
          message: data.error ?? "Falha ao sincronizar com o iFood.",
        });
        return;
      }
      setIfoodFeedback({
        ok: true,
        message: `Sincronização concluída: ${data.eventsReceived ?? 0} evento(s), ${data.createdCount ?? 0} novo(s) pedido(s).`,
      });
    } finally {
      setIfoodSyncing(false);
    }
  };

  const handleSimulateIfood = async () => {
    setIfoodSimulating(true);
    setIfoodFeedback(null);
    try {
      const res = await fetch("/api/ifood/simulate", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as {
        displayNumber?: number;
        status?: string;
        error?: string;
      };
      if (!res.ok) {
        setIfoodFeedback({
          ok: false,
          message: data.error ?? "Erro ao simular pedido iFood.",
        });
        return;
      }
      setIfoodFeedback({
        ok: true,
        message: `Pedido simulado #${data.displayNumber} (${data.status}) injetado no KDS!`,
      });
    } finally {
      setIfoodSimulating(false);
    }
  };

  const handleSimulateNinetyNineFood = async () => {
    setNnfSimulating(true);
    setNnfFeedback(null);
    try {
      const res = await fetch("/api/99food/simulate", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as {
        displayNumber?: number;
        action?: string;
        error?: string;
      };
      if (!res.ok) {
        setNnfFeedback({
          ok: false,
          message: data.error ?? "Erro ao simular pedido 99Food.",
        });
        return;
      }
      setNnfFeedback({
        ok: true,
        message: `Pedido simulado 99Food #${data.displayNumber} injetado no KDS!`,
      });
    } finally {
      setNnfSimulating(false);
    }
  };

  const handleCopyWebhookUrl = async () => {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setWebhookCopied(true);
      setTimeout(() => setWebhookCopied(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleUploadAsset = async (
    field: "logo_url" | "banner_url" | "favicon_url",
    file?: File
  ) => {
    if (!file) return;
    setUploadingField(field);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("folder", "store");
      const res = await fetch("/api/admin/upload", {
        method: "POST",
        body: formData,
      });
      const data = (await res.json().catch(() => ({}))) as {
        url?: string;
        error?: string;
      };
      if (!res.ok || !data.url) {
        setError(data.error ?? "Erro no upload da imagem.");
        return;
      }
      setSettings((prev) => ({ ...prev, [field]: data.url! }));
    } finally {
      setUploadingField(null);
    }
  };

  const togglePaymentMethod = (method: PaymentMethod) => {
    setSettings((prev) => {
      const exists = prev.features_json.payment_methods.includes(method);
      const next = exists
        ? prev.features_json.payment_methods.filter((m) => m !== method)
        : [...prev.features_json.payment_methods, method];
      return {
        ...prev,
        features_json: {
          ...prev.features_json,
          payment_methods: next,
        },
      };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSavedNotice(false);

    try {
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: settings.name,
          description: settings.description,
          logo_url: settings.logo_url,
          banner_url: settings.banner_url,
          favicon_url: settings.favicon_url,
          whatsapp: settings.whatsapp,
          instagram_url: settings.instagram_url,
          address_text: settings.address_text,
          is_open: settings.is_open,
          manual_override: settings.manual_override ?? "AUTO",
          opening_hours_json: settings.opening_hours_json,
          min_order_value: Number(settings.min_order_value) || 0,
          free_delivery_min_value:
            settings.free_delivery_min_value !== null
              ? Number(settings.free_delivery_min_value)
              : null,
          auto_accept_ifood: settings.auto_accept_ifood,
          theme_json: settings.theme_json,
          features_json: settings.features_json,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        settings?: StoreSettings;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Erro ao salvar personalização.");
        return;
      }
      if (data.settings) setSettings(data.settings);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } finally {
      setSaving(false);
    }
  };

  const previewVars = buildThemeCssVariables(settings.theme_json);

  if (loading) {
    return (
      <div className="rounded-xl border border-black/10 bg-white p-8 text-center text-sm text-gray-500">
        Carregando configurações da loja...
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="flex flex-col gap-3 rounded-xl border border-black/10 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">
            Personalização White-Label & Regras da Loja
          </h1>
          <p className="text-xs text-gray-500">
            Cores, layout, horários, pagamentos e cupom refletidos em tempo real
            na vitrine.
          </p>
        </div>

        <Button type="submit" disabled={saving}>
          {saving ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Salvando...
            </>
          ) : savedNotice ? (
            <>
              <Check className="h-4 w-4" />
              Salvo!
            </>
          ) : (
            <>
              <Save className="h-4 w-4" />
              Salvar Alterações
            </>
          )}
        </Button>
      </div>

      {error ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
          {error}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Form Column */}
        <div className="space-y-6 xl:col-span-8">
          {/* Store Status & Hours */}
          <section className="rounded-xl border border-black/10 bg-white p-4 shadow-xs space-y-4">
            <h2 className="text-sm font-semibold text-gray-900">
              Funcionamento & Abertura
            </h2>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex items-center justify-between rounded-lg border border-black/10 p-3 text-xs font-medium cursor-pointer">
                <span>Loja aberta (Chave geral)</span>
                <input
                  type="checkbox"
                  checked={settings.is_open}
                  onChange={(e) =>
                    setSettings((p) => ({ ...p, is_open: e.target.checked }))
                  }
                />
              </label>

              <div>
                <Label className="mb-1">Modo de Horário</Label>
                <select
                  value={settings.manual_override ?? "AUTO"}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      manual_override: e.target.value as ManualOverride,
                    }))
                  }
                  className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 text-xs"
                >
                  <option value="AUTO">Automático (pela grade semanal)</option>
                  <option value="FORCE_OPEN">Forçar Aberto Agora</option>
                  <option value="FORCE_CLOSED">Forçar Fechado Agora</option>
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-gray-600">
                Grade de Horários (America/Maceio)
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {settings.opening_hours_json.map((slot, index) => (
                  <div
                    key={slot.day}
                    className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 px-3 py-2 text-xs"
                  >
                    <label className="flex items-center gap-2 font-medium text-gray-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={slot.enabled}
                        onChange={(e) => {
                          const next = [...settings.opening_hours_json];
                          next[index] = { ...slot, enabled: e.target.checked };
                          setSettings((p) => ({
                            ...p,
                            opening_hours_json: next,
                          }));
                        }}
                      />
                      {DAY_LABELS[slot.day]}
                    </label>
                    <div className="flex items-center gap-1">
                      <input
                        type="time"
                        value={slot.open}
                        disabled={!slot.enabled}
                        onChange={(e) => {
                          const next = [...settings.opening_hours_json];
                          next[index] = { ...slot, open: e.target.value };
                          setSettings((p) => ({
                            ...p,
                            opening_hours_json: next,
                          }));
                        }}
                        className="rounded border border-gray-200 px-1.5 py-1 text-xs disabled:opacity-40"
                      />
                      <span>–</span>
                      <input
                        type="time"
                        value={slot.close}
                        disabled={!slot.enabled}
                        onChange={(e) => {
                          const next = [...settings.opening_hours_json];
                          next[index] = { ...slot, close: e.target.value };
                          setSettings((p) => ({
                            ...p,
                            opening_hours_json: next,
                          }));
                        }}
                        className="rounded border border-gray-200 px-1.5 py-1 text-xs disabled:opacity-40"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Identity & Media */}
          <section className="rounded-xl border border-black/10 bg-white p-4 shadow-xs space-y-3">
            <h2 className="text-sm font-semibold text-gray-900">
              Identidade, Contato & Mídia
            </h2>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label className="mb-1">Nome da Loja *</Label>
                <Input
                  value={settings.name}
                  onChange={(e) =>
                    setSettings((p) => ({ ...p, name: e.target.value }))
                  }
                />
              </div>
              <div>
                <Label className="mb-1">WhatsApp de Pedidos *</Label>
                <Input
                  value={settings.whatsapp}
                  onChange={(e) =>
                    setSettings((p) => ({ ...p, whatsapp: e.target.value }))
                  }
                />
              </div>
            </div>

            <div>
              <Label className="mb-1">Bio / Descrição Curta</Label>
              <Textarea
                value={settings.description}
                onChange={(e) =>
                  setSettings((p) => ({ ...p, description: e.target.value }))
                }
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label className="mb-1">Endereço Físico</Label>
                <Input
                  value={settings.address_text}
                  onChange={(e) =>
                    setSettings((p) => ({ ...p, address_text: e.target.value }))
                  }
                />
              </div>
              <div>
                <Label className="mb-1">Instagram URL</Label>
                <Input
                  value={settings.instagram_url}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      instagram_url: e.target.value,
                    }))
                  }
                />
              </div>
            </div>

            {(["logo_url", "banner_url"] as const).map((field) => (
              <div key={field}>
                <Label className="mb-1">
                  {field === "logo_url" ? "Logo da Loja" : "Banner de Capa"}
                </Label>
                <div className="flex gap-2">
                  <Input
                    value={settings[field]}
                    onChange={(e) =>
                      setSettings((p) => ({ ...p, [field]: e.target.value }))
                    }
                  />
                  <label className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-zinc-200 bg-gray-50 px-3 text-xs font-medium text-gray-700 hover:bg-gray-100 cursor-pointer">
                    {uploadingField === field ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Upload className="h-4 w-4" />
                    )}
                    Upload
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) =>
                        handleUploadAsset(field, e.target.files?.[0])
                      }
                    />
                  </label>
                </div>
              </div>
            ))}
          </section>

          {/* Theme Studio */}
          <section className="rounded-xl border border-black/10 bg-white p-4 shadow-xs space-y-4">
            <h2 className="text-sm font-semibold text-gray-900">
              Cores & Layout da Vitrine (theme_json)
            </h2>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(
                [
                  ["primary_color", "Cor Primária"],
                  ["secondary_color", "Secundária"],
                  ["background_color", "Fundo Vitrine"],
                  ["text_color", "Cor do Texto"],
                ] as const
              ).map(([key, label]) => (
                <div key={key}>
                  <Label className="mb-1">{label}</Label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="color"
                      value={settings.theme_json[key]}
                      onChange={(e) =>
                        setSettings((p) => ({
                          ...p,
                          theme_json: {
                            ...p.theme_json,
                            [key]: e.target.value.toUpperCase(),
                          },
                        }))
                      }
                      className="h-10 w-10 shrink-0 rounded border border-gray-200 p-0.5 cursor-pointer"
                    />
                    <Input
                      value={settings.theme_json[key]}
                      onChange={(e) =>
                        setSettings((p) => ({
                          ...p,
                          theme_json: {
                            ...p.theme_json,
                            [key]: e.target.value,
                          },
                        }))
                      }
                      className="min-h-[40px] px-2 font-mono text-xs"
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label className="mb-1">Exibição dos Produtos</Label>
                <select
                  value={settings.theme_json.layout_mode}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      theme_json: {
                        ...p.theme_json,
                        layout_mode: e.target.value as "list" | "grid",
                      },
                    }))
                  }
                  className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 text-xs"
                >
                  <option value="list">Lista (clássica delivery)</option>
                  <option value="grid">Grade (2 colunas)</option>
                </select>
              </div>

              <div>
                <Label className="mb-1">Estilo do Cabeçalho</Label>
                <select
                  value={settings.theme_json.header_style}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      theme_json: {
                        ...p.theme_json,
                        header_style: e.target.value as "light" | "dark",
                      },
                    }))
                  }
                  className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 text-xs"
                >
                  <option value="light">Claro (White Card)</option>
                  <option value="dark">Escuro</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap gap-4 text-xs font-medium text-gray-700">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.theme_json.show_featured}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      theme_json: {
                        ...p.theme_json,
                        show_featured: e.target.checked,
                      },
                    }))
                  }
                />
                Exibir carrossel &quot;Destaques&quot;
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.theme_json.show_promo_banners}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      theme_json: {
                        ...p.theme_json,
                        show_promo_banners: e.target.checked,
                      },
                    }))
                  }
                />
                Exibir banners promocionais
              </label>
            </div>
          </section>

          {/* Commercial Rules & Features */}
          <section className="rounded-xl border border-black/10 bg-white p-4 shadow-xs space-y-4">
            <h2 className="text-sm font-semibold text-gray-900">
              Regras Comerciais, Pagamentos & Cupom 80mm
            </h2>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label className="mb-1">Pedido Mínimo (R$)</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={settings.min_order_value}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      min_order_value: Number(e.target.value) || 0,
                    }))
                  }
                />
              </div>
              <div>
                <Label className="mb-1">
                  Frete Grátis Acima de (R$, vazio = desativado)
                </Label>
                <Input
                  type="number"
                  step="0.01"
                  value={settings.free_delivery_min_value ?? ""}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      free_delivery_min_value: e.target.value.trim()
                        ? Number(e.target.value)
                        : null,
                    }))
                  }
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-4 text-xs font-medium text-gray-700">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.features_json.enable_delivery}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      features_json: {
                        ...p.features_json,
                        enable_delivery: e.target.checked,
                      },
                    }))
                  }
                />
                Delivery
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.features_json.enable_pickup}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      features_json: {
                        ...p.features_json,
                        enable_pickup: e.target.checked,
                      },
                    }))
                  }
                />
                Retirada no Balcão
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.features_json.enable_coupons}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      features_json: {
                        ...p.features_json,
                        enable_coupons: e.target.checked,
                      },
                    }))
                  }
                />
                Cupons de Desconto
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.auto_accept_ifood}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      auto_accept_ifood: e.target.checked,
                    }))
                  }
                />
                Aceite automático iFood
              </label>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-gray-600">
                Formas de Pagamento Aceitas
              </p>
              <div className="flex flex-wrap gap-3 text-xs">
                {(
                  [
                    ["PIX", "PIX"],
                    ["CARD_ON_DELIVERY", "Cartão na entrega"],
                    ["CASH", "Dinheiro"],
                  ] as const
                ).map(([id, label]) => (
                  <label
                    key={id}
                    className="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={settings.features_json.payment_methods.includes(
                        id
                      )}
                      onChange={() => togglePaymentMethod(id)}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>

            <div>
              <Label className="mb-1">Chave PIX</Label>
              <Input
                value={settings.features_json.pix_key}
                onChange={(e) =>
                  setSettings((p) => ({
                    ...p,
                    features_json: {
                      ...p.features_json,
                      pix_key: e.target.value,
                    },
                  }))
                }
              />
            </div>

            <div>
              <Label className="mb-1">Mensagem de Loja Fechada</Label>
              <Textarea
                value={settings.features_json.closed_message}
                onChange={(e) =>
                  setSettings((p) => ({
                    ...p,
                    features_json: {
                      ...p.features_json,
                      closed_message: e.target.value,
                    },
                  }))
                }
              />
            </div>

            <div>
              <Label className="mb-1">Rodapé do Cupom Térmico 80mm</Label>
              <Input
                value={settings.features_json.receipt_footer_text}
                onChange={(e) =>
                  setSettings((p) => ({
                    ...p,
                    features_json: {
                      ...p.features_json,
                      receipt_footer_text: e.target.value,
                    },
                  }))
                }
              />
            </div>
          </section>

          {/* iFood Merchant API v2 Status & Simulator */}
          <section className="rounded-xl border border-black/10 bg-white p-4 shadow-xs space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-gray-900">
                  Integração iFood (Merchant API v2)
                </h2>
                <p className="text-xs text-gray-500">
                  Status das credenciais de polling/webhook e simulador para
                  testes no KDS.
                </p>
              </div>
              <Badge variant={ifoodConfig?.isConfigured ? "success" : "neutral"}>
                {ifoodConfig?.isConfigured
                  ? "Credenciais ativas"
                  : "Modo Simulador"}
              </Badge>
            </div>

            {ifoodConfig ? (
              <div className="flex flex-wrap gap-2 text-[11px]">
                <Badge variant={ifoodConfig.hasClientId ? "success" : "neutral"}>
                  IFOOD_CLIENT_ID:{" "}
                  {ifoodConfig.hasClientId ? "OK" : "Não definido"}
                </Badge>
                <Badge
                  variant={ifoodConfig.hasClientSecret ? "success" : "neutral"}
                >
                  IFOOD_CLIENT_SECRET:{" "}
                  {ifoodConfig.hasClientSecret ? "OK" : "Não definido"}
                </Badge>
                <Badge
                  variant={ifoodConfig.hasMerchantId ? "success" : "neutral"}
                >
                  IFOOD_MERCHANT_ID:{" "}
                  {ifoodConfig.hasMerchantId ? "OK" : "Opcional"}
                </Badge>
                <Badge variant={ifoodConfig.hasCronSecret ? "success" : "neutral"}>
                  IFOOD_CRON_SECRET:{" "}
                  {ifoodConfig.hasCronSecret ? "OK" : "Opcional"}
                </Badge>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={ifoodSyncing}
                onClick={handleSyncIfood}
              >
                {ifoodSyncing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Sincronizar Agora
              </Button>

              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={ifoodSimulating}
                onClick={handleSimulateIfood}
              >
                {ifoodSimulating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                Simular Pedido iFood
              </Button>

              <Link
                href="/admin"
                className="text-xs font-medium text-blue-600 hover:underline ml-1"
              >
                Ver no KDS →
              </Link>
            </div>

            {ifoodFeedback ? (
              <div
                className={`rounded-lg border px-3 py-2 text-xs ${
                  ifoodFeedback.ok
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-amber-200 bg-amber-50 text-amber-800"
                }`}
              >
                {ifoodFeedback.message}
              </div>
            ) : null}
          </section>

          {/* 99Food Open Platform Integration */}
          <section className="rounded-xl border border-black/10 bg-white p-4 shadow-xs space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-gray-900">
                  Integração 99Food (Open Platform)
                </h2>
                <p className="text-xs text-gray-500">
                  Recebimento via webhook em tempo real com dedução automática
                  de estoque por SKU.
                </p>
              </div>
              <Badge
                variant={
                  ninetyNineFoodConfig?.isConfigured ? "success" : "neutral"
                }
              >
                {ninetyNineFoodConfig?.isConfigured
                  ? "Credenciais Configuradas"
                  : "Modo Simulação"}
              </Badge>
            </div>

            {ninetyNineFoodConfig ? (
              <div className="flex flex-wrap gap-2 text-[11px]">
                <Badge
                  variant={
                    ninetyNineFoodConfig.hasBaseUrl ? "success" : "neutral"
                  }
                >
                  API_BASE_URL:{" "}
                  {ninetyNineFoodConfig.hasBaseUrl ? "OK" : "Não definido"}
                </Badge>
                <Badge
                  variant={
                    ninetyNineFoodConfig.hasAppId ? "success" : "neutral"
                  }
                >
                  APP_ID: {ninetyNineFoodConfig.hasAppId ? "OK" : "Não definido"}
                </Badge>
                <Badge
                  variant={
                    ninetyNineFoodConfig.hasAppSecret ? "success" : "neutral"
                  }
                >
                  APP_SECRET:{" "}
                  {ninetyNineFoodConfig.hasAppSecret ? "OK" : "Não definido"}
                </Badge>
                <Badge
                  variant={
                    ninetyNineFoodConfig.hasWebhookSecret
                      ? "success"
                      : "neutral"
                  }
                >
                  WEBHOOK_SECRET:{" "}
                  {ninetyNineFoodConfig.hasWebhookSecret
                    ? "OK"
                    : "Não definido"}
                </Badge>
              </div>
            ) : null}

            <div className="flex flex-wrap gap-4 text-xs font-medium text-gray-700">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(settings.ninety_nine_food_enabled)}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      ninety_nine_food_enabled: e.target.checked,
                    }))
                  }
                />
                Ativar integração 99Food
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(settings.ninety_nine_food_auto_accept)}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      ninety_nine_food_auto_accept: e.target.checked,
                    }))
                  }
                />
                Aceite automático 99Food
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="nnf-store-id" className="mb-1">
                  Store ID 99Food
                </Label>
                <Input
                  id="nnf-store-id"
                  placeholder="Ex: store_99food_12345"
                  value={settings.ninety_nine_food_store_id ?? ""}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      ninety_nine_food_store_id: e.target.value,
                    }))
                  }
                />
              </div>

              <div>
                <Label htmlFor="nnf-webhook-url" className="mb-1">
                  URL do Webhook (99Food)
                </Label>
                <div className="flex gap-1.5">
                  <Input
                    id="nnf-webhook-url"
                    readOnly
                    value={webhookUrl}
                    className="bg-gray-50 font-mono text-xs"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleCopyWebhookUrl}
                    className="shrink-0"
                  >
                    {webhookCopied ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {webhookCopied ? "Copiado" : "Copiar"}
                  </Button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={nnfSimulating}
                onClick={handleSimulateNinetyNineFood}
              >
                {nnfSimulating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                Simular Pedido 99Food
              </Button>

              <Link
                href="/admin"
                className="ml-1 text-xs font-medium text-blue-600 hover:underline"
              >
                Ver no KDS →
              </Link>
            </div>

            {nnfFeedback ? (
              <div
                className={`rounded-lg border px-3 py-2 text-xs ${
                  nnfFeedback.ok
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-amber-200 bg-amber-50 text-amber-800"
                }`}
              >
                {nnfFeedback.message}
              </div>
            ) : null}
          </section>
        </div>

        {/* Live Mobile Theme Preview */}
        <div className="xl:col-span-4">
          <div className="sticky top-6 rounded-2xl border border-black/10 bg-white p-4 shadow-xs">
            <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
              Preview ao vivo (Mobile)
            </p>

            <div
              style={{
                ...(previewVars as React.CSSProperties),
                backgroundColor: "var(--brand-bg)",
                color: "var(--brand-text)",
              }}
              className="mx-auto w-full max-w-[320px] overflow-hidden rounded-2xl border border-black/10 shadow-sm"
            >
              <div className="h-20 w-full bg-zinc-800 relative">
                {settings.banner_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={settings.banner_url}
                    alt="Banner preview"
                    className="h-full w-full object-cover"
                  />
                ) : null}
              </div>

              <div
                className={`-mt-3 rounded-t-2xl px-3 pb-3 text-center ${
                  settings.theme_json.header_style === "dark"
                    ? "bg-zinc-950 text-white"
                    : "bg-white text-gray-800"
                }`}
              >
                <div
                  className="mx-auto -mt-7 h-14 w-14 overflow-hidden rounded-full ring-2 ring-white"
                  style={{
                    background:
                      "linear-gradient(to top, #ffffff, var(--brand-primary))",
                  }}
                >
                  {settings.logo_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={settings.logo_url}
                      alt="Logo preview"
                      className="h-full w-full object-cover"
                    />
                  ) : null}
                </div>
                <p className="mt-1.5 text-sm font-semibold">{settings.name}</p>
                <p className="text-[11px] font-semibold text-emerald-600">
                  {settings.is_open ? "Aberto agora" : "Fechado"}
                </p>
                <p className="mt-1 text-[10px] opacity-75">
                  Mín. {formatBRL(settings.min_order_value)}
                </p>
              </div>

              <div className="p-2.5 space-y-2">
                <div
                  className={
                    settings.theme_json.layout_mode === "grid"
                      ? "grid grid-cols-2 gap-2"
                      : "space-y-2"
                  }
                >
                  {[1, 2].map((n) => (
                    <div
                      key={n}
                      className="rounded-lg border border-black/[0.06] bg-white p-2 text-left text-gray-800"
                    >
                      <p className="text-xs font-medium">
                        Burger Exemplo {n}
                      </p>
                      <p className="mt-1 text-xs">R$ 29,90</p>
                    </div>
                  ))}
                </div>

                <div
                  className="flex h-10 items-center justify-between rounded-md px-3 text-xs font-medium"
                  style={{
                    backgroundColor: "var(--brand-primary)",
                    color: "var(--brand-primary-foreground)",
                  }}
                >
                  <span>Ver sacola</span>
                  <span>R$ 29,90</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}
