/**
 * Tests for shared/docs-store.ts — local document persistence.
 *
 * Runs against an in-memory chrome.storage.local stub: the module must
 * behave identically on the stub and in the extension (same validate +
 * cap logic).
 */

import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createDoc,
  deleteDoc,
  DOC_LIMITS,
  importDoc,
  listDocs,
  listVersions,
  loadDoc,
  restoreVersion,
  saveDoc,
  snapshotDoc,
} from "../extension/src/shared/docs-store";

type Store = Map<string, unknown>;

function installChromeStub(store: Store): void {
  const api = {
    async get(key: string | string[] | null) {
      const out: Record<string, unknown> = {};
      const wanted = key === null ? [...store.keys()] : typeof key === "string" ? [key] : key;
      for (const k of wanted) if (store.has(k)) out[k] = store.get(k);
      return out;
    },
    async set(items: Record<string, unknown>) {
      for (const [k, v] of Object.entries(items)) store.set(k, v);
    },
    async remove(keys: string | string[]) {
      for (const k of typeof keys === "string" ? [keys] : keys) store.delete(k);
    },
  };
  (globalThis as Record<string, unknown>).chrome = {
    storage: { local: api },
    runtime: {},
  };
}

describe("docs-store", () => {
  let store: Store;
  beforeAll(() => {
    store = new Map();
    installChromeStub(store);
  });
  beforeEach(() => {
    store.clear();
  });

  it("creates a document, indexes it, and loads it back", async () => {
    const doc = await createDoc("My doc", "<p>hello world</p>");
    expect(doc.id).toMatch(/^d_[0-9a-z_]+$/);
    const loaded = await loadDoc(doc.id);
    expect(loaded?.title).toBe("My doc");
    expect(loaded?.html).toBe("<p>hello world</p>");
    const index = await listDocs();
    expect(index).toHaveLength(1);
    expect(index[0].wordCount).toBe(2);
  });

  it("derives a title from the first content line when none is given", async () => {
    const doc = await createDoc(undefined, "<p>Quarterly report draft</p>");
    expect(doc.title).toBe("Quarterly report draft");
    const empty = await createDoc();
    expect(empty.title).toBe("Untitled document");
  });

  it("sanitizes stored HTML on write and read", async () => {
    const doc = await createDoc("x", "<p>ok</p><script>alert(1)</script>");
    expect(doc.html).toBe("<p>ok</p>");
    const loaded = await loadDoc(doc.id);
    expect(loaded?.html).not.toContain("script");
  });

  it("saveDoc updates body + index; listDocs sorts by recency", async () => {
    const a = await createDoc("Alpha", "<p>aaa</p>");
    await new Promise((r) => setTimeout(r, 15));
    const b = await createDoc("Beta", "<p>bbb</p>");
    let index = await listDocs();
    expect(index[0].id).toBe(b.id);
    await new Promise((r) => setTimeout(r, 15));
    await saveDoc(a.id, { html: "<p>aaa2</p>", title: "Alpha 2" });
    index = await listDocs();
    expect(index[0].id).toBe(a.id);
    expect(index[0].title).toBe("Alpha 2");
    expect(index[0].wordCount).toBe(1);
    const loaded = await loadDoc(a.id);
    expect(loaded?.title).toBe("Alpha 2");
  });

  it("deleteDoc removes body, versions and index entry", async () => {
    const doc = await createDoc("Doomed", "<p>bye</p>");
    await snapshotDoc(doc.id);
    expect(await listVersions(doc.id)).toHaveLength(1);
    await deleteDoc(doc.id);
    expect(await loadDoc(doc.id)).toBeNull();
    expect(await listVersions(doc.id)).toHaveLength(0);
    expect(await listDocs()).toHaveLength(0);
  });

  it("snapshots versions, dedupes consecutive identical snapshots, caps at 25", async () => {
    const doc = await createDoc("V", "<p>v1</p>");
    await snapshotDoc(doc.id);
    const same = await snapshotDoc(doc.id); // unchanged → no new snapshot
    expect(same).toHaveLength(1);
    for (let i = 2; i <= 30; i++) {
      await saveDoc(doc.id, { html: `<p>v${i}</p>` });
      await snapshotDoc(doc.id);
    }
    const versions = await listVersions(doc.id);
    expect(versions.length).toBe(DOC_LIMITS.maxVersionsPerDoc);
    expect(versions[0].html).toBe("<p>v30</p>"); // newest first
    expect(versions[versions.length - 1].html).toBe("<p>v6</p>"); // oldest pruned
  });

  it("restoreVersion snapshots the current state first and restores", async () => {
    const doc = await createDoc("R", "<p>one</p>");
    await snapshotDoc(doc.id);
    await saveDoc(doc.id, { html: "<p>two</p>" });
    const versions = await listVersions(doc.id);
    const firstTs = versions[versions.length - 1].ts; // the "one" snapshot
    await restoreVersion(doc.id, firstTs);
    const loaded = await loadDoc(doc.id);
    expect(loaded?.html).toBe("<p>one</p>");
    // The pre-restore state ("two") must be recoverable as the newest snapshot.
    const after = await listVersions(doc.id);
    expect(after[0].html).toBe("<p>two</p>");
  });

  it("importDoc handles .txt, .md, sanitized .html and rejects others", async () => {
    const txt = await importDoc("notes.txt", "line one\nline two");
    expect(txt.ok).toBe(true);
    expect(txt.doc?.html).toContain("line one");

    const md = await importDoc("notes.md", "# Head\n\n- a\n- b\n\nSome **bold**.");
    expect(md.ok).toBe(true);
    expect(md.doc?.html).toContain("<h1>Head</h1>");
    expect(md.doc?.html).toContain("<strong>bold</strong>");

    const html = await importDoc("page.html", "<html><head><title>T</title></head><body><p>body text</p><script>bad()</script></body></html>");
    expect(html.ok).toBe(true);
    expect(html.doc?.title).toBe("T");
    expect(html.doc?.html).toContain("body text");
    expect(html.doc?.html).not.toContain("script");

    const bad = await importDoc("thing.docx", "MZ...");
    expect(bad.ok).toBe(false);
    expect(bad.error).toContain("Unsupported");

    const empty = await importDoc("empty.txt", "   ");
    expect(empty.ok).toBe(false);
  });

  it("caps the index at maxDocs and deletes overflow bodies entirely", async () => {
    let firstId = "";
    for (let i = 0; i < DOC_LIMITS.maxDocs + 3; i++) {
      const d = await createDoc(`Doc ${i}`, `<p>d${i}</p>`);
      if (i === 0) firstId = d.id;
    }
    const index = await listDocs();
    expect(index.length).toBe(DOC_LIMITS.maxDocs);
    // The very first document fell off the end and must be GONE, not orphaned.
    expect(await loadDoc(firstId)).toBeNull();
    expect([...store.keys()].some((k) => k.startsWith(`docs:doc:${firstId}`))).toBe(false);
  });
});
