import type { ThemeConfig } from "@/types/database";

interface RgbColor {
  r: number;
  g: number;
  b: number;
}

function parseHexColor(hexColor: string): RgbColor | null {
  const cleaned = hexColor.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const r = parseInt(cleaned[0] + cleaned[0], 16);
    const g = parseInt(cleaned[1] + cleaned[1], 16);
    const b = parseInt(cleaned[2] + cleaned[2], 16);
    return { r, g, b };
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    const r = parseInt(cleaned.slice(0, 2), 16);
    const g = parseInt(cleaned.slice(2, 4), 16);
    const b = parseInt(cleaned.slice(4, 6), 16);
    return { r, g, b };
  }
  return null;
}

function channelToLinear(channel: number): number {
  const normalized = channel / 255;
  return normalized <= 0.03928
    ? normalized / 12.92
    : Math.pow((normalized + 0.055) / 1.055, 2.4);
}

/**
 * Returns WCAG-friendly high-contrast foreground text color (#FFFFFF or #111827)
 * for any hex background color.
 */
export function getContrastTextColor(hexColor: string): "#FFFFFF" | "#111827" {
  const rgb = parseHexColor(hexColor);
  if (!rgb) {
    return "#FFFFFF";
  }
  const luminance =
    0.2126 * channelToLinear(rgb.r) +
    0.7152 * channelToLinear(rgb.g) +
    0.0722 * channelToLinear(rgb.b);
  return luminance > 0.36 ? "#111827" : "#FFFFFF";
}

export function hexToRgba(hexColor: string, alpha: number): string {
  const rgb = parseHexColor(hexColor);
  if (!rgb) {
    return `rgba(217, 35, 50, ${alpha})`;
  }
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

export function buildThemeCssVariables(
  theme: ThemeConfig
): Record<string, string> {
  const isDarkBg = getContrastTextColor(theme.background_color) === "#FFFFFF";

  return {
    "--brand-primary": theme.primary_color,
    "--brand-primary-foreground": getContrastTextColor(theme.primary_color),
    "--brand-primary-soft": hexToRgba(theme.primary_color, 0.14),
    "--brand-header": theme.primary_color,
    "--brand-secondary": theme.secondary_color,
    "--brand-secondary-foreground": getContrastTextColor(theme.secondary_color),
    "--brand-secondary-soft": hexToRgba(theme.secondary_color, 0.14),
    "--brand-bg": theme.background_color,
    "--brand-text": theme.text_color,
    "--brand-surface": isDarkBg ? "#18181B" : "#FFFFFF",
    "--brand-surface-muted": isDarkBg ? "#27272A" : "#F3F4F6",
    "--brand-border": isDarkBg
      ? "rgba(255, 255, 255, 0.14)"
      : "rgba(0, 0, 0, 0.08)",
  };
}
