"use client";

import * as React from "react";
import { Check, Copy, Download, ExternalLink, Printer, QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheetModal } from "@/components/ui/modal-sheet";
import { generateQrMatrix, renderQrSvgString } from "@/lib/utils/qrcode";
import { escapeHtml } from "@/lib/utils/security";

interface MenuQrModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function MenuQrModal({ open, onOpenChange }: MenuQrModalProps) {
  const [menuUrl, setMenuUrl] = React.useState("");
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    if (!open || typeof window === "undefined") return;
    setMenuUrl(`${window.location.origin}/cardapio`);
  }, [open]);

  const qrMatrix = React.useMemo(
    () => (menuUrl ? generateQrMatrix(menuUrl) : null),
    [menuUrl]
  );

  const handleCopyLink = async () => {
    if (!menuUrl) return;
    try {
      await navigator.clipboard.writeText(menuUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDownloadPng = () => {
    if (!qrMatrix || typeof document === "undefined") return;
    const size = qrMatrix.length;
    const margin = 4;
    const scale = 12;
    const canvasSize = (size + margin * 2) * scale;
    const canvas = document.createElement("canvas");
    canvas.width = canvasSize;
    canvas.height = canvasSize + 56;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = "#111827";
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (qrMatrix[r][c]) {
          ctx.fillRect(
            (c + margin) * scale,
            (r + margin) * scale,
            scale,
            scale
          );
        }
      }
    }

    ctx.font = "bold 18px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("CARDÁPIO DIGITAL", canvas.width / 2, canvasSize + 20);
    ctx.font = "13px sans-serif";
    ctx.fillStyle = "#4b5563";
    ctx.fillText(
      "Aponte a câmera do celular para visualizar",
      canvas.width / 2,
      canvasSize + 42
    );

    const pngUrl = canvas.toDataURL("image/png");
    const link = document.createElement("a");
    link.href = pngUrl;
    link.download = "cardapio-qrcode.png";
    link.click();
  };

  const handlePrintPoster = () => {
    if (!menuUrl || typeof window === "undefined") return;
    const svgMarkup = renderQrSvgString(menuUrl, { size: 320, margin: 2 });
    const safeUrl = escapeHtml(menuUrl);
    const popup = window.open("", "_blank", "width=520,height=720");
    if (!popup) return;

    popup.document.open();
    popup.document.write(`<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Placa QR Code — Cardápio Digital</title>
  <style>
    @page { margin: 16mm; }
    body {
      font-family: system-ui, -apple-system, sans-serif;
      display: flex;
      min-height: 90vh;
      align-items: center;
      justify-content: center;
      margin: 0;
      color: #111827;
      background: #ffffff;
    }
    .card {
      border: 3px solid #111827;
      border-radius: 20px;
      padding: 32px 28px;
      text-align: center;
      max-width: 380px;
      width: 100%;
    }
    h1 { margin: 0 0 8px; font-size: 24px; font-weight: 800; letter-spacing: -0.02em; }
    p { margin: 0 0 20px; font-size: 14px; color: #374151; }
    .qr { display: flex; justify-content: center; margin: 16px 0; }
    .url { margin-top: 14px; font-size: 12px; font-family: monospace; color: #4b5563; word-break: break-all; }
  </style>
</head>
<body>
  <div class="card">
    <h1>CARDÁPIO DIGITAL</h1>
    <p>Aponte a câmera do seu celular para o QR Code abaixo e confira nossos itens e preços.</p>
    <div class="qr">${svgMarkup}</div>
    <div class="url">${safeUrl}</div>
  </div>
  <script>
    window.addEventListener("load", function () {
      setTimeout(function () { window.print(); }, 180);
    });
  </script>
</body>
</html>`);
    popup.document.close();
  };

  return (
    <BottomSheetModal
      open={open}
      onOpenChange={onOpenChange}
      title="QR Code do Cardápio"
    >
      <div className="max-h-[85dvh] space-y-4 overflow-y-auto p-5">
        <div className="flex items-center gap-2.5 pr-8">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-zinc-900 text-white">
            <QrCode className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-base font-bold text-gray-900">
              QR Code do Cardápio Digital
            </h3>
            <p className="text-xs text-gray-500">
              Visualização rápida para mesas e balcão (somente leitura).
            </p>
          </div>
        </div>

        <div className="flex flex-col items-center rounded-xl border border-black/10 bg-gray-50 p-5">
          {qrMatrix ? (
            <div className="rounded-xl border border-black/10 bg-white p-3 shadow-xs">
              <svg
                viewBox={`0 0 ${qrMatrix.length + 4} ${qrMatrix.length + 4}`}
                className="h-52 w-52"
                shapeRendering="crispEdges"
                aria-label="QR Code para /cardapio"
              >
                <rect
                  width={qrMatrix.length + 4}
                  height={qrMatrix.length + 4}
                  fill="#ffffff"
                />
                <g fill="#111827">
                  {qrMatrix.map((row, r) =>
                    row.map((dark, c) =>
                      dark ? (
                        <rect
                          key={`${r}-${c}`}
                          x={c + 2}
                          y={r + 2}
                          width={1}
                          height={1}
                        />
                      ) : null
                    )
                  )}
                </g>
              </svg>
            </div>
          ) : null}

          <p className="mt-3 break-all text-center font-mono text-xs text-gray-600">
            {menuUrl}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <Button
            type="button"
            variant="outline"
            onClick={handleCopyLink}
            className="min-h-[42px] text-xs"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                Copiado!
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copiar Link
              </>
            )}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={handleDownloadPng}
            className="min-h-[42px] text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            Baixar Imagem
          </Button>
          <Button
            type="button"
            onClick={handlePrintPoster}
            className="min-h-[42px] bg-zinc-900 text-xs text-white hover:bg-zinc-800"
          >
            <Printer className="h-3.5 w-3.5" />
            Imprimir Placa QR
          </Button>
        </div>

        <div className="text-center">
          <a
            href="/cardapio"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:underline"
          >
            Abrir /cardapio em nova aba
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </BottomSheetModal>
  );
}
