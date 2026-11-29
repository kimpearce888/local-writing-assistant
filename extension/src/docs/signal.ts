/**
 * Local AI-likeness signal for the Docs Humanize tab.
 *
 * A TRANSPARENT heuristic meter — never a verdict. It mirrors the four
 * surface signals documented in docs/HUMANIZE-PLAN.md §1.1 that can be
 * measured offline:
 *   - burstiness: variance of sentence lengths (humans vary, models are
 *     near-uniform)
 *   - uniform connectives: sentence-initial Moreover/Furthermore/… rate
 *   - tell phrases: LLM-favorite n-grams (compact lexicon, conceptually
 *     synced with the natural-cadence humanizer's rules)
 *   - hedging boilerplate: "it is important to note that…" clusters
 *
 * Every reading ships with its raw numbers so the meter can be
 * inspected, not just trusted. Higher index = more machine-uniform
 * surface. A high score does NOT prove AI authorship (formal registers
 * are genuinely low-burstiness), and a low score does not prove human
 * authorship — the note field says exactly that.
 */

export interface SignalReading {
  id: string;
  label: string;
  /** 0–1 — how strongly this signal reads "machine-uniform". */
  value: number;
  /** Raw numbers behind the reading, for transparency. */
  detail: string;
}

export interface AiLikenessReport {
  /** 0–100 weighted composite. */
  index: number;
  signals: SignalReading[];
  note: string;
}

const CONNECTIVES = [
  "moreover",
  "furthermore",
  "additionally",
  "in addition",
  "further",
  "overall",
  "consequently",
  "therefore",
];

const TELL_PHRASES = [
  /\bdelve into\b/gi,
  /\bdelves into\b/gi,
  /\ba testament to\b/gi,
  /\bplays? a (?:crucial|vital|pivotal) role in\b/gi,
  /\bunlock(?:s|ed|ing)? the potential of\b/gi,
  /\bin the realm of\b/gi,
  /\ba rich tapestry of\b/gi,
  /\bthe ever-evolving landscape of\b/gi,
  /\bnavigat(?:e|es|ing) the complexities of\b/gi,
  /\bunderscor(?:e|es|ed|ing)\b/gi,
  /\bpivotal\b/gi,
  /\ba myriad of\b/gi,
  /\bin conclusion\b(?=\s*,)/gi,
  /\bin summary\b(?=\s*,)/gi,
];

const HEDGES = [
  /\bit is important to note (?:that\b)?/gi,
  /\bit(?:'s| is) worth noting (?:that\b)?/gi,
  /\bit should be noted (?:that\b)?/gi,
  /\bgenerally speaking\b/gi,
  /\bin many cases\b/gi,
  /\bit can be (?:argued|seen) that\b/gi,
  /\bplays? a significant role\b/gi,
];

const WORD_RE = /[A-Za-z0-9\u00C0-\u024F\u0400-\u04FF\u4E00-\u9FFF\u3040-\u30FF]+(?:['\u2019-][A-Za-z\u00C0-\u024F]+)*/g;

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

function countMatches(text: string, patterns: RegExp[]): number {
  let n = 0;
  for (const re of patterns) {
    const r = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    for (;;) {
      const m = r.exec(text);
      if (m === null) break;
      n++;
    }
  }
  return n;
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\r\n/g, "\n")
    .split(/(?<=[.!?。！？])\s+|\n+/u)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Compute the AI-likeness report for a piece of text. Safe on empty
 * strings (returns a neutral report with index 0 and no signals).
 */
export function computeAiLikeness(text: string): AiLikenessReport {
  const trimmed = text.trim();
  const sentences = splitSentences(trimmed);
  const wordCounts = sentences.map(
    (s) => (s.match(WORD_RE) ?? []).length,
  );
  const words = wordCounts.reduce((a, b) => a + b, 0);
  const signals: SignalReading[] = [];

  // 1. Burstiness — coefficient of variation of sentence lengths.
  //    Human prose CV ≈ 0.45–0.75; model output ≈ 0.2–0.35.
  if (sentences.length >= 3 && words > 0) {
    const mean = words / sentences.length;
    const variance =
      wordCounts.reduce((a, c) => a + (c - mean) * (c - mean), 0) / sentences.length;
    const cv = Math.sqrt(variance) / Math.max(1e-6, mean);
    const value = clamp01((0.55 - cv) / 0.55);
    signals.push({
      id: "burstiness",
      label: "Sentence-length uniformity",
      value,
      detail: `CV ${cv.toFixed(2)} across ${sentences.length} sentences (avg ${mean.toFixed(1)} words) — lower variance reads more machine-uniform`,
    });
  }

  // 2. Uniform connectives — share of sentences that open with a
  //    discourse-marker boilerplate.
  if (sentences.length >= 2) {
    let opens = 0;
    for (const s of sentences) {
      const first = s.toLowerCase().split(/[\s,]+/)[0] ?? "";
      const starts = CONNECTIVES.some(
        (c) => s.toLowerCase().startsWith(c + " ") || (c.includes(" ") && s.toLowerCase().startsWith(c)),
      );
      if (starts || (first && CONNECTIVES.includes(first))) opens++;
    }
    const rate = opens / sentences.length;
    signals.push({
      id: "connectives",
      label: "Boilerplate connectives",
      value: clamp01(rate / 0.25),
      detail: `${opens} of ${sentences.length} sentences open with Moreover/Furthermore-style connectors (${Math.round(rate * 100)}%)`,
    });
  }

  // 3. Tell phrases per 100 words.
  if (words >= 20) {
    const tells = countMatches(trimmed, TELL_PHRASES);
    const per100 = (tells / words) * 100;
    signals.push({
      id: "tell-phrases",
      label: "LLM-favorite phrases",
      value: clamp01(per100 / 2.5),
      detail: `${tells} tell phrase${tells === 1 ? "" : "s"} across ${words} words (${per100.toFixed(1)} per 100)`,
    });
  }

  // 4. Hedging boilerplate per 100 words.
  if (words >= 20) {
    const hedges = countMatches(trimmed, HEDGES);
    const per100 = (hedges / words) * 100;
    signals.push({
      id: "hedging",
      label: "Hedging boilerplate",
      value: clamp01(per100 / 1.5),
      detail: `${hedges} hedge phrase${hedges === 1 ? "" : "s"} across ${words} words (${per100.toFixed(1)} per 100)`,
    });
  }

  if (!signals.length) {
    return {
      index: 0,
      signals: [],
      note: "Not enough text to measure — write at least a few sentences.",
    };
  }

  const weights: Record<string, number> = {
    burstiness: 0.35,
    connectives: 0.2,
    "tell-phrases": 0.3,
    hedging: 0.15,
  };
  let sum = 0;
  let wsum = 0;
  for (const s of signals) {
    const w = weights[s.id] ?? 0.25;
    sum += s.value * w;
    wsum += w;
  }
  const index = Math.round((sum / Math.max(1e-6, wsum)) * 100);
  return {
    index,
    signals,
    note:
      "A transparent local heuristic, not a verdict. Formal writing is " +
      "genuinely low-burstiness, and detectors are documented to bias " +
      "against non-native writers — treat this as one input among many, " +
      "never as proof of authorship.",
  };
}
