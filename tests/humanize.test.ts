/**
 * Tests for the natural-cadence humanizer (shared/humanize.ts).
 *
 * Contract under test:
 *  - Determinism: the same (text, seed, options) always produce the
 *    same output; the default seed is derived from the text.
 *  - Protected spans (URLs, e-mails, code spans/fences, {placeholders},
 *    markdown link targets) are byte-identical after humanization.
 *  - Rule behavior: hedge-frame promotion, tell-phrase substitution,
 *    connector rotation within the same relation class, register-gated
 *    contraction folding, em-dash rationing, burstiness splits.
 *  - Serial lists ("A, B, and C") are never split by the burstiness pass.
 *  - Formal-register texts never fold contractions.
 *  - Strength ordering: strong changes ≥ light changes on identical input.
 *  - Analysis ops / disabled setting bypass (rewrite.ts level) is covered
 *    by the prompt-block tests here plus settings-validation tests.
 */

import { describe, expect, it } from "vitest";
import {
  buildHumanizePromptBlock,
  humanizeText,
  seedForText,
} from "../extension/src/shared/humanize";
import { DEFAULT_SETTINGS, HUMANIZE_STRENGTHS } from "../extension/src/shared/types";
import { validateSettings } from "../extension/src/shared/storage";

const BAL = { strength: "balanced" } as const;
const SEED = 1234;

describe("determinism + shape", () => {
  const text =
    "It is important to note that the team shipped the update. Moreover, the dashboard loads faster. Moreover, the API is stable.";

  it("same (text, seed) → byte-identical output", () => {
    const a = humanizeText(text, { strength: "balanced", seed: SEED });
    const b = humanizeText(text, { strength: "balanced", seed: SEED });
    expect(a.text).toBe(b.text);
    expect(a.changes).toEqual(b.changes);
  });

  it("default seed is derived from the text (deterministic without seed)", () => {
    const a = humanizeText(text, BAL);
    const b = humanizeText(text, BAL);
    expect(a.text).toBe(b.text);
    expect(seedForText(text)).toBe(seedForText(text));
    expect(seedForText(text)).not.toBe(seedForText(text + "x"));
  });

  it("empty text is a passthrough with no changes", () => {
    expect(humanizeText("", BAL)).toEqual({ text: "", changes: [] });
  });

  it("changes carry counts per rule id", () => {
    const res = humanizeText(text, { strength: "balanced", seed: SEED });
    for (const c of res.changes) {
      expect(c.count).toBeGreaterThan(0);
      expect([
        "hedge-frames",
        "tell-phrases",
        "connectors",
        "contractions",
        "em-dashes",
        "burstiness",
      ]).toContain(c.rule);
    }
  });
});

describe("hedge frames — boilerplate promotion", () => {
  it("removes 'It is important to note that' and capitalizes the next word", () => {
    const res = humanizeText("It is important to note that the deadline moved.", {
      strength: "strong",
      seed: SEED,
    });
    expect(res.text).toBe("The deadline moved.");
    expect(res.changes).toContainEqual({ rule: "hedge-frames", count: 1 });
  });

  it("handles the contraction variant and 'worth noting'", () => {
    const res = humanizeText("It's worth noting that shipping is delayed. It should be noted that costs fell.", {
      strength: "strong",
      seed: SEED,
    });
    expect(res.text).toBe("Shipping is delayed. Costs fell.");
  });

  it("removes the fast-paced-world opener", () => {
    const res = humanizeText("In today's fast-paced world, teams ship faster than ever.", {
      strength: "strong",
      seed: SEED,
    });
    expect(res.text).toBe("Teams ship faster than ever.");
  });
});

