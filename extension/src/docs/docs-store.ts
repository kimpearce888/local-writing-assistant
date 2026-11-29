/**
 * Docs workspace — local document persistence.
 *
 * Documents are stored ONLY in chrome.storage.local (never sync, never
 * network). This is the deliberate, disclosed exception to the
 * "captured writing content is never persisted" rule (spec §20): Docs
 * is a user-created writing workspace — the user typed the content into
 * OUR editor and asked for it to be kept. Controls: export and
 * delete-forever live one click away in the Docs sidebar.
 *
 * Design constraints:
 *  - Every read re-validates (entries written by older versions or by
 *    hand-edited storage dumps can never poison the app).
 *  - Every write is capped: 50 documents, 200 KiB of body HTML per doc,
 *    25 version snapshots per doc — the ~10 MB local quota cannot be
 *    exhausted silently.
 *  - Body HTML is re-sanitized on save (defense in depth).
 */

import {
  decodeEntities,
  docHtmlToText,
  sanitizeDocHtml,
} from "./docs-html";
import { computeTextStats } from "../shared/analysis";

export const DOC_LIMITS = {
  maxDocs: 50,
  maxBodyHtmlChars: 200 * 1024,
  maxTitleChars: 200,
  maxVersionsPerDoc: 25,
} as const;

const KEY_INDEX = "docs:index";

export interface DocIndexEntry {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  wordCount: number;
  chars: number;
}

export interface DocBody {
  id: string;
  title: string;
  html: string;
  createdAt: number;
  updatedAt: number;
}

export interface DocVersion {
  ts: number;
  title: string;
  html: string;
  wordCount: number;
  chars: number;
}

