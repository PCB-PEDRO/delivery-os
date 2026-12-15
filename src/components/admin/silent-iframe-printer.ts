"use client";

/**
 * Loads a thermal receipt URL inside a hidden same-origin iframe, waits for render,
 * triggers `contentWindow.print()`, and cleans up on `afterprint` (or timeout fallback)
 * so sequential jobs never overlap or get blocked by popup blockers under Chrome `--kiosk-printing`.
 */
export function printUrlViaHiddenIframe(
  url: string,
  options?: { timeoutMs?: number; renderDelayMs?: number }
): Promise<void> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.resolve();
  }

  const timeoutMs = options?.timeoutMs ?? 2500;
  const renderDelayMs = options?.renderDelayMs ?? 220;

  return new Promise<void>((resolve) => {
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

    const cleanup = () => {
      if (settled) return;
      settled = true;
      if (loadFailTimer) clearTimeout(loadFailTimer);
      if (afterPrintTimer) clearTimeout(afterPrintTimer);
      if (renderTimer) clearTimeout(renderTimer);
      try {
        iframe.contentWindow?.removeEventListener("afterprint", cleanup);
      } catch {
        // Ignore cross-origin or detached iframe errors
      }
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
      resolve();
    };

    loadFailTimer = setTimeout(cleanup, timeoutMs + 5000);

    iframe.onload = () => {
      if (loadFailTimer) {
        clearTimeout(loadFailTimer);
        loadFailTimer = null;
      }
      renderTimer = setTimeout(() => {
        try {
          const win = iframe.contentWindow;
          if (!win) {
            cleanup();
            return;
          }
          win.addEventListener("afterprint", cleanup, { once: true });
          afterPrintTimer = setTimeout(cleanup, timeoutMs);
          win.focus();
          win.print();
        } catch {
          cleanup();
        }
      }, renderDelayMs);
    };

    iframe.onerror = () => {
      cleanup();
    };

    iframe.src = url;
    document.body.appendChild(iframe);
  });
}
