/**
 * Script local para converter imagens já existentes no Supabase Storage para WebP otimizado.
 *
 * Uso:
 *   npx tsx scripts/optimize-existing-images.ts --dry-run   (padrão — não altera banco nem Storage)
 *   npx tsx scripts/optimize-existing-images.ts --apply     (converte, sobe, atualiza banco e remove antigo)
 *
 * Requer NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY em .env.local ou no ambiente.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import {
  IMAGE_UPLOAD_PRESETS,
  shouldOptimizeExistingImage,
  STORAGE_BUCKET,
  STORAGE_CACHE_CONTROL,
  type ImageUploadPresetKey,
} from "../src/lib/domain/image-optimization";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

interface ImageTarget {
  source: string;
  table: "products" | "store_settings";
  rowId: string;
  field: string;
  bannerIndex?: number;
  url: string;
  presetKey: ImageUploadPresetKey;
}

function formatMB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatKB(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

async function convertBufferToWebp(
  buffer: Buffer,
  presetKey: ImageUploadPresetKey
): Promise<Buffer> {
  const preset = IMAGE_UPLOAD_PRESETS[presetKey];
  return sharp(buffer)
    .rotate()
    .resize({
      width: preset.maxDimension,
      height: preset.maxDimension,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({
      quality: Math.round(preset.quality * 100),
      effort: 4,
    })
    .toBuffer();
}

function isUrlReferencedElsewhere(
  url: string,
  allTargets: ImageTarget[],
  currentTarget: ImageTarget
): boolean {
  return allTargets.some(
    (other) =>
      other.url === url &&
      !(
        other.table === currentTarget.table &&
        other.rowId === currentTarget.rowId &&
        other.field === currentTarget.field &&
        other.bannerIndex === currentTarget.bannerIndex
      )
  );
}

async function main() {
  loadEnvLocal();

  const args = process.argv.slice(2);
  const applyMode = args.includes("--apply");
  const modeLabel = applyMode ? "APPLY (alterações reais)" : "DRY-RUN (simulação)";

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    console.error(
      "Erro: defina NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY em .env.local ou no ambiente."
    );
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  console.log(`\n=== Otimizador de Imagens WebP — Modo: ${modeLabel} ===\n`);

  const [productsRes, settingsRes] = await Promise.all([
    supabase.from("products").select("id, name, image_url"),
    supabase
      .from("store_settings")
      .select("id, name, logo_url, banner_url, favicon_url, theme_json"),
  ]);

  if (productsRes.error) throw productsRes.error;
  if (settingsRes.error) throw settingsRes.error;

  const targets: ImageTarget[] = [];

  for (const prod of productsRes.data ?? []) {
    if (typeof prod.image_url === "string" && prod.image_url.trim()) {
      targets.push({
        source: `Produto: ${prod.name}`,
        table: "products",
        rowId: String(prod.id),
        field: "image_url",
        url: prod.image_url.trim(),
        presetKey: "PRODUCT",
      });
    }
  }

  for (const setting of settingsRes.data ?? []) {
    if (typeof setting.logo_url === "string" && setting.logo_url.trim()) {
      targets.push({
        source: `Loja (${setting.name}) — logo`,
        table: "store_settings",
        rowId: String(setting.id),
        field: "logo_url",
        url: setting.logo_url.trim(),
        presetKey: "LOGO",
      });
    }
    if (typeof setting.banner_url === "string" && setting.banner_url.trim()) {
      targets.push({
        source: `Loja (${setting.name}) — banner`,
        table: "store_settings",
        rowId: String(setting.id),
        field: "banner_url",
        url: setting.banner_url.trim(),
        presetKey: "BANNER",
      });
    }
    if (typeof setting.favicon_url === "string" && setting.favicon_url.trim()) {
      targets.push({
        source: `Loja (${setting.name}) — favicon`,
        table: "store_settings",
        rowId: String(setting.id),
        field: "favicon_url",
        url: setting.favicon_url.trim(),
        presetKey: "FAVICON",
      });
    }
    const theme = setting.theme_json as
      | { promo_banners?: Array<{ image_url?: string; url?: string }> }
      | null
      | undefined;
    if (Array.isArray(theme?.promo_banners)) {
      theme.promo_banners.forEach((banner, idx) => {
        const candidateUrl = banner?.image_url ?? banner?.url;
        if (typeof candidateUrl === "string" && candidateUrl.trim()) {
          targets.push({
            source: `Loja (${setting.name}) — promo_banner[${idx}]`,
            table: "store_settings",
            rowId: String(setting.id),
            field: banner?.image_url ? "theme_json.promo_banners.image_url" : "theme_json.promo_banners.url",
            bannerIndex: idx,
            url: candidateUrl.trim(),
            presetKey: "BANNER",
          });
        }
      });
    }
  }

  let convertedCount = 0;
  let skippedCount = 0;
  let errorCount = 0;
  let totalOriginalBytes = 0;
  let totalNewBytes = 0;

  const summaryRows: Array<{
    item: string;
    status: string;
    before: string;
    after: string;
    saved: string;
  }> = [];

  for (const target of targets) {
    const preCheck = shouldOptimizeExistingImage({
      url: target.url,
      supabaseUrl,
      bucket: STORAGE_BUCKET,
    });

    if (!preCheck.objectPath) {
      skippedCount += 1;
      continue;
    }

    if (!preCheck.eligible) {
      skippedCount += 1;
      summaryRows.push({
        item: target.source,
        status: `PULADO (${preCheck.reason})`,
        before: "-",
        after: "-",
        saved: "-",
      });
      continue;
    }

    try {
      const downloadRes = await supabase.storage
        .from(STORAGE_BUCKET)
        .download(preCheck.objectPath);

      if (downloadRes.error || !downloadRes.data) {
        errorCount += 1;
        summaryRows.push({
          item: target.source,
          status: `ERRO download`,
          before: "-",
          after: "-",
          saved: "-",
        });
        console.error(
          `[erro] Falha ao baixar ${preCheck.objectPath}:`,
          downloadRes.error?.message
        );
        continue;
      }

      const originalArrayBuffer = await downloadRes.data.arrayBuffer();
      const originalBuffer = Buffer.from(originalArrayBuffer);
      const mimeType = downloadRes.data.type || null;

      const sizeCheck = shouldOptimizeExistingImage({
        url: target.url,
        contentType: mimeType,
        sizeBytes: originalBuffer.byteLength,
        supabaseUrl,
        bucket: STORAGE_BUCKET,
      });

      if (!sizeCheck.eligible) {
        skippedCount += 1;
        summaryRows.push({
          item: target.source,
          status: `PULADO (${sizeCheck.reason})`,
          before: formatKB(originalBuffer.byteLength),
          after: formatKB(originalBuffer.byteLength),
          saved: "0 KB",
        });
        continue;
      }

      const webpBuffer = await convertBufferToWebp(
        originalBuffer,
        target.presetKey
      );
      const savedBytes = originalBuffer.byteLength - webpBuffer.byteLength;

      totalOriginalBytes += originalBuffer.byteLength;
      totalNewBytes += webpBuffer.byteLength;

      if (!applyMode) {
        convertedCount += 1;
        summaryRows.push({
          item: target.source,
          status: "ELEGÍVEL (dry-run)",
          before: formatKB(originalBuffer.byteLength),
          after: formatKB(webpBuffer.byteLength),
          saved: formatKB(Math.max(0, savedBytes)),
        });
        continue;
      }

      const preset = IMAGE_UPLOAD_PRESETS[target.presetKey];
      const newPath = `${preset.folder}/${Date.now()}-${crypto
        .randomUUID()
        .slice(0, 8)}.webp`;

      const uploadRes = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(newPath, webpBuffer, {
          contentType: "image/webp",
          cacheControl: STORAGE_CACHE_CONTROL,
          upsert: false,
        });

      if (uploadRes.error) {
        errorCount += 1;
        console.error(
          `[erro] Falha no upload de ${newPath}:`,
          uploadRes.error.message
        );
        continue;
      }

      const { data: pubData } = supabase.storage
        .from(STORAGE_BUCKET)
        .getPublicUrl(newPath);
      const newPublicUrl = pubData.publicUrl;

      let dbUpdateError: { message: string } | null = null;

      if (target.table === "products") {
        const res = await supabase
          .from("products")
          .update({ image_url: newPublicUrl })
          .eq("id", target.rowId);
        dbUpdateError = res.error;
      } else if (
        target.field === "logo_url" ||
        target.field === "banner_url" ||
        target.field === "favicon_url"
      ) {
        const res = await supabase
          .from("store_settings")
          .update({ [target.field]: newPublicUrl })
          .eq("id", target.rowId);
        dbUpdateError = res.error;
      } else if (target.bannerIndex !== undefined) {
        const currentSetting = (settingsRes.data ?? []).find(
          (s) => String(s.id) === target.rowId
        );
        const nextTheme = structuredClone(
          (currentSetting?.theme_json ?? {}) as {
            promo_banners?: Array<Record<string, unknown>>;
          }
        );
        const key = target.field.endsWith(".image_url") ? "image_url" : "url";
        if (nextTheme.promo_banners?.[target.bannerIndex]) {
          nextTheme.promo_banners[target.bannerIndex]![key] = newPublicUrl;
        }
        const res = await supabase
          .from("store_settings")
          .update({ theme_json: nextTheme })
          .eq("id", target.rowId);
        dbUpdateError = res.error;
      }

      if (dbUpdateError) {
        errorCount += 1;
        console.error(
          `[erro] Falha ao atualizar banco para ${target.source}:`,
          dbUpdateError.message
        );
        await supabase.storage.from(STORAGE_BUCKET).remove([newPath]);
        continue;
      }

      const stillUsed = isUrlReferencedElsewhere(target.url, targets, target);
      if (!stillUsed) {
        await supabase.storage
          .from(STORAGE_BUCKET)
          .remove([preCheck.objectPath]);
      }
      target.url = newPublicUrl;

      convertedCount += 1;
      summaryRows.push({
        item: target.source,
        status: "CONVERTIDA",
        before: formatKB(originalBuffer.byteLength),
        after: formatKB(webpBuffer.byteLength),
        saved: formatKB(Math.max(0, savedBytes)),
      });
    } catch (err) {
      errorCount += 1;
      console.error(`[erro] Exceção em ${target.source}:`, err);
    }
  }

  if (summaryRows.length > 0) {
    console.table(summaryRows);
  } else {
    console.log("Nenhuma imagem do Supabase Storage encontrada para analisar.");
  }

  const savedTotal = Math.max(0, totalOriginalBytes - totalNewBytes);
  console.log("\n=== Resumo Final ===");
  console.log(`Modo: ${modeLabel}`);
  console.log(`Imagens encontradas (no banco): ${targets.length}`);
  console.log(
    `${applyMode ? "Convertidas" : "Elegíveis"}: ${convertedCount}`
  );
  console.log(`Puladas: ${skippedCount}`);
  console.log(`Erros: ${errorCount}`);
  console.log(`Tamanho original analisado: ${formatMB(totalOriginalBytes)}`);
  console.log(`Tamanho pós-WebP: ${formatMB(totalNewBytes)}`);
  console.log(`Economia total estimada/real: ${formatMB(savedTotal)}\n`);
}

main().catch((err) => {
  console.error("Falha fatal na execução do script:", err);
  process.exit(1);
});
