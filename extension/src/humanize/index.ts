/**
 * Natural-cadence humanizer — offline post-processing for rewritten text.
 *
 * Purpose: every rewrite/modified output the side panel can Apply goes
 * through this layer, which removes the statistical tells that make
 * machine-assisted prose read mechanically (uniform sentence rhythm,
 * boilerplate hedge frames, template phrases, over-used connectives,
 * em-dash density, zero contractions). See docs/HUMANIZE-PLAN.md for the
 * research behind every rule and the honest-claims rule (this is a
 * writing-quality feature; it never promises detector scores).
 *
 * Design constraints (same discipline as the offline rule engine and the
 * snippet matcher):
 *  - NO chrome.* APIs, NO DOM, NO network. Pure text-in → text-out.
 *  - Deterministic: the same (text, seed, options) always produce the
 *    same output. Callers derive the seed from the text itself, so
 *    run-to-run variability comes from the generator, not from us.
 *  - Protected spans (URLs, emails, code spans/fences, {placeholders},
 *    markdown link targets) are never modified.
 *  - Edits are collected as absolute-span replacements against the
 *    original text, resolved with pass priority (earlier passes win
 *    overlaps), and applied back-to-front — the offset invariant holds
 *    by construction.
 *
 * Removal path: registered in scripts/removal-probe.cjs (MODULES entry
 * "humanize") — `npm run test:removal` proves the feature strips cleanly.
 */

import type { HumanizeStrength } from "../shared/types";

/* ------------------------------------------------------------------ */
/* Public contract                                                     */
/* ------------------------------------------------------------------ */

export type HumanizeRuleId =
  | "hedge-frames"
  | "tell-phrases"
  | "connectors"
  | "contractions"
  | "em-dashes"
  | "burstiness";

export interface HumanizeOptions {
  strength: HumanizeStrength;
  /** Deterministic RNG seed. Callers derive it from the text hash. */
  seed?: number;
  /** Skip contraction folding (formal register / explicit user goal). */
  formal?: boolean;
}

export interface HumanizeChange {
  rule: HumanizeRuleId;
  count: number;
}

export interface HumanizeResult {
  text: string;
  changes: HumanizeChange[];
}

/* ------------------------------------------------------------------ */
/* Strength parameters                                                 */
/* ------------------------------------------------------------------ */

interface StrengthParams {
  /** Share of eligible contraction pairs folded (never 1 — humans do
   *  not contract uniformly; a constant rate is itself a tell). */
  foldRate: number;
  /** Probability of splitting an overlong uniform sentence. */
  splitProb: number;
  /** Em-dash budget: 1 dash allowed per this many words. */
  emDashWordsPerDash: number;
}

const STRENGTH: Record<HumanizeStrength, StrengthParams> = {
  light: { foldRate: 0.4, splitProb: 0.3, emDashWordsPerDash: 300 },
  balanced: { foldRate: 0.6, splitProb: 0.5, emDashWordsPerDash: 400 },
  strong: { foldRate: 0.8, splitProb: 0.7, emDashWordsPerDash: 500 },
};

