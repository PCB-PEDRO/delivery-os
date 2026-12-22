"use client";

import {
  computeResizedDimensions,
  IMAGE_UPLOAD_PRESETS,
  RASTER_COMPRESSIBLE_MIMES,
  type ImageUploadPresetKey,
} from "@/lib/domain/image-optimization";

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Falha ao decodificar imagem no navegador."));
    };
    img.src = objectUrl;
  });
}

function canvasToWebpBlob(
  canvas: HTMLCanvasElement,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/webp", quality);
  });
}

function replaceExtensionWithWebp(filename: string): string {
  const base = filename.replace(/\.[^/.]+$/, "") || "image";
  return `${base}.webp`;
}

export async function compressImageToWebpInBrowser(
  file: File,
  presetKey: ImageUploadPresetKey
): Promise<File> {
  // Never attempt to convert SVG or unsupported formats client-side
  // (keeps server-side SVG anti-XSS rejection intact).
  if (!RASTER_COMPRESSIBLE_MIMES.has(file.type.toLowerCase())) {
    return file;
  }

  if (typeof document === "undefined" || typeof Image === "undefined") {
    return file;
  }

  const preset = IMAGE_UPLOAD_PRESETS[presetKey];

  try {
    const img = await loadImageElement(file);
    const naturalWidth = img.naturalWidth || img.width;
    const naturalHeight = img.naturalHeight || img.height;
    if (!naturalWidth || !naturalHeight) {
      return file;
    }

    const resized = computeResizedDimensions(
      naturalWidth,
      naturalHeight,
      preset.maxDimension
    );

    const canvas = document.createElement("canvas");
    canvas.width = resized.width;
    canvas.height = resized.height;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return file;
    }

    // Clear with transparency (preserves alpha channel for PNG/WebP logos)
    ctx.clearRect(0, 0, resized.width, resized.height);
    ctx.drawImage(img, 0, 0, resized.width, resized.height);

    const blob = await canvasToWebpBlob(canvas, preset.quality);
    if (!blob || blob.type !== "image/webp") {
      return file;
    }

    const wasAlreadySmallWebp =
      file.type === "image/webp" &&
      naturalWidth <= preset.maxDimension &&
      naturalHeight <= preset.maxDimension &&
      blob.size >= file.size;

    if (wasAlreadySmallWebp) {
      return file;
    }

    return new File([blob], replaceExtensionWithWebp(file.name), {
      type: "image/webp",
      lastModified: Date.now(),
    });
  } catch {
    return file;
  }
}