export function makeDocId(): string {
  return `d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function sanitizeTitle(raw: unknown, fallback = "Untitled document"): string {
  const s = typeof raw === "string" ? decodeEntities(raw).replace(/\s+/g, " ").trim() : "";
  return (s || fallback).slice(0, DOC_LIMITS.maxTitleChars);
}

function sanitizeHtml(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return sanitizeDocHtml(raw.slice(0, DOC_LIMITS.maxBodyHtmlChars));
}

function measure(html: string): { wordCount: number; chars: number } {
  const text = docHtmlToText(html);
  const stats = computeTextStats(text);
  return { wordCount: stats.words, chars: text.length };
}

/* ---------------- Index ---------------- */

function validateIndex(raw: unknown): DocIndexEntry[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: DocIndexEntry[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const r = item as Record<string, unknown>;
    const id = typeof r.id === "string" && /^d_[0-9a-z_]{3,64}$/.test(r.id) ? r.id : null;
    if (!id || seen.has(id)) continue;
    const createdAt = typeof r.createdAt === "number" ? r.createdAt : Date.now();
    const updatedAt = typeof r.updatedAt === "number" ? r.updatedAt : createdAt;
    seen.add(id);
    out.push({
      id,
      title: sanitizeTitle(r.title),
      createdAt,
      updatedAt,
      wordCount: typeof r.wordCount === "number" ? Math.max(0, Math.round(r.wordCount)) : 0,
      chars: typeof r.chars === "number" ? Math.max(0, Math.round(r.chars)) : 0,
    });
  }
  out.sort((a, b) => b.updatedAt - a.updatedAt);
  return out;
}

async function readIndex(): Promise<DocIndexEntry[]> {
  const raw = await chrome.storage.local.get(KEY_INDEX);
  return validateIndex(raw[KEY_INDEX]);
}

async function writeIndex(index: DocIndexEntry[]): Promise<void> {
  const capped = index.slice(0, DOC_LIMITS.maxDocs);
  await chrome.storage.local.set({ [KEY_INDEX]: capped });
}

/** List documents, newest activity first. */
export async function listDocs(): Promise<DocIndexEntry[]> {
  return readIndex();
}

/* ---------------- Documents ---------------- */

function validateBody(id: string, raw: unknown): DocBody | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const createdAt = typeof r.createdAt === "number" ? r.createdAt : Date.now();
  const updatedAt = typeof r.updatedAt === "number" ? r.updatedAt : createdAt;
  return {
    id,
    title: sanitizeTitle(r.title),
    html: sanitizeHtml(r.html),
    createdAt,
    updatedAt,
  };
}

export async function createDoc(title?: string, html?: string): Promise<DocBody> {
  const now = Date.now();
  const body: DocBody = {
    id: makeDocId(),
    title: sanitizeTitle(title, html?.trim() ? "" : "Untitled document"),
    html: sanitizeHtml(html ?? ""),
    createdAt: now,
    updatedAt: now,
  };
  if (!body.title || body.title === "") {
    // Derive a title from the first line of content when none given.
    const firstLine = docHtmlToText(body.html).split("\n")[0]?.trim() ?? "";
    body.title = sanitizeTitle(firstLine);
  }
  const index = await readIndex();
  const m = measure(body.html);
  index.unshift({
    id: body.id,
    title: body.title,
    createdAt: now,
    updatedAt: now,
    wordCount: m.wordCount,
    chars: m.chars,
  });
  // Quota guard: when the index outgrows the cap, the OLDEST documents
  // are fully deleted (body + versions), not just hidden from the list —
  // otherwise their bodies would leak in storage forever.
  const overflow = index.slice(DOC_LIMITS.maxDocs);
  const cappedIndex = index.slice(0, DOC_LIMITS.maxDocs);
  await writeIndex(cappedIndex);
  await chrome.storage.local.set({ [`docs:doc:${body.id}`]: body });
  if (overflow.length) {
    const staleKeys = overflow.flatMap((e) => [`docs:doc:${e.id}`, `docs:ver:${e.id}`]);
    await chrome.storage.local.remove(staleKeys);
  }
  return body;
}

export async function loadDoc(id: string): Promise<DocBody | null> {
  const key = `docs:doc:${id}`;
  const raw = await chrome.storage.local.get(key);
  if (!(key in raw)) return null;
  return validateBody(id, raw[key]);
}

export async function saveDoc(
  id: string,
  patch: { title?: string; html?: string },
): Promise<DocBody | null> {
  const existing = await loadDoc(id);
  if (!existing) return null;
  const next: DocBody = {
    ...existing,
    title: patch.title !== undefined ? sanitizeTitle(patch.title, existing.title) : existing.title,
    html: patch.html !== undefined ? sanitizeHtml(patch.html) : existing.html,
    updatedAt: Date.now(),
  };
  await chrome.storage.local.set({ [`docs:doc:${id}`]: next });
  const index = await readIndex();
  const m = measure(next.html);
  const i = index.findIndex((e) => e.id === id);
  if (i >= 0) {
    index[i] = {
      ...index[i],
      title: next.title,
      updatedAt: next.updatedAt,
      wordCount: m.wordCount,
      chars: m.chars,
    };
    await writeIndex(index);
  }
  return next;
}

export async function deleteDoc(id: string): Promise<void> {
  await chrome.storage.local.remove([`docs:doc:${id}`, `docs:ver:${id}`]);
  const index = await readIndex();
  await writeIndex(index.filter((e) => e.id !== id));
}

/* ---------------- Version history ---------------- */

function validateVersions(raw: unknown): DocVersion[] {
  if (!Array.isArray(raw)) return [];
  const out: DocVersion[] = [];
  for (const item of raw.slice(0, DOC_LIMITS.maxVersionsPerDoc)) {
    if (typeof item !== "object" || item === null) continue;
    const r = item as Record<string, unknown>;
    if (typeof r.ts !== "number") continue;
    out.push({
      ts: r.ts,
      title: sanitizeTitle(r.title),
      html: sanitizeHtml(r.html),
      wordCount: typeof r.wordCount === "number" ? Math.max(0, Math.round(r.wordCount)) : 0,
      chars: typeof r.chars === "number" ? Math.max(0, Math.round(r.chars)) : 0,
    });
  }
  out.sort((a, b) => b.ts - a.ts);
  return out;
}

export async function listVersions(id: string): Promise<DocVersion[]> {
  const key = `docs:ver:${id}`;
  const raw = await chrome.storage.local.get(key);
  return validateVersions(raw[key]);
}

/**
 * Push a snapshot of the CURRENT body. Oldest snapshots are pruned past
 * the cap. Consecutive identical snapshots are not stored twice.
 */
export async function snapshotDoc(id: string): Promise<DocVersion[]> {
  const body = await loadDoc(id);
  if (!body) return listVersions(id);
  const key = `docs:ver:${id}`;
  const raw = await chrome.storage.local.get(key);
  const versions = validateVersions(raw[key]);
  const m = measure(body.html);
  if (versions.length && versions[0].html === body.html) {
    return versions; // no change since the last snapshot
  }
  versions.unshift({
    ts: Date.now(),
    title: body.title,
    html: body.html,
    wordCount: m.wordCount,
    chars: m.chars,
  });
  const capped = versions.slice(0, DOC_LIMITS.maxVersionsPerDoc);
  await chrome.storage.local.set({ [key]: capped });
  return capped;
}

/**
 * Restore a snapshot by ts. The CURRENT content is snapshotted first so
 * a restore is always reversible.
 */
export async function restoreVersion(id: string, ts: number): Promise<DocBody | null> {
  const versions = await listVersions(id);
  const v = versions.find((x) => x.ts === ts);
  if (!v) return null;
  await snapshotDoc(id);
  return saveDoc(id, { title: v.title, html: v.html });
}

/* ---------------- Import ---------------- */

export interface ImportResult {
  ok: boolean;
  doc: DocBody | null;
  error?: string;
}

const MAX_IMPORT_CHARS = 2_000_000;

/**
 * Create a document from imported file content. `.html` is sanitized
 * (scripts/handlers/foreign content never survive); `.md`/`.txt` are
 * converted: ATX headings, lists, blockquotes, bold/italic/code spans,
 * fenced code blocks; everything else becomes paragraphs.
 */
export async function importDoc(fileName: string, content: string): Promise<ImportResult> {
  const name = String(fileName ?? "").toLowerCase();
  const text = typeof content === "string" ? content.slice(0, MAX_IMPORT_CHARS) : "";
  if (!text.trim()) return { ok: false, doc: null, error: "File is empty." };

  let html = "";
  let title = "";
  if (name.endsWith(".html") || name.endsWith(".htm")) {
    // Take the body-ish portion, then sanitize.
    const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(text);
    html = sanitizeDocHtml(bodyMatch ? bodyMatch[1] : text);
    const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(text);
    if (t) title = decodeEntities(t[1]).trim();
  } else if (name.endsWith(".md") || name.endsWith(".markdown") || name.endsWith(".txt")) {
    html = markdownToDocHtml(text);
  } else {
    return {
      ok: false,
      doc: null,
      error: "Unsupported file type. Supported: .txt, .md, .html",
    };
  }
  if (!html.trim()) return { ok: false, doc: null, error: "Nothing importable found in file." };
  const doc = await createDoc(title || undefined, html);
  return { ok: true, doc };
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Inline markdown → HTML (bold, italic, code, links). Deliberately
 *  conservative: no raw HTML passthrough. */
function mdInlineToHtml(s: string): string {
  let h = esc(s);
  h = h.replace(/`([^`]+)`/g, "<code>$1</code>");
  h = h.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  h = h.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  h = h.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  h = h.replace(/_([^_]+)_/g, "<em>$1</em>");
  h = h.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|mailto:[^)\s]+)\)/g, '<a href="$2">$1</a>');
  return h;
}