/* ------------------------------------------------------------------ */
/* Seeded RNG (mulberry32) + FNV-1a text seed                          */
/* ------------------------------------------------------------------ */

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a 32-bit hash — deterministic seed derived from the text. */
export function seedForText(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/* ------------------------------------------------------------------ */
/* Protected spans                                                     */
/* ------------------------------------------------------------------ */

interface Span {
  start: number;
  end: number;
}

function overlaps(a: Span, b: Span): boolean {
  return a.start < b.end && b.start < a.end;
}

/**
 * Ranges the humanizer must never touch: URLs, e-mails, inline code and
 * fenced code blocks, {placeholder} tokens, and markdown link targets.
 */
function protectedSpans(text: string): Span[] {
  const spans: Span[] = [];
  const push = (start: number, end: number) => {
    if (start < end) spans.push({ start, end });
  };
  let m: RegExpExecArray | null;

  // Fenced code blocks (``` … ```), including the fence lines.
  const fence = /```[\s\S]*?(?:```|$)/g;
  while ((m = fence.exec(text)) !== null) push(m.index, m.index + m[0].length);

  // Inline code spans.
  const inline = /`[^`\n]+`/g;
  while ((m = inline.exec(text)) !== null) push(m.index, m.index + m[0].length);

  // URLs.
  const url = /\b(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi;
  while ((m = url.exec(text)) !== null) push(m.index, m.index + m[0].length);

  // E-mail addresses.
  const email = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
  while ((m = email.exec(text)) !== null) push(m.index, m.index + m[0].length);

  // {placeholder} tokens (curly single-brace, as promised in prompts).
  const placeholder = /\{[A-Za-z0-9_.-]+\}/g;
  while ((m = placeholder.exec(text)) !== null) push(m.index, m.index + m[0].length);

  // Markdown link/image targets: ](…).
  const mdTarget = /\]\([^)\s]+\)/g;
  while ((m = mdTarget.exec(text)) !== null) push(m.index, m.index + m[0].length);

  return spans;
}

/* ------------------------------------------------------------------ */
/* Rule data                                                           */
/* ------------------------------------------------------------------ */

/**
 * Hedge/boilerplate frames removed entirely; the sentence's next word is
 * promoted (capitalized). These frames carry zero information and are a
 * clustered detector signal (docs/HUMANIZE-PLAN.md §1.2).
 */
const HEDGE_FRAMES: readonly string[] = [
  "It is important to note that",
  "It's important to note that",
  "It is worth noting that",
  "It's worth noting that",
  "It should be noted that",
  "It is essential to understand that",
  "It's essential to understand that",
  "In today's fast-paced world,",
];

/**
 * Template-phrase substitutions — grammar-preserving alternatives,
 * rotated deterministically. "in conclusion"/"in summary" are gated to
 * the sentence-closing-comma position so mid-sentence uses never match.
 */
const TELL_PHRASES: ReadonlyArray<{ re: RegExp; alts: readonly string[] }> = [
  // Inflection-aware entries: every alternative agrees with the matched
  // form so subject-verb agreement survives substitution.
  { re: /\bdelve into\b/gi, alts: ["dig into", "look closely at", "examine"] },
  { re: /\bdelves into\b/gi, alts: ["digs into", "examines"] },
  { re: /\bdelved into\b/gi, alts: ["dug into", "examined"] },
  { re: /\bdelving into\b/gi, alts: ["digging into", "looking closely at"] },
  { re: /\ba testament to\b/gi, alts: ["evidence of", "a sign of"] },
  { re: /\bplays? a (?:crucial|vital|pivotal) role in\b/gi, alts: ["is central to", "matters for"] },
  { re: /\bunlock the potential of\b/gi, alts: ["get the most out of", "make the most of"] },
  { re: /\bunlocks the potential of\b/gi, alts: ["gets the most out of", "makes the most of"] },
  { re: /\bunlocked the potential of\b/gi, alts: ["got the most out of"] },
  { re: /\bunlocking the potential of\b/gi, alts: ["getting the most out of"] },
  { re: /\bin the realm of\b/gi, alts: ["in"] },
  { re: /\ba rich tapestry of\b/gi, alts: ["a varied mix of", "a blend of"] },
  { re: /\bthe ever-evolving landscape of\b/gi, alts: ["the changing world of"] },
  { re: /\bnavigate the complexities of\b/gi, alts: ["work through"] },
  { re: /\bnavigates the complexities of\b/gi, alts: ["works through"] },
  { re: /\bnavigating the complexities of\b/gi, alts: ["working through"] },
  { re: /\bunderscore\b/gi, alts: ["highlight", "emphasize"] },
  { re: /\bunderscores\b/gi, alts: ["highlights", "emphasizes"] },
  { re: /\bunderscored\b/gi, alts: ["highlighted"] },
  { re: /\bunderscoring\b/gi, alts: ["highlighting", "emphasizing"] },
  { re: /\bpivotal\b/gi, alts: ["key", "central"] },
  { re: /\ba myriad of\b/gi, alts: ["many", "countless"] },
  { re: /\bin conclusion\b(?=\s*,)/gi, alts: ["ultimately", "all in all"] },
  { re: /\bin summary\b(?=\s*,)/gi, alts: ["to sum up", "all in all"] },
];

/**
 * Over-use words: a single occurrence is human, repeats are a tell
 * (docs/HUMANIZE-PLAN.md §1.2). Occurrences beyond `max` get replaced.
 */
const OVERUSE_WORDS: ReadonlyArray<{
  re: RegExp;
  alts: readonly string[];
  max: number;
}> = [
  // Inflection-aware: each form has agreeing alternatives.
  { re: /\bleverage\b/gi, alts: ["use", "apply"], max: 1 },
  { re: /\bleverages\b/gi, alts: ["uses", "applies"], max: 1 },
  { re: /\bleveraged\b/gi, alts: ["used"], max: 1 },
  { re: /\bleveraging\b/gi, alts: ["using"], max: 1 },
  { re: /\brobust\b/gi, alts: ["solid", "dependable"], max: 1 },
  { re: /\bfoster\b/gi, alts: ["encourage", "build"], max: 1 },
  { re: /\bfosters\b/gi, alts: ["encourages", "builds"], max: 1 },
  { re: /\bfostered\b/gi, alts: ["encouraged"], max: 1 },
  { re: /\bfostering\b/gi, alts: ["encouraging"], max: 1 },
  { re: /\bsignificantly\b/gi, alts: ["markedly", "notably"], max: 2 },
];

/**
 * Sentence-initial connector classes — rotation happens WITHIN a class
 * so the logical relation is never changed ("however" never becomes
 * "moreover"). Only repeats (≥2 sentence-initial occurrences of the
 * same connector) rotate; the first occurrence stays untouched.
 */
const CONNECTOR_CLASSES: ReadonlyArray<{
  members: readonly string[];
  alts: readonly string[];
  formalAlts: readonly string[];
}> = [
  {
    members: ["Moreover", "Furthermore", "Additionally", "In addition"],
    alts: ["Also", "Beyond that", "On top of that"],
    formalAlts: ["Also", "In addition"],
  },
  {
    members: ["However", "Nevertheless", "Nonetheless"],
    alts: ["Still", "That said", "Even so"],
    formalAlts: ["Yet", "Even so"],
  },
  {
    members: ["Therefore", "Thus", "Consequently"],
    alts: ["So", "As a result"],
    formalAlts: ["As a result", "Accordingly"],
  },
  {
    members: ["Overall"],
    alts: ["All in all", "On balance"],
    formalAlts: ["On balance"],
  },
];

/**
 * Formal-register markers — when present, contraction folding is
 * disabled for the whole text (legal/academic prose legitimately keeps
 * full forms; forcing contractions there corrupts the register).
 */
const FORMAL_MARKERS_RE =
  /\b(?:hereby|herein|hereof|thereof|hereinafter|aforementioned|whereas|whereby|wherein|pursuant|notwithstanding|shall)\b/i;

/* ------------------------------------------------------------------ */
/* Contraction table (register-gated, rate-folded)                     */
/* ------------------------------------------------------------------ */

const CONTRACTIONS: ReadonlyArray<{ re: RegExp; alt: string }> = [
  { re: /\bdo not\b/gi, alt: "don't" },
  { re: /\bdoes not\b/gi, alt: "doesn't" },
  { re: /\bdid not\b/gi, alt: "didn't" },
  { re: /\bis not\b/gi, alt: "isn't" },
  { re: /\bare not\b/gi, alt: "aren't" },
  { re: /\bwas not\b/gi, alt: "wasn't" },
  { re: /\bwere not\b/gi, alt: "weren't" },
  { re: /\bwill not\b/gi, alt: "won't" },
  { re: /\bwould not\b/gi, alt: "wouldn't" },
  { re: /\bshould not\b/gi, alt: "shouldn't" },
  { re: /\bcould not\b/gi, alt: "couldn't" },
  { re: /\bcan not\b/gi, alt: "can't" },
  { re: /\bcannot\b/gi, alt: "can't" },
  { re: /\byou are\b/gi, alt: "you're" },
  { re: /\bwe are\b/gi, alt: "we're" },
  { re: /\bthey are\b/gi, alt: "they're" },
  { re: /\bI am\b/g, alt: "I'm" },
  { re: /\byou have\b/gi, alt: "you've" },
  { re: /\bwe have\b/gi, alt: "we've" },
  { re: /\bthey have\b/gi, alt: "they've" },
  { re: /\bI have\b/g, alt: "I've" },
  { re: /\bthere is\b/gi, alt: "there's" },
  { re: /\bit is\b/gi, alt: "it's" },
];

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/** Capitalize the first character of `s`. */
function capFirst(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/** Carry original capitalization to the replacement (mirrors local-check). */
function matchCase(original: string, replacement: string): string {
  if (
    original.length > 1 &&
    original === original.toUpperCase() &&
    original !== original.toLowerCase()
  ) {
    return replacement.toUpperCase();
  }
  if (
    original[0] === original[0].toUpperCase() &&
    original[0] !== original[0].toLowerCase()
  ) {
    return capFirst(replacement);
  }
  return replacement;
}

function isProtected(span: Span, prot: Span[]): boolean {
  return prot.some((p) => overlaps(span, p));
}

/* ------------------------------------------------------------------ */
/* Sentence segmentation                                               */
/* ------------------------------------------------------------------ */

interface Sentence {
  start: number;
  end: number;
  text: string;
}

function splitSentences(text: string): Sentence[] {
  const out: Sentence[] = [];
  const re = /[^.!?\n]+[.!?]*["')\]]*\s*|\n+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const seg = m[0];
    if (!seg.trim()) continue;
    out.push({ start: m.index, end: m.index + seg.length, text: seg });
  }
  return out;
}

function wordCount(s: string): number {
  const w = s.trim().match(/\S+/g);
  return w ? w.length : 0;
}

/* ------------------------------------------------------------------ */
/* Passes — each returns candidate edits against the ORIGINAL text      */
/* ------------------------------------------------------------------ */

interface Edit {
  start: number;
  end: number;
  replacement: string;
  rule: HumanizeRuleId;
  /** Pass order — earlier passes win overlapping spans. */
  prio: number;
}

/** Pass 0 — hedge/boilerplate frame removal with clause promotion. */
function passHedgeFrames(text: string, prot: Span[]): Edit[] {
  const edits: Edit[] = [];
  for (const frame of HEDGE_FRAMES) {
    const escaped = frame.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`${escaped}\\s+([A-Za-z])`, "gi");
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const span: Span = { start: m.index, end: m.index + m[0].length };
      if (isProtected(span, prot)) continue;
      // Drop the frame, promote the sentence's next word (capitalized).
      edits.push({
        start: m.index,
        end: m.index + m[0].length,
        replacement: capFirst(m[1]),
        rule: "hedge-frames",
        prio: 0,
      });
    }
  }
  return edits;
}

/** Pass 1 — template-phrase substitution + over-use word rationing. */
function passTellPhrases(text: string, prot: Span[], rng: () => number): Edit[] {
  const edits: Edit[] = [];
  for (const { re: source, alts } of TELL_PHRASES) {
    const re = new RegExp(source.source, "gi");
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const span: Span = { start: m.index, end: m.index + m[0].length };
      if (isProtected(span, prot)) continue;
      const alt = alts[Math.floor(rng() * alts.length) % alts.length];
      edits.push({
        start: m.index,
        end: m.index + m[0].length,
        replacement: matchCase(m[0], alt),
        rule: "tell-phrases",
        prio: 1,
      });
    }
  }
  for (const { re: source, alts, max } of OVERUSE_WORDS) {
    const re = new RegExp(source.source, "gi");
    const hits: RegExpExecArray[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) hits.push(m);
    for (let i = max; i < hits.length; i++) {
      const h = hits[i];
      const span: Span = { start: h.index, end: h.index + h[0].length };
      if (isProtected(span, prot)) continue;
      const alt = alts[Math.floor(rng() * alts.length) % alts.length];
      edits.push({
        start: h.index,
        end: h.index + h[0].length,
        replacement: matchCase(h[0], alt),
        rule: "tell-phrases",
        prio: 1,
      });
    }
  }
  return edits;
}

/**
 * Pass 2 — sentence-initial connector variation. Fires only when the
 * SAME connector opens ≥2 sentences; the first is kept, later ones
 * rotate within the same logical-relation class.
 */
function passConnectors(
  text: string,
  prot: Span[],
  rng: () => number,
  formal: boolean,
): Edit[] {
  const edits: Edit[] = [];
  const sentences = splitSentences(text);
  const leadRe = /^\s*["'("]*(?:\[[^\]]*\])?\s*/;
  const found: Array<{ connector: string; member: string; cls: number; absStart: number }> = [];
  for (const s of sentences) {
    const first = s.text.match(/^\s*["'("]*(?:\[[^\]]*\])?\s*([A-Za-z]+)/);
    if (!first) continue;
    const word = first[1];
    for (let c = 0; c < CONNECTOR_CLASSES.length; c++) {
      const idx = CONNECTOR_CLASSES[c].members.findIndex(
        (mem) => mem.toLowerCase() === word.toLowerCase(),
      );
      if (idx >= 0) {
        const lead = s.text.match(leadRe);
        const absStart = s.start + (lead ? lead[0].length : 0);
        found.push({ connector: word, member: CONNECTOR_CLASSES[c].members[idx], cls: c, absStart });
        break;
      }
    }
  }
  const counts = new Map<string, number>();
  for (const f of found) {
    const key = `${f.cls}:${f.member.toLowerCase()}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  for (const f of found) {
    const key = `${f.cls}:${f.member.toLowerCase()}`;
    const n = counts.get(key) ?? 0;
    if (n < 2) continue; // single occurrence is human — leave it
    const idx = (seen.get(key) ?? 0) + 1;
    seen.set(key, idx);
    if (idx === 1) continue; // keep the first occurrence untouched
    const absEnd = f.absStart + f.connector.length;
    const span: Span = { start: f.absStart, end: absEnd };
    if (isProtected(span, prot)) continue;
    if (text.slice(f.absStart, absEnd).toLowerCase() !== f.member.toLowerCase()) continue;
    const alts = formal ? CONNECTOR_CLASSES[f.cls].formalAlts : CONNECTOR_CLASSES[f.cls].alts;
    const alt = alts[Math.floor(rng() * alts.length) % alts.length];
    edits.push({
      start: f.absStart,
      end: absEnd,
      replacement: matchCase(f.connector, alt),
      rule: "connectors",
      prio: 2,
    });
  }
  return edits;
}

