import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/server-admin";
import {
  STORAGE_BUCKET,
  STORAGE_CACHE_CONTROL,
} from "@/lib/domain/image-optimization";
import { createAdminClient } from "@/lib/supabase/admin";

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

const MAX_BYTES = 5 * 1024 * 1024;

export async function POST(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Envio multipart inválido." },
      { status: 400 }
    );
  }

  const file = formData.get("file");
  const folderRaw = formData.get("folder");
  const folder =
    typeof folderRaw === "string" && /^[a-z0-9-]+$/i.test(folderRaw)
      ? folderRaw
      : "products";

  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Nenhum arquivo enviado." },
      { status: 400 }
    );
  }

  const safeExt = MIME_TO_EXT[file.type];
  if (!safeExt) {
    return NextResponse.json(
      { error: "Formato não suportado. Envie JPG, PNG, WebP ou GIF." },
      { status: 400 }
    );
  }

  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: "A imagem deve ter no máximo 5 MB." },
      { status: 400 }
    );
  }

  const uniqueSuffix =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  const filePath = `${folder}/${Date.now()}-${uniqueSuffix}.${safeExt}`;

  const buffer = new Uint8Array(await file.arrayBuffer());
  const admin = createAdminClient();

  const { error: uploadError } = await admin.storage
    .from(STORAGE_BUCKET)
    .upload(filePath, buffer, {
      contentType: file.type,
      cacheControl: STORAGE_CACHE_CONTROL,
      upsert: false,
    });

  if (uploadError) {
    return NextResponse.json(
      {
        error: `Erro ao enviar imagem para o Storage (${uploadError.message}). Verifique se a migration 0002_storage_menu_images.sql foi executada.`,
      },
      { status: 500 }
    );
  }

  const { data } = admin.storage.from(STORAGE_BUCKET).getPublicUrl(filePath);
  return NextResponse.json({ url: data.publicUrl }, { status: 201 });
}
