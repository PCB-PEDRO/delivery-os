import type { MetadataRoute } from "next";
import { mockStoreSettings } from "@/lib/mock-data";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${mockStoreSettings.name} — Entregador`,
    short_name: "Entregador",
    description:
      "Aplicativo do entregador para rotas em tempo real, pedidos atribuídos e controle de ganhos.",
    start_url: "/entregador",
    display: "standalone",
    orientation: "portrait",
    background_color: "#09090B",
    theme_color: mockStoreSettings.theme_json.primary_color,
    icons: [
      {
        src: "/images/logo.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/images/logo.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
  };
}
