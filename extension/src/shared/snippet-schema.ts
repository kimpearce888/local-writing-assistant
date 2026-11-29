/**
 * Snippet data schema — the shared storage contract for text-expansion
 * snippets.
 *
 * The SCHEMA (types, limits, sanitization, id generation) is foundation
 * code: it is consumed by storage (CRUD writes), the Options UI, and the
 * snippets matcher module. The MATCHER (findSnippetMatch) is the
 * removable snippets feature and lives in `src/snippets/` — see
 * DEPENDENCY_RULES.md §3 for why this split keeps the dependency
 * direction clean (foundation never imports modules).
 *
 * This file is PURE (no chrome.* APIs, no DOM).
 */

/** Limits shared by storage writes and UI validation. */
export const SNIPPET_LIMITS = {
  /** Maximum number of stored snippets (storage-bloat guard). */
  maxCount: 100,
  /** Maximum shortcut length after normalization. */
  maxShortcutLen: 32,
  /** Maximum expanded content length. */
  maxContentLen: 5000,
  /** Maximum optional display-label length. */
  maxLabelLen: 100,
} as const;

export interface Snippet {
  /** Stable id (uuid-ish, generated at write time). */
  id: string;
  /** Lowercase, whitespace-free trigger word (without the prefix). */
  shortcut: string;
  /** Text the shortcut expands to. */
  content: string;
  /** Optional human label shown in the Options list. */
  label: string;
  createdAt: number;
}

/** Raw, untrusted snippet input (Options form, import, context menu). */
export interface RawSnippetInput {
  shortcut: unknown;
  content: unknown;
  label?: unknown;
}

/**
 * Normalize a shortcut: trim, lowercase, strip ALL whitespace, collapse
 * to the allowed charset. Returns "" when nothing usable remains.
 *
 * Whitespace is STRIPPED, not rejected — a shortcut must expand as one
 * unbroken run while typing, so "my key" and "my\tkey" both save as
 * "mykey" (covered by tests/snippet-schema.test.ts). An input made of only
 * whitespace normalizes to "" and is rejected by sanitizeSnippetInput.
 */
export function normalizeShortcut(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const stripped = raw.trim().toLowerCase().replace(/\s+/g, "");
  return stripped.slice(0, SNIPPET_LIMITS.maxShortcutLen);
}

/**
 * Sanitize untrusted snippet input. Returns null when the pair is not
 * usable (empty shortcut/content, whitespace inside shortcut, over
 * limits). This is the single gate every storage write goes through —
 * mirrors validateSettings() in storage.ts.
 */
export function sanitizeSnippetInput(
  raw: RawSnippetInput,
): Pick<Snippet, "shortcut" | "content" | "label"> | null {
  const shortcut = normalizeShortcut(raw.shortcut);
  if (!shortcut) return null;
  if (typeof raw.content !== "string") return null;
  const content = raw.content.slice(0, SNIPPET_LIMITS.maxContentLen);
  if (!content.trim()) return null;
  const label =
    typeof raw.label === "string"
      ? raw.label.trim().slice(0, SNIPPET_LIMITS.maxLabelLen)
      : "";
  return { shortcut, content, label };
}

/** Generate a reasonably unique id without pulling in a uuid dep. */
export function makeSnippetId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `snip-${Date.now().toString(36)}-${rand}`;
}