/** Lightweight Markdown → document HTML for import. */
export function markdownToDocHtml(md: string): string {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let para: string[] = [];
  let listType: "ul" | "ol" | null = null;
  let inFence = false;
  let fenceLines: string[] = [];
  let inQuote = false;
  let quoteLines: string[] = [];

  const closePara = () => {
    if (para.length) {
      out.push(`<p>${mdInlineToHtml(para.join(" ").trim())}</p>`);
      para = [];
    }
  };
  const closeList = () => {
    if (listType) {
      out.push(`</${listType}>`);
      listType = null;
    }
  };
  const closeQuote = () => {
    if (inQuote) {
      out.push(`<blockquote><p>${mdInlineToHtml(quoteLines.join(" ").trim())}</p></blockquote>`);
      quoteLines = [];
      inQuote = false;
    }
  };

  for (const line of lines) {
    if (/^```/.test(line.trim())) {
      if (inFence) {
        closePara();
        closeList();
        closeQuote();
        out.push(`<pre><code>${esc(fenceLines.join("\n"))}</code></pre>`);
        fenceLines = [];
        inFence = false;
      } else {
        closePara();
        closeList();
        closeQuote();
        inFence = true;
      }
      continue;
    }
    if (inFence) {
      fenceLines.push(line);
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      closePara();
      closeList();
      closeQuote();
      const level = heading[1].length;
      out.push(`<h${level}>${mdInlineToHtml(heading[2].trim())}</h${level}>`);
      continue;
    }
    const quote = /^>\s?(.*)$/.exec(line);
    if (quote) {
      closePara();
      closeList();
      inQuote = true;
      quoteLines.push(quote[1]);
      continue;
    }
    const ul = /^\s*[-*+]\s+(.*)$/.exec(line);
    const ol = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
    if (ul || ol) {
      closePara();
      closeQuote();
      const want: "ul" | "ol" = ul ? "ul" : "ol";
      if (listType !== want) {
        closeList();
        out.push(`<${want}>`);
        listType = want;
      }
      out.push(`<li>${mdInlineToHtml((ul ? ul[1] : ol![2]).trim())}</li>`);
      continue;
    }
    if (!line.trim()) {
      closePara();
      closeList();
      closeQuote();
      continue;
    }
    closeList();
    closeQuote();
    para.push(line.trim());
  }
  if (inFence && fenceLines.length) {
    out.push(`<pre><code>${esc(fenceLines.join("\n"))}</code></pre>`);
  }
  closePara();
  closeList();
  closeQuote();
  return out.join("");
}
