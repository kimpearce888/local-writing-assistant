/**
 * Unit tests for the snippets (text expansion) MODULE — the pure matcher
 * (`src/snippets/`) that the content script and side panel rely on.
 *
 * The snippet data schema (types, limits, sanitization, id generation)
 * is foundation code and has its own suite: tests/snippet-schema.test.ts.
 * This split mirrors the module split — see MODULE_MAP.md.
 */

import { describe, expect, it } from "vitest";
import { findSnippetMatch } from "../extension/src/snippets";
import type { Snippet } from "../extension/src/shared/snippet-schema";

function snip(shortcut: string, content = `EXPANDED-${shortcut}`, label = ""): Snippet {
  return { id: `id-${shortcut}`, shortcut, content, label, createdAt: 0 };
}

describe("findSnippetMatch", () => {
  const snippets = [snip("sig", "SIGNATURE"), snip("sig2", "SIGNATURE-TWO"), snip("addr", "ADDRESS")];

  it("matches the full trigger run at the end of the text", () => {
    const m = findSnippetMatch("hello ;sig", snippets, ";");
    expect(m).not.toBeNull();
    expect(m?.snippet.content).toBe("SIGNATURE");
    expect(m?.start).toBe(6);
    expect(m?.end).toBe(10);
  });

  it("is case-insensitive on the typed shortcut", () => {
    expect(findSnippetMatch("hello ;SIG", snippets, ";")?.snippet.content).toBe("SIGNATURE");
    expect(findSnippetMatch("hello ;SiG", snippets, ";")?.snippet.content).toBe("SIGNATURE");
  });

  it("never matches mid-word (word boundary before the prefix)", () => {
    expect(findSnippetMatch("abc;sig", snippets, ";")).toBeNull();
    expect(findSnippetMatch("abc;addr", snippets, ";")).toBeNull();
  });

  it("matches after whitespace, punctuation, and at text start", () => {
    expect(findSnippetMatch("abc ;sig", snippets, ";")).not.toBeNull();
    expect(findSnippetMatch("abc(;addr", snippets, ";")).not.toBeNull();
    expect(findSnippetMatch(";sig", snippets, ";")).not.toBeNull();
  });

  it("prefers the longest shortcut when several match", () => {
    expect(findSnippetMatch("hello ;sig2", snippets, ";")?.snippet.content).toBe("SIGNATURE-TWO");
  });

  it("supports an empty trigger prefix with boundary on the shortcut itself", () => {
    const s = [snip("br", "Best regards")];
    // Mid-word: the character before the run is a letter — never expands.
    expect(findSnippetMatch("abrabr", s, "")).toBeNull();
    // After whitespace / punctuation / at text start — expands.
    expect(findSnippetMatch("thanks br", s, "")?.snippet.content).toBe("Best regards");
    expect(findSnippetMatch("(br", s, "")?.snippet.content).toBe("Best regards");
    expect(findSnippetMatch("br", s, "")?.snippet.content).toBe("Best regards");
    // The run must be the actual tail of the text.
    expect(findSnippetMatch("abrabr ", s, "")).toBeNull();
    expect(findSnippetMatch("br)", s, "")).toBeNull();
  });

  it("returns null for empty text, empty list, or no match", () => {
    expect(findSnippetMatch("", snippets, ";")).toBeNull();
    expect(findSnippetMatch("hello ;sig", [], ";")).toBeNull();
    expect(findSnippetMatch("hello ;nope", snippets, ";")).toBeNull();
    // A prefix alone never matches.
    expect(findSnippetMatch("hello ;", snippets, ";")).toBeNull();
  });

  it("handles multi-character prefixes", () => {
    expect(findSnippetMatch("hello @@sig", snippets, "@@")?.snippet.content).toBe("SIGNATURE");
    expect(findSnippetMatch("hello @@sig", snippets, ";")).toBeNull();
  });

  it("treats non-string prefix defensively", () => {
    expect(findSnippetMatch("hello ;sig", snippets, undefined as unknown as string)?.snippet.content).toBe(
      "SIGNATURE",
    );
  });
});