/**
 * Pass 3 — register-gated, rate-folded contractions. The fold rate is
 * deliberately below 1: a uniform all-contractions style is itself a
 * statistical tell. Formal texts never fold.
 */
function passContractions(
  text: string,
  prot: Span[],
  rng: () => number,
  params: StrengthParams,
  formal: boolean,
): Edit[] {
  if (formal) return [];
  const edits: Edit[] = [];
  for (const { re: source, alt } of CONTRACTIONS) {
    const re = new RegExp(source.source, "gi");
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      // Never fold inside the boilerplate frames (pass 0 owns those).
      if (/important|worth noting|essential/.test(text.slice(m.index, m.index + 26))) continue;
      const span: Span = { start: m.index, end: m.index + m[0].length };
      if (isProtected(span, prot)) continue;
      // Never fold ALL-CAPS warnings ("DO NOT").
      if (m[0] === m[0].toUpperCase() && m[0] !== m[0].toLowerCase()) continue;
      if (rng() >= params.foldRate) continue; // seeded partial fold
      edits.push({
        start: m.index,
        end: m.index + m[0].length,
        replacement: matchCase(m[0], alt),
        rule: "contractions",
        prio: 3,
      });
    }
  }
  return edits;
}

/**
 * Pass 4 — em-dash rationing. Appositive pairs collapse first, then
 * surplus singles convert to ": " or ", " until the remaining dash
 * count fits the per-word budget (stronger strength = fewer dashes).
 */
