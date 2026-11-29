/**
 * Storage CRUD contract — the persistence layer every surface shares.
 *
 * Until this suite existed, ~30 exported functions in shared/storage.ts
 * (dictionary, snippets, pending snippet, site exclusions, ignored
 * words/suggestions, diagnostics, per-host pause) had NO unit coverage:
 * they were only exercised indirectly through UI-level E2E and the
 * human-pass browser session. This suite pins the exact contract those
 * surfaces depend on, running the REAL storage.ts unmodified against a
 * chrome.storage.local stub (same pattern as options-humanize.test.ts).
 *
 * Contract highlights under test:
 *  - defaults on an empty store;
 *  - normalization rules (trim, lowercase, dedupe) that the UI relies on;
 *  - consume-once semantics of the pending-snippet handoff;
 *  - defensive re-validation of snippets on read (garbage in storage can
 *    never poison the matcher);
 *  - the caps that keep storage bounded (snippets maxCount, ignored
 *    suggestions, diagnostics);
 *  - per-host pause keys (the documented "paused:<host>" vocabulary that
 *    the popup, the widget and the E2E suite all depend on).
 */
import { describe, it, expect, beforeAll, beforeEach } from "vitest";

const store: Record<string, unknown> = {};

let storage: typeof import("../extension/src/shared/storage");

