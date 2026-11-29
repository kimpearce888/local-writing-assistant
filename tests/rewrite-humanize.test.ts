/**
 * Integration tests: the natural-cadence pass inside the rewrite path
 * (shared/rewrite.ts). The native host and storage are mocked so the
 * full pipeline is exercised: LLM raw → parseRewriteResponse →
 * maybeHumanize → outcome.
 *
 * Contract under test:
 *  - With the default settings, rewrite and tone results are humanized.
 *  - enableHumanize=false → byte-identical passthrough.
 *  - Analysis operations (main-point/gaps/improvement-ideas) bypass the
 *    pass — their text is never applied to the document.
 *  - The prompt sent to the model carries the natural-cadence block for
 *    Apply-able operations and omits it for analysis ones.
 *  - formality=formal disables contraction folding but keeps the other
 *    passes (frames/phrases still humanize).
 */

import { describe, expect, it, vi, beforeEach } from "vitest";

const rawQueue: string[] = [];
vi.mock("../extension/src/background/native-bridge", () => ({
  sendNative: vi.fn(async () => ({
    ok: true,
    data: { raw: rawQueue.shift() ?? "" },
  })),
}));

const settingsOverrides: Record<string, unknown> = {};
vi.mock("../extension/src/shared/storage", () => ({
  getSettings: async () => ({
    ...DEFAULT_SETTINGS,
    ...settingsOverrides,
  }),
}));

import { runRewrite, runToneTransform } from "../extension/src/background/rewrite";
import { DEFAULT_SETTINGS } from "../extension/src/shared/types";

function rawOf(rewritten: string): string {
  return JSON.stringify({ rewritten, explanation: "" });
}

beforeEach(() => {
  rawQueue.length = 0;
  for (const k of Object.keys(settingsOverrides)) delete settingsOverrides[k];
});

describe("runRewrite → natural-cadence pass", () => {
  it("humanizes the model's rewritten text by default (frame promoted, meaning kept)", async () => {
    rawQueue.push(
      rawOf("It is important to note that we do not ship on Fridays."),
    );
    const out = await runRewrite("placeholder", "improve");
    // The hedge frame is always removed (deterministic); contraction
    // folding is rate-based by design (uniform folding is itself a tell),
    // so the exact verb form is asserted only where deterministic.
    expect(out.rewritten.startsWith("We")).toBe(true);
    expect(out.rewritten).not.toContain("important to note");
    expect(out.rewritten).toContain("ship on Fridays");
  });

  it("tell-phrase density drops deterministically through the full path", async () => {
    rawQueue.push(
      rawOf("We delve into A. We delve into B. We delve into C."),
    );
    const out = await runRewrite("placeholder", "improve");
    expect((out.rewritten.match(/delve into/gi) ?? []).length).toBe(0);
  });

  it("enableHumanize=false → byte-identical passthrough", async () => {
    settingsOverrides.enableHumanize = false;
    const raw = rawOf("It is important to note that we do not ship on Fridays.");
    rawQueue.push(raw);
    const out = await runRewrite("placeholder", "improve");
    expect(out.rewritten).toBe(
      "It is important to note that we do not ship on Fridays.",
    );
  });

  it("analysis operations bypass the pass (never applied to the document)", async () => {
    const analysis = "It is important to note that the structure is solid. Gaps remain.";
    rawQueue.push(rawOf(analysis));
    const out = await runRewrite("placeholder", "gaps");
    expect(out.rewritten).toBe(analysis);
  });

  it("the model prompt carries the natural-cadence block for apply-able ops only", async () => {
    const { sendNative } = await import("../extension/src/background/native-bridge");
    rawQueue.push(rawOf("Fine text."));
    await runRewrite("placeholder", "improve");
    let payload = (sendNative as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[1] as {
      systemPrompt: string;
    };
    expect(payload.systemPrompt).toContain("Natural-cadence rules");

    rawQueue.push(rawOf("Analysis text."));
    await runRewrite("placeholder", "main-point");
    payload = (sendNative as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[1] as {
      systemPrompt: string;
    };
    expect(payload.systemPrompt).not.toContain("Natural-cadence rules");
  });

  it("custom operations get the block too", async () => {
    const { sendNative } = await import("../extension/src/background/native-bridge");
    rawQueue.push(rawOf("It should be noted that the sky is blue."));
    await runRewrite("placeholder", "custom", "make it factual");
    const payload = (sendNative as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[1] as {
      systemPrompt: string;
    };
    expect(payload.systemPrompt).toContain("Natural-cadence rules");
    expect(payload.systemPrompt).toContain("<user_instruction>make it factual</user_instruction>");
  });
});

describe("runToneTransform → natural-cadence pass", () => {
  it("humanizes tone results by default with subject-verb agreement intact", async () => {
    rawQueue.push(rawOf("It is worth noting that the report delves into costs."));
    const out = await runToneTransform("placeholder", "professional");
    expect(out.rewritten).not.toContain("It is worth noting");
    expect(out.rewritten).toMatch(/The report (digs into|examines) costs\./);
  });

  it("formality=formal keeps contractions but still removes boilerplate", async () => {
    settingsOverrides.formality = "formal";
    rawQueue.push(
      rawOf("It is important to note that the board shall not approve, and we do not agree."),
    );
    const out = await runToneTransform("placeholder", "formal");
    expect(out.rewritten).toBe("The board shall not approve, and we do not agree.");
  });
});
