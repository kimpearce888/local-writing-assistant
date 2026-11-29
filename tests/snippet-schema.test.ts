/**
 * Unit tests for the snippet data SCHEMA (foundation code in
 * `shared/snippet-schema.ts`) — shortcut normalization, input
 * sanitization, and id generation that storage writes and the Options
 * UI rely on.
 *
 * The matcher's own suite is tests/snippets.test.ts (module-owned).
 */

import { describe, expect, it } from "vitest";
import {
  SNIPPET_LIMITS,
  makeSnippetId,
  normalizeShortcut,
  sanitizeSnippetInput,
} from "../extension/src/shared/snippet-schema";

describe("normalizeShortcut", () => {
  it("trims, lowercases, and strips all whitespace", () => {
    expect(normalizeShortcut("  SIG ")).toBe("sig");
    expect(normalizeShortcut("my\t key")).toBe("mykey");
  });

  it("rejects non-strings and empty results", () => {
    expect(normalizeShortcut(42)).toBe("");
    expect(normalizeShortcut(null)).toBe("");
    expect(normalizeShortcut("   ")).toBe("");
  });

  it("caps length to the limit", () => {
    const long = "a".repeat(50);
    expect(normalizeShortcut(long).length).toBe(SNIPPET_LIMITS.maxShortcutLen);
  });
});

describe("sanitizeSnippetInput", () => {
  it("accepts a valid pair and normalizes the shortcut", () => {
    const out = sanitizeSnippetInput({ shortcut: " Sig ", content: "Best regards,\nKim" });
    expect(out).not.toBeNull();
    expect(out?.shortcut).toBe("sig");
    expect(out?.content).toBe("Best regards,\nKim");
    expect(out?.label).toBe("");
  });

  it("rejects empty shortcut, non-string content, and blank content", () => {
    expect(sanitizeSnippetInput({ shortcut: "", content: "x" })).toBeNull();
    expect(sanitizeSnippetInput({ shortcut: "sig", content: 123 })).toBeNull();
    expect(sanitizeSnippetInput({ shortcut: "sig", content: "   " })).toBeNull();
  });

  it("trims the label and caps content length", () => {
    const out = sanitizeSnippetInput({
      shortcut: "sig",
      content: "x".repeat(SNIPPET_LIMITS.maxContentLen + 500),
      label: "  my label  ",
    });
    expect(out?.content.length).toBe(SNIPPET_LIMITS.maxContentLen);
    expect(out?.label).toBe("my label");
  });
});

describe("makeSnippetId", () => {
  it("produces unique, prefixed ids", () => {
    const a = makeSnippetId();
    const b = makeSnippetId();
    expect(a).not.toBe(b);
    expect(a.startsWith("snip-")).toBe(true);
  });
});
