"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Loader2, Lock, Store } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isAttendantAllowedAdminPath } from "@/lib/auth/admin-guard";
import { loginSchema } from "@/lib/domain/admin-schemas";
import { createClient } from "@/lib/supabase/client";
import { hasPublicSupabaseEnv } from "@/lib/supabase/config";
import type { Profile } from "@/types/database";

type LoginFormValues = z.infer<typeof loginSchema>;

interface AdminLoginFormProps {
  storeName?: string;
  storeLogoUrl?: string;
}

export function AdminLoginForm({
  storeName,
  storeLogoUrl,
}: AdminLoginFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") || "/admin";
  const urlError = searchParams.get("error");

  const [authError, setAuthError] = React.useState<string | null>(() => {
    if (urlError === "unauthorized") {
      return "Sua conta não possui permissão de acesso ao painel.";
    }
    if (urlError === "config") {
      return "Configure NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY no .env.local.";
    }
    return null;
  });

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setAuthError(null);

    if (!hasPublicSupabaseEnv()) {
      setAuthError("Variáveis do Supabase não configuradas neste ambiente.");
      return;
    }

    try {
      const supabase = createClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: values.email.trim(),
        password: values.password,
      });

      if (signInError) {
        setAuthError("E-mail ou senha inválidos.");
        return;
      }

      const verifyRes = await fetch("/api/admin/me", { cache: "no-store" });
      if (!verifyRes.ok) {
        await supabase.auth.signOut();
        const body = (await verifyRes.json().catch(() => ({}))) as {
          error?: string;
        };
        setAuthError(
          body.error ?? "Sua conta não tem permissão para acessar o painel."
        );
        return;
      }

      const mePayload = (await verifyRes.json().catch(() => ({}))) as {
        profile?: Pick<Profile, "role">;
      };

      const candidateNext =
        (nextPath.startsWith("/admin") || nextPath === "/garcom") &&
        !nextPath.startsWith("/admin/login")
          ? nextPath
          : "/admin";

      const safeNext =
        mePayload.profile?.role === "ATTENDANT" &&
          !isAttendantAllowedAdminPath(candidateNext)
          ? "/admin"
          : candidateNext;

      router.replace(safeNext);
      router.refresh();
    } catch {
      setAuthError("Erro ao conectar com o serviço de autenticação.");
    }
  };

  return (
    <div className="w-full max-w-md rounded-2xl border border-black/10 bg-white p-6 shadow-sm sm:p-8">
      <div className="mb-6 flex flex-col items-center text-center">
        {storeLogoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={storeLogoUrl}
            alt={storeName ?? "Logo da loja"}
            className="h-14 w-14 rounded-xl border border-black/10 bg-white object-cover shadow-xs"
          />
        ) : (
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gray-900 text-white shadow-xs">
            <Lock className="h-5 w-5" />
          </div>
        )}
        <h1 className="mt-3 text-xl font-semibold text-gray-900">
          {storeName ? `${storeName} — Painel` : "Painel do Gestor"}
        </h1>
        <p className="mt-1 text-xs text-gray-500">
          Entre com sua conta administrativa para acessar KDS, cardápio e
          personalização.
        </p>
      </div>

      {authError ? (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{authError}</span>
        </div>
      ) : null}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <div>
          <Label htmlFor="admin-email" className="mb-1">
            E-mail
          </Label>
          <Input
            id="admin-email"
            type="email"
            autoComplete="email"
            placeholder="seu-email@loja.com.br"
            {...register("email")}
          />
          {errors.email ? (
            <p className="mt-1 text-xs text-rose-600">{errors.email.message}</p>
          ) : null}
        </div>

        <div>
          <Label htmlFor="admin-password" className="mb-1">
            Senha
          </Label>
          <Input
            id="admin-password"
            type="password"
            autoComplete="current-password"
            placeholder="••••••••"
            {...register("password")}
          />
          {errors.password ? (
            <p className="mt-1 text-xs text-rose-600">
              {errors.password.message}
            </p>
          ) : null}
        </div>

        <Button
          type="submit"
          size="lg"
          disabled={isSubmitting}
          className="w-full"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Entrando...
            </>
          ) : (
            "Entrar no Painel"
          )}
        </Button>
      </form>

      <div className="mt-6 border-t border-gray-100 pt-4 text-center">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-500 hover:text-gray-800"
        >
          <Store className="h-3.5 w-3.5" />
          Voltar para a vitrine pública
        </Link>
      </div>
    </div>
  );
}
