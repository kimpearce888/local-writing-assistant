// @vitest-environment jsdom
/**
 * Regression suite for the Reset-settings race (found by the 2026-11-29
 * full human pass, bug #2 of 5).
 *
 * The failure in a real Chrome trace: the user edits a control, then
 * clicks Reset. Clicking blurs the edited control, the browser fires its
 * `change` event, and that saveFromUI write raced PAST resetSettings()'s
 * defaults write — silently resurrecting the pre-reset values. The fix
 * arms `resetInProgress` on the Reset button's mousedown+focus (both
 * deterministically precede the blur→change) and re-checks after every
 * await inside saveFromUI.
 *
 * This suite drives the REAL options page module (options/index.ts,
 * unmodified) in jsdom with a chrome.storage stub and replays the exact
 * interleaving: focus Reset → blur the edited control (change fires) →
 * click Reset. The pre-fix code loses the defaults; the shipped code
 * must keep them.
 */
import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";

const store: Record<string, unknown> = {};

const optionsHtml = () =>
  fs.readFileSync(
    path.join(__dirname, "..", "extension", "options.html"),
    "utf8",
  );

beforeAll(async () => {
  (globalThis as any).chrome = {
    runtime: {
      onMessage: { addListener: () => {} },
      sendMessage: async () => ({ ok: false }),
      getURL: (p: string) => `chrome-extension://test/${p}`,
    },
    storage: {
      local: {
        get: async (keys: unknown) => {
          if (typeof keys === "string") return { [keys]: store[keys] };
          if (Array.isArray(keys)) {
            const out: Record<string, unknown> = {};
            for (const k of keys) out[k as string] = store[k as string];
            return out;
          }
          return { ...store };
        },
        set: async (obj: Record<string, unknown>) => {
          Object.assign(store, obj);
        },
        remove: async (keys: string | string[]) => {
          for (const k of Array.isArray(keys) ? keys : [keys]) delete store[k];
        },
      },
    },
  };
});

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
  document.body.innerHTML = optionsHtml();
  vi.resetModules();
});

async function bootOptions(): Promise<void> {
  await import("../extension/src/options/index");
}

/** Real blur→change sequence the browser fires when Reset steals focus. */
function blurAndFireChange(el: HTMLInputElement): void {
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("options page — Reset settings race regression", () => {
  it("reset restores defaults even when an edited control's change fires during the reset", async () => {
    await bootOptions();

    // 1. User un-checks "Enable writing assistant" (persisted edit).
    const enabled = document.getElementById("enabled") as HTMLInputElement;
    enabled.checked = false;
    blurAndFireChange(enabled);
    await new Promise((r) => setTimeout(r, 0));
    const stored = (store["settings"] as Record<string, unknown>) ?? {};
    expect(stored.enabled).toBe(false);

    // 2. User clicks Reset: mousedown (arms the guard) → blur/change from
    //    the edited control → click → defaults written.
    const resetBtn = document.getElementById("resetSettings") as HTMLElement;
    resetBtn.dispatchEvent(new Event("mousedown"));
    blurAndFireChange(enabled); // the race: change lands during reset
    resetBtn.dispatchEvent(new Event("focus"));
    resetBtn.click();
    // Let the async click handler + the racing change handler settle.
    await new Promise((r) => setTimeout(r, 25));

    // 3. The defaults must win — the racing edit must NOT resurrect.
    const after = (store["settings"] as Record<string, unknown>) ?? {};
    expect(after.enabled).toBe(true);
    expect(
      (document.getElementById("enabled") as HTMLInputElement).checked,
    ).toBe(true);
  });

  it("blur→change alone (without Reset) still persists the edit", async () => {
    await bootOptions();
    const enabled = document.getElementById("enabled") as HTMLInputElement;
    enabled.checked = false;
    blurAndFireChange(enabled);
    await new Promise((r) => setTimeout(r, 0));
    const stored = (store["settings"] as Record<string, unknown>) ?? {};
    expect(stored.enabled).toBe(false);
  });

  it("second reset keeps defaults (repeat clicks stay clean)", async () => {
    await bootOptions();
    const resetBtn = document.getElementById("resetSettings") as HTMLElement;
    const enabled = document.getElementById("enabled") as HTMLInputElement;
    for (let round = 0; round < 2; round++) {
      enabled.checked = false;
      blurAndFireChange(enabled);
      await new Promise((r) => setTimeout(r, 0));
      resetBtn.dispatchEvent(new Event("mousedown"));
      resetBtn.click();
      await new Promise((r) => setTimeout(r, 25));
      expect(
        (store["settings"] as Record<string, unknown>).enabled,
      ).toBe(true);
    }
  });
});
