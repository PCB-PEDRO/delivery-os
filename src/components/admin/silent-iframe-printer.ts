"use client";

export type SilentPrintResult =
  | { ok: true }
  | { ok: false; error: string };

/**
 * Loads a thermal receipt URL inside a hidden same-origin iframe, waits for render,
 * triggers `contentWindow.print()`, and cleans up on `afterprint` (or timeout fallback)
 * so sequential jobs never overlap or open orphan Chrome tabs under `--kiosk-printing`.
 * Never falls back to `window.open`.
 */
export function printUrlViaHiddenIframe(
  url: string,
  options?: {
    timeoutMs?: number;
    loadTimeoutMs?: number;
    renderDelayMs?: number;
  }
): Promise<SilentPrintResult> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.resolve({ ok: true });
  }

  const timeoutMs = options?.timeoutMs ?? 3000;
  const loadTimeoutMs = options?.loadTimeoutMs ?? 8000;
  const renderDelayMs = options?.renderDelayMs ?? 220;

  return new Promise<SilentPrintResult>((resolve) => {
    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.tabIndex = -1;
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.style.opacity = "0";
    iframe.style.pointerEvents = "none";

    let settled = false;
    let loadFailTimer: ReturnType<typeof setTimeout> | null = null;
    let afterPrintTimer: ReturnType<typeof setTimeout> | null = null;
    let renderTimer: ReturnType<typeof setTimeout> | null = null;

    const finalize = (result: SilentPrintResult) => {
      if (settled) return;
      settled = true;
      if (loadFailTimer) clearTimeout(loadFailTimer);
      if (afterPrintTimer) clearTimeout(afterPrintTimer);
      if (renderTimer) clearTimeout(renderTimer);
      try {
        iframe.contentWindow?.removeEventListener("afterprint", handleAfterPrint);
      } catch {
        // Ignore cross-origin or detached iframe errors
      }
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
      resolve(result);
    };

    const handleAfterPrint = () => {
      finalize({ ok: true });
    };

    loadFailTimer = setTimeout(() => {
      finalize({
        ok: false,
        error: "Tempo esgotado ao carregar o cupom para impressão.",
      });
    }, loadTimeoutMs);

    iframe.onload = () => {
      if (loadFailTimer) {
        clearTimeout(loadFailTimer);
        loadFailTimer = null;
      }

      renderTimer = setTimeout(() => {
        try {
          const win = iframe.contentWindow;
          if (!win) {
            finalize({
              ok: false,
              error: "Não foi possível acessar o cupom carregado.",
            });
            return;
          }

          // Detect unexpected auth redirect (e.g. session expired inside iframe)
          let currentPath = "";
          try {
            currentPath = win.location?.pathname ?? "";
          } catch {
            finalize({
              ok: false,
              error: "Acesso bloqueado ao conteúdo do cupom no iframe.",
            });
            return;
          }

          if (currentPath.includes("/login")) {
            finalize({
              ok: false,
              error: "Sessão expirada. Faça login novamente para imprimir.",
            });
            return;
          }

          win.addEventListener("afterprint", handleAfterPrint, { once: true });
          afterPrintTimer = setTimeout(() => finalize({ ok: true }), timeoutMs);
          win.focus();
          win.print();
        } catch {
          finalize({
            ok: false,
            error: "Falha ao acionar a impressora no navegador.",
          });
        }
      }, renderDelayMs);
    };

    iframe.onerror = () => {
      finalize({
        ok: false,
        error: "Falha ao carregar o cupom para impressão.",
      });
    };

    iframe.src = url;
    document.body.appendChild(iframe);
  });
}
