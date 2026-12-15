import type { MetadataRoute } from "next";
import { getPublicStoreSettings } from "@/lib/supabase/store-settings";

export const dynamic = "force-dynamic";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const settings = await getPublicStoreSettings();
  const iconSrc = settings.favicon_url || settings.logo_url || "/images/logo.svg";
  const iconType = iconSrc.endsWith(".svg") ? "image/svg+xml" : undefined;

  return {
    name: `${settings.name} — Entregador`,
    short_name: settings.name.slice(0, 20) || "Delivery",
    description:
      settings.description ||
      "Aplicativo de cardápio digital e rotas de entrega em tempo real.",
    start_url: "/entregador",
    display: "standalone",
    orientation: "portrait",
    background_color: "#09090B",
    theme_color: settings.theme_json.primary_color,
    icons: [
      {
        src: iconSrc,
        sizes: "any",
        ...(iconType ? { type: iconType } : {}),
        purpose: "any",
      },
      {
        src: iconSrc,
        sizes: "any",
        ...(iconType ? { type: iconType } : {}),
        purpose: "maskable",
      },
    ],
  };
}