beforeAll(async () => {
  (globalThis as any).chrome = {
    storage: {
      local: {
        get: async (keys: unknown) => {
          if (keys === null || keys === undefined) return { ...store };
          if (typeof keys === "string") return { [keys]: store[keys] };
          if (Array.isArray(keys)) {
            const out: Record<string, unknown> = {};
            for (const k of keys) out[k as string] = store[k as string];
            return out;
          }
          const out: Record<string, unknown> = {};
          for (const k of Object.keys(keys as object)) {
            out[k] = store[k] ?? (keys as Record<string, unknown>)[k];
          }
          return out;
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
  storage = await import("../extension/src/shared/storage");
});

beforeEach(async () => {
  for (const k of Object.keys(store)) delete store[k];
});

describe("settings — defaults, save round-trip, reset", () => {
  it("returns defaults on an empty store", async () => {
    const s = await storage.getSettings();
    expect(typeof s.enabled).toBe("boolean");
    expect(s.enabled).toBe(true);
    expect(typeof s.lmStudioUrl).toBe("string");
  });

  it("saveSettings round-trips a partial update", async () => {
    const s = await storage.saveSettings({ enabled: false });
    expect(s.enabled).toBe(false);
    const again = await storage.getSettings();
    expect(again.enabled).toBe(false);
  });

  it("saveSettings drops unknown keys (no garbage persisted)", async () => {
    const s = await storage.saveSettings({
      enabled: false,
      totallyUnknownField: "evil",
    } as never);
    expect(s.enabled).toBe(false);
    expect((s as unknown as Record<string, unknown>).totallyUnknownField).toBeUndefined();
    const raw = store["settings"] as Record<string, unknown>;
    expect(raw.totallyUnknownField).toBeUndefined();
  });

  it("saveSettings coerces hostile value types instead of persisting them", async () => {
    const s = await storage.saveSettings({
      enabled: "yes" as never,
      temperature: "abc" as never,
      maxTextSize: -999999 as never,
    });
    // enabled is not a boolean → falls back to the previous/default value
    expect(s.enabled).toBe(true);
    // numbers clamp into their UI ranges rather than corrupting runtime
    expect(s.maxTextSize).toBeGreaterThanOrEqual(100);
  });

  it("resetSettings restores the defaults after a custom save", async () => {
    await storage.saveSettings({ enabled: false });
    const after = await storage.resetSettings();
    expect(after.enabled).toBe(true);
    expect((await storage.getSettings()).enabled).toBe(true);
  });
});

describe("custom dictionary", () => {
  it("is empty by default", async () => {
    expect(await storage.getDictionary()).toEqual([]);
  });

  it("adds words trimmed, deduped", async () => {
    await storage.addWordToDictionary("  Kerfuffle  ");
    await storage.addWordToDictionary("Kerfuffle");
    expect(await storage.getDictionary()).toEqual(["Kerfuffle"]);
  });

  it("ignores blank words (no-op, current list returned)", async () => {
    await storage.addWordToDictionary("realword");
    const list = await storage.addWordToDictionary("   ");
    expect(list).toEqual(["realword"]);
    expect(await storage.addWordToDictionary("")).toEqual(["realword"]);
  });

  it("removes an exact match only", async () => {
    await storage.addWordToDictionary("alpha");
    await storage.addWordToDictionary("beta");
    expect(await storage.removeWordFromDictionary("alpha")).toEqual(["beta"]);
    // removing a word that is not present leaves the list intact
    expect(await storage.removeWordFromDictionary("nope")).toEqual(["beta"]);
  });

  it("setDictionary trims, dedupes and drops empties; clear empties", async () => {
    const list = await storage.setDictionary([" a ", "a", "", "b"]);
    expect(list).toEqual(["a", "b"]);
    await storage.clearDictionary();
    expect(await storage.getDictionary()).toEqual([]);
  });
});

describe("snippets", () => {
  it("is empty by default", async () => {
    expect(await storage.getSnippets()).toEqual([]);
  });

  it("addSnippet creates an entry with generated id and createdAt", async () => {
    const res = await storage.addSnippet(";sig", "Best regards, Alex");
    expect(res.ok).toBe(true);
    expect(res.snippets).toHaveLength(1);
    expect(res.snippets[0].id).toBeTruthy();
    expect(typeof res.snippets[0].createdAt).toBe("number");
    expect(res.snippets[0].content).toBe("Best regards, Alex");
  });

  it("addSnippet rejects an invalid shortcut without touching the list", async () => {
    const before = (await storage.addSnippet(";ok", "fine")).snippets;
    const bad = await storage.addSnippet("", "no shortcut");
    expect(bad.ok).toBe(false);
    expect(bad.snippets).toEqual(before);
  });

  it("re-adding the same shortcut updates the entry instead of duplicating", async () => {
    await storage.addSnippet(";sig", "v1");
    const res = await storage.addSnippet(";sig", "v2");
    expect(res.ok).toBe(true);
    expect(res.snippets).toHaveLength(1);
    expect(res.snippets[0].content).toBe("v2");
  });

  it("caps the list at SNIPPET_LIMITS.maxCount (101st add fails cleanly)", async () => {
    for (let i = 0; i < 100; i++) {
      const res = await storage.addSnippet(`;k${i}`, `text ${i}`);
      expect(res.ok).toBe(true);
    }
    const overflow = await storage.addSnippet(";overflow", "nope");
    expect(overflow.ok).toBe(false);
    expect(overflow.snippets).toHaveLength(100);
  });

  it("removeSnippet deletes by id", async () => {
    const res = await storage.addSnippet(";bye", "gone soon");
    const id = res.snippets[0].id;
    const next = await storage.removeSnippet(id);
    expect(next).toHaveLength(0);
  });

  it("clearSnippets empties the store", async () => {
    await storage.addSnippet(";a", "x");
    await storage.clearSnippets();
    expect(await storage.getSnippets()).toEqual([]);
  });

  it("defensively re-validates on read — garbage in storage never reaches the matcher", async () => {
    store["snippets"] = [
      "junk string",
      null,
      42,
      { shortcut: ";ok", content: "valid one" },
      { shortcut: 123, content: "bad shortcut type" },
      {},
    ];
    const list = await storage.getSnippets();
    expect(list).toHaveLength(1);
    expect(list[0].content).toBe("valid one");
  });

  it("caps the list on read even if the stored array is oversized", async () => {
    const raw = Array.from({ length: 105 }, (_, i) => ({
      id: `id-${i}`,
      shortcut: `;r${i}`,
      content: `raw ${i}`,
      createdAt: Date.now(),
    }));
    store["snippets"] = raw;
    expect((await storage.getSnippets()).length).toBeLessThanOrEqual(100);
  });

  it("pending snippet is consume-once", async () => {
    await storage.setPendingSnippet("selected text");
    expect(await storage.takePendingSnippet()).toBe("selected text");
    expect(await storage.takePendingSnippet()).toBeNull();
  });

  it("pending snippet with empty text yields null", async () => {
    await storage.setPendingSnippet("   ");
    expect(await storage.takePendingSnippet()).toBeNull();
  });

  it("pending snippet text is clamped to the schema content limit", async () => {
    await storage.setPendingSnippet("x".repeat(10_000));
    const taken = await storage.takePendingSnippet();
    expect(taken!.length).toBeLessThanOrEqual(5000);
  });
});

describe("site exclusions", () => {
  it("add normalizes host case/whitespace and dedupes", async () => {
    await storage.addSiteExclusion("  Example.COM  ");
    await storage.addSiteExclusion("example.com");
    expect(await storage.getSiteExclusions()).toEqual(["example.com"]);
  });

  it("isSiteExcluded is case-insensitive", async () => {
    await storage.addSiteExclusion("example.com");
    expect(await storage.isSiteExcluded("Example.com")).toBe(true);
    expect(await storage.isSiteExcluded("other.com")).toBe(false);
  });

  it("remove deletes the normalized host", async () => {
    await storage.addSiteExclusion("example.com");
    expect(await storage.removeSiteExclusion(" Example.com ")).toEqual([]);
    expect(await storage.isSiteExcluded("example.com")).toBe(false);
  });
});

describe("ignored words", () => {
  it("ignoreWord lowercases, trims, dedupes; blank is a no-op", async () => {
    await storage.ignoreWord("  Foo  ");
    await storage.ignoreWord("foo");
    expect(await storage.getIgnoredWords()).toEqual(["foo"]);
    const list = await storage.ignoreWord("  ");
    expect(list).toEqual(["foo"]);
  });
});

describe("ignored suggestions", () => {
  it("records original + category + timestamp", async () => {
    await storage.ignoreSuggestionOnce("teh", "spelling");
    const list = await storage.getIgnoredSuggestions();
    expect(list).toHaveLength(1);
    expect(list[0].original).toBe("teh");
    expect(list[0].category).toBe("spelling");
    expect(typeof list[0].ts).toBe("number");
  });

  it("caps the memory so storage cannot grow unbounded", async () => {
    for (let i = 0; i < 260; i++) {
      await storage.ignoreSuggestionOnce(`w${i}`, "spelling");
    }
    const list = await storage.getIgnoredSuggestions();
    // bounded (well under the 260 inserted) and keeps the most recent
    expect(list.length).toBeLessThanOrEqual(201);
    expect(list[list.length - 1].original).toBe("w259");
    expect(list[0].original).not.toBe("w0");
  });
});

describe("diagnostics", () => {
  it("append stamps ts; clear empties", async () => {
    await storage.appendDiagnostic({ level: "info", code: "T", message: "m" });
    const list = await storage.getDiagnostics();
    expect(list).toHaveLength(1);
    expect(typeof list[0].ts).toBe("number");
    await storage.clearDiagnostics();
    expect(await storage.getDiagnostics()).toEqual([]);
  });

  it("caps at 500 entries", async () => {
    for (let i = 0; i < 520; i++) {
      await storage.appendDiagnostic({ level: "info", code: "C", message: `${i}` });
    }
    const list = await storage.getDiagnostics();
    expect(list.length).toBeLessThanOrEqual(500);
    expect(list[list.length - 1].message).toBe("519");
  });
});

describe("per-host pause (the documented paused:<host> vocabulary)", () => {
  it("setHostPaused(true) → isHostPaused true", async () => {
    await storage.setHostPaused("slack.com", true);
    expect(await storage.isHostPaused("slack.com")).toBe(true);
    expect(store["paused:slack.com"]).toBe(true);
  });

  it("setHostPaused(false) removes the key entirely", async () => {
    await storage.setHostPaused("slack.com", true);
    await storage.setHostPaused("slack.com", false);
    expect(await storage.isHostPaused("slack.com")).toBe(false);
    expect(store["paused:slack.com"]).toBeUndefined();
  });

  it("pause state is case-insensitive on host", async () => {
    await storage.setHostPaused("  GitHub.COM  ", true);
    expect(await storage.isHostPaused("github.com")).toBe(true);
  });

  it("empty host is a no-op", async () => {
    await storage.setHostPaused("", true);
    expect(await storage.isHostPaused("")).toBe(false);
    expect(Object.keys(store).some((k) => k.startsWith("paused:"))).toBe(false);
  });
});

describe("native host name export", () => {
  it("exposes the native-messaging host name the manifests register", () => {
    expect(typeof storage.NATIVE_HOST_NAME).toBe("string");
    expect(storage.NATIVE_HOST_NAME.length).toBeGreaterThan(0);
  });
});