function passEmDashes(
  text: string,
  prot: Span[],
  rng: () => number,
  params: StrengthParams,
): Edit[] {
  const dashRe = /\s+—\s+|\s+--\s+/g;
  const all: RegExpExecArray[] = [];
  let m: RegExpExecArray | null;
  while ((m = dashRe.exec(text)) !== null) all.push(m);
  if (all.length === 0) return [];

  const words = wordCount(text);
  const budget = Math.max(1, Math.floor(words / params.emDashWordsPerDash));
  const edits: Edit[] = [];
  const used = new Set<number>();

  // Appositive pairs: " — X — " → ", X, ".
  for (let i = 0; i < all.length; i++) {
    if (used.has(i)) continue;
    for (let j = i + 1; j < all.length; j++) {
      if (used.has(j)) continue;
      const innerStart = all[i].index + all[i][0].length;
      const innerEnd = all[j].index;
      const inner: Span = { start: innerStart, end: innerEnd };
      const innerText = text.slice(innerStart, innerEnd);
      if (
        innerText.length <= 60 &&
        !/[.!?]/.test(innerText) &&
        !isProtected(inner, prot)
      ) {
        used.add(i);
        used.add(j);
        edits.push({
          start: all[i].index,
          end: all[i].index + all[i][0].length,
          replacement: ", ",
          rule: "em-dashes",
          prio: 4,
        });
        edits.push({
          start: all[j].index,
          end: all[j].index + all[j][0].length,
          replacement: ", ",
          rule: "em-dashes",
          prio: 4,
        });
        break;
      }
    }
  }

  // Surplus singles → ": " / ", " until remaining dashes ≤ budget.
  const singles = all.filter((_, i) => !used.has(i));
  const surplus = Math.max(0, singles.length - budget);
  for (const h of singles.slice(0, surplus)) {
    const span: Span = { start: h.index, end: h.index + h[0].length };
    if (isProtected(span, prot)) continue;
    edits.push({
      start: h.index,
      end: h.index + h[0].length,
      replacement: rng() < 0.5 ? ": " : ", ",
      rule: "em-dashes",
      prio: 4,
    });
  }
  return edits;
}

