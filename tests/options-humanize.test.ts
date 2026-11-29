// @vitest-environment jsdom
/**
 * Options-page contract for the natural-cadence humanizer settings
 * (docs/HUMANIZE-PLAN.md §2 — safe enable/disable surface):
 *
 *  - the shipped options.html really contains the enableHumanize toggle
 *    and the humanizeStrength select with exactly the vocabulary set;
 *  - the wiring script really loads the defaults into them and reads
 *    them back into the settings object (load → gather round-trip);
 *  - a disabled toggle round-trips as disabled (no silent re-enable).
 *
 * The full chrome.* surface the options page touches is stubbed, so the
 * real modules (storage.ts, options/index.ts) run unmodified.
 */
import { describe, it, expect, beforeAll, vi } from "vitest";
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

  document.body.innerHTML = optionsHtml();
  await import("../extension/src/options/index");
});

describe("options page — natural-cadence controls", () => {
  it("ships the toggle and the strength select with the exact vocabulary", () => {
    const checkbox = document.querySelector<HTMLInputElement>("#enableHumanize");
    expect(checkbox).not.toBeNull();
    const select = document.querySelector<HTMLSelectElement>("#humanizeStrength");
    expect(select).not.toBeNull();
    const values = [...select!.options].map((o) => o.value);
    expect(values).toEqual(["light", "balanced", "strong"]);
  });

  it("loads the defaults into the controls (enabled + balanced)", async () => {
    // loadSettingsToUI runs on import; give the async boot one tick.
    await new Promise((r) => setTimeout(r, 0));
    const checkbox = document.querySelector<HTMLInputElement>("#enableHumanize")!;
    const select = document.querySelector<HTMLSelectElement>("#humanizeStrength")!;
    expect(checkbox.checked).toBe(true); // DEFAULT_SETTINGS.enableHumanize
    expect(select.value).toBe("balanced"); // DEFAULT_SETTINGS.humanizeStrength
  });

  it("a user-disabled toggle persists as disabled (no silent re-enable)", async () => {
    // The options page persists on any input/select change event.
    const checkbox = document.querySelector<HTMLInputElement>("#enableHumanize")!;
    const select = document.querySelector<HTMLSelectElement>("#humanizeStrength")!;
    checkbox.checked = false;
    checkbox.dispatchEvent(new Event("change", { bubbles: true }));
    select.value = "strong";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 0));
    const persisted = (store.settings as Record<string, unknown>) ?? {};
    expect(persisted.enableHumanize).toBe(false);
    expect(persisted.humanizeStrength).toBe("strong");
  });

  it("reloading the page reflects the persisted state", async () => {
    // Fresh module instance + fresh DOM = what a browser reload sees.
    vi.resetModules();
    document.body.innerHTML = optionsHtml();
    await import("../extension/src/options/index");
    await new Promise((r) => setTimeout(r, 0));
    const checkbox = document.querySelector<HTMLInputElement>("#enableHumanize")!;
    const select = document.querySelector<HTMLSelectElement>("#humanizeStrength")!;
    expect(checkbox.checked).toBe(false);
    expect(select.value).toBe("strong");
  });
});
