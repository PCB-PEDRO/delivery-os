"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Bike, Loader2, Store } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { loginSchema } from "@/lib/domain/admin-schemas";
import { createClient } from "@/lib/supabase/client";
import { hasPublicSupabaseEnv } from "@/lib/supabase/config";

type LoginValues = z.infer<typeof loginSchema>;

export function CourierLoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") || "/entregador";
  const urlError = searchParams.get("error");

  const [authError, setAuthError] = React.useState<string | null>(() => {
    if (urlError === "unauthorized") {
      return "Sua conta não possui perfil ativo de entregador.";
    }
    if (urlError === "config") {
      return "Configure as variáveis do Supabase no .env.local.";
    }
    return null;
  });

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const onSubmit = async (values: LoginValues) => {
    setAuthError(null);

    if (!hasPublicSupabaseEnv()) {
      setAuthError("Variáveis do Supabase não configuradas.");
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

      const verifyRes = await fetch("/api/courier/me", { cache: "no-store" });
      if (!verifyRes.ok) {
        await supabase.auth.signOut();
        const body = (await verifyRes.json().catch(() => ({}))) as {
          error?: string;
        };
        setAuthError(body.error ?? "Acesso restrito a entregadores.");
        return;
      }

      const safeNext =
        nextPath.startsWith("/entregador") &&
        !nextPath.startsWith("/entregador/login")
          ? nextPath
          : "/entregador";

      router.replace(safeNext);
      router.refresh();
    } catch {
      setAuthError("Erro ao conectar com o serviço de autenticação.");
    }
  };

  return (
    <div className="w-full max-w-[390px] rounded-2xl border border-white/10 bg-zinc-900 p-6 text-white shadow-2xl">
      <div className="mb-6 flex flex-col items-center text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-400 text-zinc-950 shadow-md">
          <Bike className="h-7 w-7" />
        </div>
        <h1 className="mt-3 text-xl font-bold tracking-tight">
          Portal do Entregador
        </h1>
        <p className="mt-1 text-xs text-zinc-400">
          Faça login para receber corridas, ativar GPS e acompanhar seus ganhos.
        </p>
      </div>

      {authError ? (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 p-3 text-xs text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{authError}</span>
        </div>
      ) : null}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <div>
          <Label htmlFor="courier-email" className="mb-1 text-zinc-200">
            E-mail
          </Label>
          <Input
            id="courier-email"
            type="email"
            autoComplete="email"
            placeholder="motoboy@delisburger.com.br"
            className="min-h-[48px] border-zinc-700 bg-zinc-950 text-white placeholder:text-zinc-500"
            {...register("email")}
          />
          {errors.email ? (
            <p className="mt-1 text-xs text-rose-400">{errors.email.message}</p>
          ) : null}
        </div>

        <div>
          <Label htmlFor="courier-password" className="mb-1 text-zinc-200">
            Senha
          </Label>
          <Input
            id="courier-password"
            type="password"
            autoComplete="current-password"
            placeholder="••••••••"
            className="min-h-[48px] border-zinc-700 bg-zinc-950 text-white placeholder:text-zinc-500"
            {...register("password")}
          />
          {errors.password ? (
            <p className="mt-1 text-xs text-rose-400">
              {errors.password.message}
            </p>
          ) : null}
        </div>

        <Button
          type="submit"
          size="lg"
          disabled={isSubmitting}
          className="min-h-[52px] w-full bg-amber-400 text-base font-bold text-zinc-950 hover:bg-amber-300"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" />
              Entrando...
            </>
          ) : (
            "Entrar no App"
          )}
        </Button>
      </form>

      <div className="mt-6 border-t border-white/10 pt-4 text-center">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-white"
        >
          <Store className="h-3.5 w-3.5" />
          Ir para a vitrine
        </Link>
      </div>
    </div>
  );
}
