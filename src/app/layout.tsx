import type { Metadata, Viewport } from "next";
import "@fontsource/rubik/300.css";
import "@fontsource/rubik/400.css";
import "@fontsource/rubik/500.css";
import "@fontsource/rubik/600.css";
import "@fontsource/rubik/700.css";
import { getPublicStoreSettings } from "@/lib/supabase/store-settings";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getPublicStoreSettings();
  const iconUrl = settings.favicon_url || settings.logo_url || undefined;

  return {
    title: `${settings.name} — Cardápio Digital`,
    description:
      settings.description || `${settings.name} — Cardápio digital e pedidos online.`,
    manifest: "/manifest.webmanifest",
    appleWebApp: {
      capable: true,
      statusBarStyle: "black-translucent",
      title: settings.name,
    },
    ...(iconUrl ? { icons: { icon: iconUrl } } : {}),
  };
}

export async function generateViewport(): Promise<Viewport> {
  const settings = await getPublicStoreSettings();
  return {
    width: "device-width",
    initialScale: 1,
    themeColor: settings.theme_json.primary_color,
  };
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body className="antialiased">{children}</body>
    </html>
  );
}
