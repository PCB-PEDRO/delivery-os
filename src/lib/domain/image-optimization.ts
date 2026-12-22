export const STORAGE_BUCKET = "menu-images";
export const STORAGE_CACHE_CONTROL = "31536000";
export const WEBP_SKIP_THRESHOLD_BYTES = 180 * 1024;

export type ImageUploadPresetKey = "PRODUCT" | "BANNER" | "LOGO" | "FAVICON";

export interface ImageUploadPreset {
  maxDimension: number;
  quality: number;
  folder: "products" | "store";
}

export const IMAGE_UPLOAD_PRESETS: Record<
  ImageUploadPresetKey,
  ImageUploadPreset
> = {
  PRODUCT: {
    maxDimension: 1000,
    quality: 0.8,
    folder: "products",
  },
  BANNER: {
    maxDimension: 1600,
    quality: 0.82,
    folder: "store",
  },
  LOGO: {
    maxDimension: 512,
    quality: 0.85,
    folder: "store",
  },
  FAVICON: {
    maxDimension: 512,
    quality: 0.85,
    folder: "store",
  },
};

export const RASTER_COMPRESSIBLE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export function computeResizedDimensions(
  width: number,
  height: number,
  maxDimension: number
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const safeMax = Math.max(1, Math.round(maxDimension));

  const largest = Math.max(safeW, safeH);
  if (largest <= safeMax) {
    return { width: safeW, height: safeH };
  }

  const ratio = safeMax / largest;
  return {
    width: Math.max(1, Math.round(safeW * ratio)),
    height: Math.max(1, Math.round(safeH * ratio)),
  };
}

export function extractStorageObjectPath(
  url: string | null | undefined,
  supabaseUrl?: string | null,
  bucket: string = STORAGE_BUCKET
): string | null {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith("/")) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }

  if (supabaseUrl && supabaseUrl.trim()) {
    try {
      const expectedHost = new URL(supabaseUrl.trim()).host.toLowerCase();
      if (parsed.host.toLowerCase() !== expectedHost) {
        return null;
      }
    } catch {
      return null;
    }
  } else if (!parsed.hostname.toLowerCase().endsWith(".supabase.co")) {
    return null;
  }

  const marker = `/storage/v1/object/public/${bucket}/`;
  const idx = parsed.pathname.indexOf(marker);
  if (idx === -1) return null;

  const rawPath = parsed.pathname.slice(idx + marker.length);
  if (!rawPath) return null;

  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    decoded = rawPath;
  }

  if (decoded.includes("..") || decoded.startsWith("/")) {
    return null;
  }

  return decoded;
}

export interface ImageOptimizationEligibilityInput {
  url: string | null | undefined;
  contentType?: string | null;
  sizeBytes?: number | null;
  supabaseUrl?: string | null;
  bucket?: string;
}

export function shouldOptimizeExistingImage(
  input: ImageOptimizationEligibilityInput
): { eligible: boolean; reason: string; objectPath: string | null } {
  const objectPath = extractStorageObjectPath(
    input.url,
    input.supabaseUrl,
    input.bucket ?? STORAGE_BUCKET
  );
  if (!objectPath) {
    return {
      eligible: false,
      reason: "URL externa ou fora do bucket do Supabase Storage",
      objectPath: null,
    };
  }

  const lowerPath = objectPath.toLowerCase();
  const mime = (input.contentType ?? "").toLowerCase().split(";")[0]?.trim();

  if (lowerPath.endsWith(".svg") || mime === "image/svg+xml") {
    return {
      eligible: false,
      reason: "Arquivo SVG preservado sem conversão",
      objectPath,
    };
  }

  if (lowerPath.endsWith(".gif") || mime === "image/gif") {
    return {
      eligible: false,
      reason: "Arquivo GIF preservado sem conversão",
      objectPath,
    };
  }

  const isWebp = lowerPath.endsWith(".webp") || mime === "image/webp";
  if (
    isWebp &&
    input.sizeBytes !== null &&
    input.sizeBytes !== undefined &&
    input.sizeBytes <= WEBP_SKIP_THRESHOLD_BYTES
  ) {
    return {
      eligible: false,
      reason: "Já está em WebP abaixo de 180 KB",
      objectPath,
    };
  }

  const isSupportedRaster =
    isWebp ||
    lowerPath.endsWith(".jpg") ||
    lowerPath.endsWith(".jpeg") ||
    lowerPath.endsWith(".png") ||
    mime === "image/jpeg" ||
    mime === "image/png";

  if (!isSupportedRaster) {
    return {
      eligible: false,
      reason: "Formato não elegível para conversão WebP",
      objectPath,
    };
  }

  return {
    eligible: true,
    reason: isWebp
      ? "WebP acima de 180 KB — recomprimir/redimensionar"
      : "Converter para WebP otimizado",
    objectPath,
  };
}
