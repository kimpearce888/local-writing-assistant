/**
 * Snippets (text expansion) — the matcher module.
 *
 * A snippet maps a short shortcut (e.g. "sig") to a longer text (e.g. a
 * full signature block). When the typed text immediately before the caret
 * ends with `triggerPrefix + shortcut`, the content script (or side panel
 * editor) replaces it with the snippet content.
 *
 * MODULE BOUNDARY (see MODULE_MAP.md): the removable snippets capability
 * is THIS matcher. The snippet data schema (types, limits, sanitization,
 * id generation) is foundation code in `shared/snippet-schema.ts` — it is
 * the storage contract consumed by storage CRUD, the Options UI, and this
 * module. Removing this module stops expansion; snippet storage and the
 * Options manager keep working (proven by `npm run test:removal`).
 *
 * This module is PURE (no chrome.* APIs, no DOM) so the matcher can be
 * unit-tested in isolation and reused by the content script and the side
 * panel editor.
 */

import type { Snippet } from "../shared/snippet-schema";

/** Word-boundary class: characters that may precede a snippet trigger. */
const WORD_CHAR = /[\p{L}\p{N}_]/u;

export interface SnippetMatch {
  snippet: Snippet;
  /** Start of the matched `prefix + shortcut` run in the source text. */
  start: number;
  /** End of the matched run (== textBeforeCaret.length when matched). */
  end: number;
}

/**
 * Find the snippet that should expand at the caret.
 *
 * Matching rules (deliberately strict to avoid false positives):
 *  1. The text before the caret must END with `prefix + shortcut`
 *     (case-insensitive comparison against the normalized shortcut).
 *  2. The character BEFORE the prefix must be a word boundary: start of
 *     text, whitespace, or punctuation — "abc;sig" never expands, but
 *     "abc ;sig" and "(;sig" do.
 *  3. Longest shortcut wins when several match (e.g. "sig" vs "sig2").
 *
 * `textBeforeCaret` is expected to be the editor text up to the caret
 * (collapsed selection). `triggerPrefix` may be "" — then the boundary
 * check applies to the shortcut's first character instead.
 */
export function findSnippetMatch(
  textBeforeCaret: string,
  snippets: readonly Snippet[],
  triggerPrefix: string,
): SnippetMatch | null {
  if (!textBeforeCaret || snippets.length === 0) return null;
  const prefix = typeof triggerPrefix === "string" ? triggerPrefix : ";";
  const lower = textBeforeCaret.toLowerCase();

  // Longest-first so overlapping shortcuts resolve predictably.
  const ordered = [...snippets].sort(
    (a, b) => b.shortcut.length - a.shortcut.length,
  );

  for (const snip of ordered) {
    const full = (prefix + snip.shortcut).toLowerCase();
    if (full.length === 0) continue;
    if (!lower.endsWith(full)) continue;

    const start = lower.length - full.length;
    // Word boundary before the whole trigger run. When the prefix is
    // empty, the boundary applies directly to the shortcut itself.
    if (start > 0) {
      const prevChar = textBeforeCaret[start - 1];
      if (prevChar && WORD_CHAR.test(prevChar)) continue;
    }
    // The matched run must be the actual tail of the original text
    // (endsWith on the lowercased copy already guarantees this, but the
    // explicit check keeps the contract obvious for future edits).
    if (start + full.length !== textBeforeCaret.length) continue;
    return { snippet: snip, start, end: textBeforeCaret.length };
  }
  return null;
}