describe("tell phrases", () => {
  it("substitutes 'delve into' with a plain alternative", () => {
    const res = humanizeText("We will delve into the results tomorrow.", {
      strength: "balanced",
      seed: SEED,
    });
    expect(res.text).not.toMatch(/delve into/i);
    expect(res.text).toMatch(/(dig into|look closely at|examine)/i);
    expect(res.text).toContain("tomorrow.");
  });

  it("substitutes 'plays a crucial role in' preserving meaning", () => {
    const res = humanizeText("Testing plays a crucial role in quality.", {
      strength: "balanced",
      seed: SEED,
    });
    expect(res.text).toMatch(/(is central to|matters for)/);
    expect(res.text).not.toMatch(/plays a crucial role/);
  });

  it("subject-verb agreement survives substitution across inflections", () => {
    const cases: Array<[string, RegExp]> = [
      ["The report delves into the numbers.", /The report (digs into|examines) the numbers\./],
      ["They delve into the numbers.", /They (dig into|look closely at|examine) the numbers\./],
      ["She leverages the framework, and he leverages the toolkit.", /[Hh]e (uses|applies) the toolkit\./],
      ["The policy fosters trust; the rival fosters doubt.", /[Tt]he rival (encourages|builds) doubt\./],
      ["The chart underscores the dip.", /The chart (highlights|emphasizes) the dip\./],
      ["It unlocks the potential of the tool.", /It (gets the most out of|makes the most of) the tool\./],
      ["He navigates the complexities of filing.", /He works through filing\./],
    ];
    for (const [input, expected] of cases) {
      const res = humanizeText(input, { strength: "balanced", seed: SEED });
      expect(res.text).toMatch(expected);
    }
  });

  it("'in conclusion' rotates only before a comma", () => {
    const res = humanizeText("In conclusion, the data speaks. The in-conclusion cache is unrelated.", {
      strength: "strong",
      seed: SEED,
    });
    expect(res.text).toMatch(/^(Ultimately|All in all), the data speaks/);
    // Hyphenated non-phrase is untouched (the regex requires word boundaries
    // and a following comma; "in-conclusion cache" contains neither).
    expect(res.text).toContain("in-conclusion cache");
  });

  it("over-use words are rationed: first hit kept, later hits replaced", () => {
    const text =
      "The design is robust. We also rely on robust tooling and a robust fallback.";
    const res = humanizeText(text, { strength: "balanced", seed: SEED });
    expect(res.text).toContain("The design is robust."); // first occurrence kept
    expect(res.text).toContain("solid tooling"); // 2nd hit replaced
    expect(res.text).toContain("dependable fallback"); // 3rd hit replaced
    expect(res.text.match(/robust/gi)?.length).toBe(1);
  });
});

describe("connectors — rotation within the same relation class", () => {
  it("rotates repeated sentence-initial 'Moreover' but keeps the first", () => {
    const text =
      "Moreover, the pilot flew. The weather held. Moreover, the crew rested.";
    const res = humanizeText(text, { strength: "balanced", seed: SEED });
    const sentences = res.text.split(/(?<=[.!?])\s+/);
    expect(sentences[0]).toMatch(/^Moreover,/); // first occurrence kept
    expect(sentences[2]).not.toMatch(/^Moreover,/);
    // Same relation class: additive alternates only.
    expect(sentences[2]).toMatch(/^(Also|Beyond that|On top of that),/);
  });

  it("never changes the logical relation (adversative stays adversative)", () => {
    const text =
      "However, the plan failed. Nothing else changed. However, the budget survived.";
    const res = humanizeText(text, { strength: "balanced", seed: SEED });
    // First occurrence kept; second rotated within the adversative class.
    expect(res.text).toContain("However, the plan failed.");
    expect(res.text).toMatch(/(Still|That said|Even so), the budget survived\./);
  });

  it("a single sentence-initial connector is never touched", () => {
    const res = humanizeText("Moreover, one mention is human.", {
      strength: "strong",
      seed: SEED,
    });
    expect(res.text).toBe("Moreover, one mention is human.");
  });
});

