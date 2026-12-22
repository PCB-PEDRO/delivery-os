import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { printUrlViaHiddenIframe } from "@/components/admin/silent-iframe-printer";

interface FakeIframe {
  src: string;
  tabIndex: number;
  style: Record<string, string>;
  attributes: Record<string, string>;
  parentNode: { removeChild: (el: FakeIframe) => void } | null;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  contentWindow: {
    location: { pathname: string };
    focus: ReturnType<typeof vi.fn>;
    print: ReturnType<typeof vi.fn>;
    addEventListener: ReturnType<typeof vi.fn>;
    removeEventListener: ReturnType<typeof vi.fn>;
  };
  setAttribute: (k: string, v: string) => void;
}

function setupFakeDom(initialPathname = "/admin/pedidos/123/cupom") {
  const attached: FakeIframe[] = [];
  const listeners = new Map<string, Array<() => void>>();
  const windowOpenSpy = vi.fn();

  const createIframe = (): FakeIframe => {
    const iframe: FakeIframe = {
      src: "",
      tabIndex: 0,
      style: {},
      attributes: {},
      parentNode: null,
      onload: null,
      onerror: null,
      contentWindow: {
        location: { pathname: initialPathname },
        focus: vi.fn(),
        print: vi.fn(),
        addEventListener: vi.fn((event: string, cb: () => void) => {
          const list = listeners.get(event) ?? [];
          list.push(cb);
          listeners.set(event, list);
        }),
        removeEventListener: vi.fn((event: string, cb: () => void) => {
          const list = listeners.get(event) ?? [];
          listeners.set(
            event,
            list.filter((item) => item !== cb)
          );
        }),
      },
      setAttribute(k, v) {
        this.attributes[k] = v;
      },
    };
    return iframe;
  };

  const fakeBody = {
    appendChild(el: FakeIframe) {
      el.parentNode = fakeBody;
      attached.push(el);
    },
    removeChild(el: FakeIframe) {
      const idx = attached.indexOf(el);
      if (idx >= 0) attached.splice(idx, 1);
      el.parentNode = null;
    },
  };

  vi.stubGlobal("window", {
    open: windowOpenSpy,
  });
  vi.stubGlobal("document", {
    createElement: (tag: string) => {
      if (tag !== "iframe") {
        throw new Error(`Unexpected tag: ${tag}`);
      }
      return createIframe();
    },
    body: fakeBody,
  });

  const emitAfterPrint = () => {
    for (const cb of [...(listeners.get("afterprint") ?? [])]) {
      cb();
    }
  };

  return { attached, windowOpenSpy, emitAfterPrint };
}

describe("printUrlViaHiddenIframe", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("prints inside a hidden iframe without calling window.open and removes iframe after afterprint", async () => {
    vi.useFakeTimers();
    const { attached, windowOpenSpy, emitAfterPrint } = setupFakeDom(
      "/admin/pedidos/abc/cupom"
    );

    const promise = printUrlViaHiddenIframe(
      "/admin/pedidos/abc/cupom?type=kitchen",
      { renderDelayMs: 50, timeoutMs: 3000 }
    );

    expect(attached).toHaveLength(1);
    const iframe = attached[0]!;
    expect(iframe.src).toBe("/admin/pedidos/abc/cupom?type=kitchen");
    expect(iframe.attributes["aria-hidden"]).toBe("true");
    expect(iframe.style.opacity).toBe("0");
    expect(iframe.style.width).toBe("0");
    expect(iframe.style.height).toBe("0");

    iframe.onload?.();
    await vi.advanceTimersByTimeAsync(60);

    expect(iframe.contentWindow.focus).toHaveBeenCalledTimes(1);
    expect(iframe.contentWindow.print).toHaveBeenCalledTimes(1);
    expect(windowOpenSpy).not.toHaveBeenCalled();

    emitAfterPrint();
    const result = await promise;
    expect(result).toEqual({ ok: true });
    expect(attached).toHaveLength(0);
    expect(windowOpenSpy).not.toHaveBeenCalled();
  });

  it("returns { ok: false } and removes iframe on load error without calling window.open", async () => {
    const { attached, windowOpenSpy } = setupFakeDom();

    const promise = printUrlViaHiddenIframe("/admin/pedidos/abc/cupom");
    expect(attached).toHaveLength(1);

    attached[0]!.onerror?.();
    const result = await promise;

    expect(result.ok).toBe(false);
    expect(attached).toHaveLength(0);
    expect(windowOpenSpy).not.toHaveBeenCalled();
  });

  it("detects auth redirect to /admin/login inside iframe and cleans up without calling window.open", async () => {
    vi.useFakeTimers();
    const { attached, windowOpenSpy } = setupFakeDom("/admin/login");

    const promise = printUrlViaHiddenIframe("/admin/pedidos/abc/cupom", {
      renderDelayMs: 20,
    });
    const iframe = attached[0]!;
    iframe.onload?.();
    await vi.advanceTimersByTimeAsync(30);

    const result = await promise;
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("Sessão expirada");
    }
    expect(iframe.contentWindow.print).not.toHaveBeenCalled();
    expect(attached).toHaveLength(0);
    expect(windowOpenSpy).not.toHaveBeenCalled();
  });
});

describe("Static audit: no window.open or target=_blank for thermal receipts", () => {
  const rootDir = process.cwd();

  it("ensures all receipt printers use hidden iframe and never open new tabs", () => {
    const filesToCheck = [
      "src/components/admin/silent-iframe-printer.ts",
      "src/components/admin/kds-board.tsx",
      "src/components/admin/settle-payment-modal.tsx",
      "src/components/admin/cash-register-manager.tsx",
    ];

    for (const relPath of filesToCheck) {
      const content = fs.readFileSync(path.join(rootDir, relPath), "utf8");
      expect(content, `${relPath} must not call window.open`).not.toMatch(
        /window\.open\s*\(/
      );
      expect(
        content,
        `${relPath} must not use target="_blank" for receipt links`
      ).not.toMatch(/href=\{[^}]*(cupom|buildReceiptUrl)[^}]*\}[\s\S]{0,120}target="_blank"/);
    }
  });

  it("sets X-Frame-Options: SAMEORIGIN and CSP frame-ancestors 'self' in next.config.ts", () => {
    const configContent = fs.readFileSync(
      path.join(rootDir, "next.config.ts"),
      "utf8"
    );
    expect(configContent).toContain('"X-Frame-Options", value: "SAMEORIGIN"');
    expect(configContent).toContain("frame-ancestors 'self'");
  });

  it("checks window.self === window.top && window.opener on receipt pages", () => {
    for (const relPath of [
      "src/components/admin/thermal-receipt.tsx",
      "src/components/admin/cash-closing-receipt.tsx",
    ]) {
      const content = fs.readFileSync(path.join(rootDir, relPath), "utf8");
      expect(content).toContain("window.self === window.top");
      expect(content).toContain("window.opener");
    }
  });
});
