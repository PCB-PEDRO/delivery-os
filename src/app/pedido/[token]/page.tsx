import type { Metadata } from "next";
import Link from "next/link";
import { AlertCircle, ArrowLeft } from "lucide-react";
import { OrderTrackingClient } from "@/components/store/order-tracking-client";
import { StoreThemeProvider } from "@/components/store/theme-provider";
import { Button } from "@/components/ui/button";
import { getSanitizedOrderTrackingByToken } from "@/lib/orders/tracking-service";
import { getPublicStoreSettings } from "@/lib/supabase/store-settings";
import { getContrastTextColor } from "@/lib/utils/theme";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const [result, settings] = await Promise.all([
    getSanitizedOrderTrackingByToken(token),
    getPublicStoreSettings(),
  ]);

  if (!result.ok) {
    return {
      title: `Acompanhar Pedido — ${settings.name}`,
    };
  }

  return {
    title: `Pedido #${result.data.orderNumber} — ${result.data.store.name}`,
  };
}

export default async function PublicOrderTrackingPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const [result, settings] = await Promise.all([
    getSanitizedOrderTrackingByToken(token),
    getPublicStoreSettings(),
  ]);

  if (!result.ok) {
    return (
      <StoreThemeProvider theme={settings.theme_json}>
        <div className="mx-auto flex min-h-dvh w-full max-w-[430px] flex-col items-center justify-center bg-[var(--brand-bg)] px-6 text-center shadow-sm">
          <div className="w-full rounded-2xl border border-black/[0.08] bg-white p-6 shadow-xs">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-700">
              <AlertCircle className="h-6 w-6" />
            </div>
            <h1 className="mt-4 text-lg font-bold text-gray-900">
              Pedido não encontrado
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-gray-500">
              {result.status === 400
                ? "O link de acompanhamento informado é inválido."
                : "Não localizamos nenhum pedido para este código de acompanhamento."}
            </p>
            <Button variant="brand" asChild className="mt-5 w-full">
              <Link href="/">
                <ArrowLeft className="h-4 w-4" />
                Voltar ao cardápio
              </Link>
            </Button>
          </div>
        </div>
      </StoreThemeProvider>
    );
  }

  const primaryColor =
    result.data.store.primaryColor || settings.theme_json.primary_color;
  const mergedTheme = {
    ...settings.theme_json,
    primary_color: primaryColor,
    primary_contrast_color: getContrastTextColor(primaryColor),
    secondary_color:
      result.data.store.secondaryColor || settings.theme_json.secondary_color,
    background_color:
      result.data.store.backgroundColor || settings.theme_json.background_color,
    text_color: result.data.store.textColor || settings.theme_json.text_color,
  };

  return (
    <StoreThemeProvider theme={mergedTheme}>
      <div className="mx-auto min-h-dvh w-full max-w-[430px] bg-[var(--brand-bg)] shadow-sm">
        <OrderTrackingClient token={token} initialData={result.data} />
      </div>
    </StoreThemeProvider>
  );
}
