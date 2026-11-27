import type { Metadata, Viewport } from "next";
import "@fontsource/rubik/300.css";
import "@fontsource/rubik/400.css";
import "@fontsource/rubik/500.css";
import "@fontsource/rubik/600.css";
import "@fontsource/rubik/700.css";
import { mockStoreSettings } from "@/lib/mock-data";
import "./globals.css";

export const metadata: Metadata = {
  title: `${mockStoreSettings.name} — Cardápio Digital`,
  description: mockStoreSettings.description,
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Entregador",
  },
  icons: {
    icon: mockStoreSettings.favicon_url,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: mockStoreSettings.theme_json.primary_color,
};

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