describe("contractions — register-gated, rate-folded", () => {
  it("folds some contractions in neutral text (partial rate, never all-or-nothing on a large sample)", () => {
    // 20 eligible pairs; balanced folds ~60% (±rng variance) — never 0, never 20.
    const pairs = Array.from({ length: 20 }, () => "We do not know.").join(" ");
    const res = humanizeText(pairs, { strength: "balanced", seed: SEED });
    const folded = (res.text.match(/we don't/gi) ?? []).length;
    const full = (res.text.match(/we do not/gi) ?? []).length;
    expect(folded).toBeGreaterThan(0);
    expect(full).toBeGreaterThan(0);
    expect(folded + full).toBe(20);
  });

  it("formal-marker text never folds", () => {
    const text =
      "The parties shall comply. They do not accept partial delivery, and the seller will not waive it.";
    const res = humanizeText(text, { strength: "strong", seed: SEED });
    expect(res.text).toContain("do not");
    expect(res.text).toContain("will not");
  });

  it("explicit formal option skips folding", () => {
    const res = humanizeText("We do not agree.", {
      strength: "strong",
      seed: SEED,
      formal: true,
    });
    expect(res.text).toBe("We do not agree.");
  });

  it("ALL-CAPS warnings stay unfolded", () => {
    const res = humanizeText("DO NOT power off the device during the update.", {
      strength: "strong",
      seed: SEED,
    });
    expect(res.text).toContain("DO NOT");
  });

  it("boilerplate frames never become contractions", () => {
    const res = humanizeText("It is important to note that the change landed.", {
      strength: "strong",
      seed: SEED,
    });
    expect(res.text).toBe("The change landed.");
    expect(res.text).not.toContain("it's");
  });
});

describe("em-dash rationing", () => {
  it("collapses an appositive pair to commas", () => {
    const res = humanizeText("The plan — bold, simple, risky — failed on execution.", {
      strength: "strong",
      seed: SEED,
    });
    expect(res.text).toBe("The plan, bold, simple, risky, failed on execution.");
  });

  it("caps surplus dashes by word budget", () => {
    const text = [
      "Alpha — one",
      "Beta — two",
      "Gamma — three",
      "Delta — four",
      "Echo — five",
      "Foxtrot — six",
    ].join(". ") + ".";
    const res = humanizeText(text, { strength: "strong", seed: SEED });
    const remaining = (res.text.match(/—/g) ?? []).length;
    expect(remaining).toBeLessThanOrEqual(1); // ~12 words, budget ≥1 → strong keeps ≤1
    expect(res.text).toMatch(/(,|: )/);
  });

  it("a single dash within budget is kept", () => {
    const text = "Alpha — one beta gamma delta echo foxtrot golf hotel india juliet kilo lima.";
    const res = humanizeText(text, { strength: "balanced", seed: SEED });
    expect(res.text).toContain("—");
  });
});

describe("burstiness — sentence-length variance", () => {
  const longSentence =
    "The migration plan covered every environment the team maintained, and it " +
    "specified a rollback window of exactly forty-eight hours for the primary " +
    "cluster, and it named two owners who were responsible for the final cutover " +
    "sign-off, and it required a signed approval from operations before launch.";

  it("splits an overlong sentence at ', and' with capitalization", () => {
    const res = humanizeText(longSentence, { strength: "strong", seed: SEED });
    expect(res.text).toMatch(/\.\s+(And|But|So|Yet)\s+/);
    // Meaning preserved: both halves survive.
    expect(res.text).toContain("rollback window");
    expect(res.text).toContain("owners");
  });

  it("never splits a serial list (A, B, and C)", () => {
    const list =
      "The pack list included a tent, a stove, a map, a compass, a headlamp, a " +
      "first aid kit, spare batteries, a water filter, rope, and a repaired tarp " +
      "that had already survived two storms, and everyone checked their share twice.";
    const res = humanizeText(list, { strength: "strong", seed: SEED });
    // The serial list itself is intact: every item is still comma-joined.
    expect(res.text).toContain("a tent, a stove, a map");
  });

  it("sentences under the length threshold are untouched by this pass", () => {
    const res = humanizeText("Short one here. Another short one. Fine.", {
      strength: "strong",
      seed: SEED,
    });
    expect(res.changes.find((c) => c.rule === "burstiness")).toBeUndefined();
  });
});

describe("protected spans", () => {
  it("URLs, e-mails, code, placeholders and link targets survive byte-identical", () => {
    const url = "https://example.com/a—b?q=delve+into&x=1";
    const text = [
      "We must delve into the docs at " + url + " today.",
      "Ping me at jane.doe@example.org for a rich tapestry of details.",
      "Run `delve into --deep` first.",
      "Use the template {user_name} and do not rename the field.",
      "See [the guide](https://docs.example.com/setup) before migrating.",
    ].join("\n");

    const res = humanizeText(text, { strength: "strong", seed: SEED });
    expect(res.text).toContain(url);
    expect(res.text).toContain("jane.doe@example.org");
    expect(res.text).toContain("`delve into --deep`");
    expect(res.text).toContain("{user_name}");
    expect(res.text).toContain("https://docs.example.com/setup");
    // Surrounding prose was still humanized where safe.
    expect(res.text).not.toMatch(/delve into the docs/);
    expect(res.text).not.toMatch(/rich tapestry/);
  });
});

describe("strength ordering", () => {
  const text =
    "It is important to note that we do not ship on Fridays, and the release " +
    "train pauses — usually — for the audit. Additionally, the queue grows. " +
    "Additionally, the dashboards lag behind. Additionally, alerts pile up.";

  it("strong produces at least as many changes as light", () => {
    const light = humanizeText(text, { strength: "light", seed: SEED });
    const strong = humanizeText(text, { strength: "strong", seed: SEED });
    const sum = (r: { changes: Array<{ count: number }> }) =>
      r.changes.reduce((a, c) => a + c.count, 0);
    expect(sum(strong)).toBeGreaterThanOrEqual(sum(light));
  });

  it("unknown strength falls back to balanced (never crashes)", () => {
    const a = humanizeText(text, { strength: "bogus" as never, seed: SEED });
    const bal = humanizeText(text, { strength: "balanced", seed: SEED });
    expect(a.text).toBe(bal.text);
  });
});

describe("prompt-side block + settings contract", () => {
  it("buildHumanizePromptBlock mentions rhythm, contractions and the banned phrases", () => {
    const block = buildHumanizePromptBlock();
    expect(block).toContain("Vary sentence length");
    expect(block).toContain("contractions");
    expect(block).toContain("delve into");
    expect(block).toContain("Keep the author's meaning exactly");
  });

  it("DEFAULT_SETTINGS ships humanize enabled + balanced strength", () => {
    expect(DEFAULT_SETTINGS.enableHumanize).toBe(true);
    expect(DEFAULT_SETTINGS.humanizeStrength).toBe("balanced");
    expect(DEFAULT_SETTINGS.enableHumanize).toBeDefined();
  });

  it("validateSettings coerces the toggle and whitelists the strength", () => {
    expect(validateSettings({ enableHumanize: false }).enableHumanize).toBe(false);
    expect(validateSettings({ enableHumanize: "yes" }).enableHumanize).toBe(true); // falls back to default true
    expect(validateSettings({ humanizeStrength: "strong" }).humanizeStrength).toBe("strong");
    expect(validateSettings({ humanizeStrength: "nuclear" }).humanizeStrength).toBeUndefined();
    expect(validateSettings({ humanizeStrength: 42 }).humanizeStrength).toBeUndefined();
  });

  it("HUMANIZE_STRENGTHS vocabulary matches the option list exactly", () => {
    expect([...HUMANIZE_STRENGTHS].sort()).toEqual(["balanced", "light", "strong"]);
  });
});
