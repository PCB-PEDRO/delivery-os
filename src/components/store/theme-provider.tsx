"use client";

import * as React from "react";
import { buildThemeCssVariables } from "@/lib/utils/theme";
import type { ThemeConfig } from "@/types/database";

interface StoreThemeProviderProps {
  theme: ThemeConfig;
  children: React.ReactNode;
}

export function StoreThemeProvider({
  theme,
  children,
}: StoreThemeProviderProps) {
  const cssVariables = React.useMemo(
    () => buildThemeCssVariables(theme),
    [theme]
  );

  // Sync dynamic CSS variables onto :root so Radix Portals (Product Modal & Cart Drawer)
  // inherit the exact store theme even though they mount directly inside document.body.
  React.useEffect(() => {
    const root = document.documentElement;
    for (const [key, value] of Object.entries(cssVariables)) {
      root.style.setProperty(key, value);
    }
  }, [cssVariables]);

  return (
    <div
      style={{
        ...(cssVariables as React.CSSProperties),
        backgroundColor: "var(--brand-bg)",
        color: "var(--brand-text)",
      }}
      className="min-h-dvh w-full"
    >
      {children}
    </div>
  );
}