const SPLIT_CONJ_RE = /,\s+(and|but|so|yet)\s+/gi;

/**
 * Pass 5 — burstiness injection. Overlong uniform sentences (> 35 words)
 * may split at ", and/but/so/yet" ("A, and B." → "A. And B."). Serial
 * lists ("A, B, and C") are never split: the guards skip any ", and"
 * preceded by a nearby comma and any whose continuation clause is too
 * short to be a real clause.
 */
function passBurstiness(
  text: string,
  prot: Span[],
  rng: () => number,
  params: StrengthParams,
): Edit[] {
  const edits: Edit[] = [];
  for (const s of splitSentences(text)) {
    if (wordCount(s.text) < 35) continue;
    const conj = new RegExp(SPLIT_CONJ_RE.source, "gi");
    const candidates: RegExpExecArray[] = [];
    let m: RegExpExecArray | null;
    while ((m = conj.exec(s.text)) !== null) {
      // Serial-list guard: a comma within the last ~30 chars before the
      // match means this conjunction closes a comma list ("A, B, and C").
      const before = s.text.slice(Math.max(0, m.index - 30), m.index);
      if (/,\s*[^,\s][^,]{0,28}$/.test(before)) continue;
      // The continuation must look like a clause (≥5 words), not a tail.
      const after = s.text.slice(m.index + m[0].length);
      if (wordCount(after.split(/[.!?]/)[0]) < 5) continue;
      const absStart = s.start + m.index;
      const span: Span = { start: absStart, end: absStart + m[0].length };
      if (isProtected(span, prot)) continue;
      candidates.push(m);
    }
    if (candidates.length && rng() < params.splitProb) {
      const pick = candidates[Math.floor(rng() * candidates.length) % candidates.length];
      const absStart = s.start + pick.index;
      edits.push({
        start: absStart,
        end: absStart + pick[0].length,
        replacement: `. ${capFirst(pick[1])} `,
        rule: "burstiness",
        prio: 5,
      });
    }
  }
  return edits;
}

/* ------------------------------------------------------------------ */
/* Public entry point                                                  */
/* ------------------------------------------------------------------ */

/**
 * Humanize `text` — deterministic given (text, seed, options). Protected
 * spans are never touched; edits are applied back-to-front so offsets
 * stay valid by construction.
 */
export function humanizeText(text: string, opts: HumanizeOptions): HumanizeResult {
  if (typeof text !== "string" || text.length === 0) {
    return { text: typeof text === "string" ? text : "", changes: [] };
  }
  const strength: HumanizeStrength = STRENGTH[opts.strength] ? opts.strength : "balanced";
  const params = STRENGTH[strength];
  const rng = mulberry32(opts.seed ?? seedForText(text));
  const formal = opts.formal === true || FORMAL_MARKERS_RE.test(text);
  const prot = protectedSpans(text);

  const raw: Edit[] = [
    ...passHedgeFrames(text, prot),
    ...passTellPhrases(text, prot, rng),
    ...passConnectors(text, prot, rng, formal),
    ...passContractions(text, prot, rng, params, formal),
    ...passEmDashes(text, prot, rng, params),
    ...passBurstiness(text, prot, rng, params),
  ];

  // Overlap resolution: earliest span wins; ties resolved by pass
  // priority (earlier passes own the span), then by taking the LONGER
  // span first so hedge-frame promotion beats the contractions that
  // would otherwise land inside the removed frame.
  const sorted = [...raw].sort(
    (a, b) =>
      a.start - b.start ||
      a.prio - b.prio ||
      b.end - a.end ||
      a.rule.localeCompare(b.rule),
  );
  const kept: Edit[] = [];
  const counts = new Map<HumanizeRuleId, number>();
  let lastEnd = -1;
  for (const e of sorted) {
    if (e.start < 0 || e.end > text.length || e.start >= e.end) continue;
    if (e.start < lastEnd) continue; // overlaps a kept edit
    kept.push(e);
    lastEnd = e.end;
    counts.set(e.rule, (counts.get(e.rule) ?? 0) + 1);
  }

  let out = text;
  for (let i = kept.length - 1; i >= 0; i--) {
    const e = kept[i];
    out = out.slice(0, e.start) + e.replacement + out.slice(e.end);
  }

  return {
    text: out,
    changes: Array.from(counts.entries()).map(([rule, count]) => ({ rule, count })),
  };
}

/* ------------------------------------------------------------------ */
/* Prompt-side block (generator path)                                  */
/* ------------------------------------------------------------------ */

/**
 * System-prompt block for the local model so human cadence is produced
 * at the source (perplexity/curvature signals are properties of the
 * generator's token choices — string edits alone cannot move them).
 */
export function buildHumanizePromptBlock(): string {
  return `
Natural-cadence rules (apply to your rewritten text):
- Vary sentence length: mix short (4-8 word) sentences with longer (20-30 word) ones. Do not write sentences of near-equal length.
- Use contractions where the register allows; do not force them into formal writing.
- Prefer concrete verbs over nominalizations ("we decided" over "the decision was made to").
- Never start two consecutive sentences with the same connector (Moreover, Furthermore, However…).
- Do not use: "delve into", "plays a crucial role in", "a testament to", "in the realm of", "It is important to note that", "in today's fast-paced world", "unlock the potential".
- Avoid the rule of three ("X, Y, and Z") in every paragraph; use it sparingly.
- Keep the author's meaning exactly; these are style rules, not content rules.
`.trim();
}
