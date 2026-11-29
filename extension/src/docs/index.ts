/**
 * LWD Docs — full-page writing workspace entry.
 *
 * Three-pane layout: document sidebar / rich-text editor / assist panel
 * (Review · AI Assist · Humanize). Everything AI runs through the
 * service worker's generic handlers (`side-panel-*`), so validation,
 * prompt building, caching, and the humanizer stay in ONE code path
 * shared with the side panel. All persistence is local
 * (chrome.storage.local) via shared/docs-store.ts.
 *
 * Outside the extension runtime (plain browser tab) the page degrades
 * to demo mode: an in-memory storage shim keeps it functional, and AI
 * actions surface a clear error instead of pretending to work.
 */

import {
  createDoc,
  deleteDoc,
  DOC_LIMITS,
  DocIndexEntry,
  importDoc,
  listDocs,
  listVersions,
  loadDoc,
  restoreVersion,
  saveDoc,
  snapshotDoc,
} from "../shared/docs-store";
import {
  buildDocx,
  docHtmlToMarkdown,
  docHtmlToText,
  sanitizeDocHtml,
  wrapStandaloneHtml,
} from "../shared/docs-html";
import { computeAiLikeness } from "./signal";
import { computeTextStats } from "../shared/analysis";
import { computeScoreBreakdown, scoreBand } from "../shared/score";
import { localCheck } from "../shared/local-check";
import { humanizeText, seedForText } from "../shared/humanize";
import {
  ANALYSIS_OPERATIONS,
  DEFAULT_SETTINGS,
  ExtensionSettings,
  Issue,
  RewriteOperation,
} from "../shared/types";
import { createPerKeyDebouncer } from "../shared/debounce";
import { getSettings, saveSettings } from "../shared/storage";

const $ = (id: string) => document.getElementById(id) as HTMLElement | null;

/* ------------------------------------------------------------------ */
/* Runtime shims (demo mode outside the extension)                     */
/* ------------------------------------------------------------------ */

interface KVStore {
  get(key: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

function memoryStore(): KVStore {
  const mem = new Map<string, unknown>();
  return {
    async get(key) {
      const out: Record<string, unknown> = {};
      const wanted =
        key === null
          ? [...mem.keys()]
          : typeof key === "string"
            ? [key]
            : key;
      for (const k of wanted) if (mem.has(k)) out[k] = mem.get(k);
      return out;
    },
    async set(items) {
      for (const [k, v] of Object.entries(items)) mem.set(k, v);
    },
    async remove(keys) {
      for (const k of typeof keys === "string" ? [keys] : keys) mem.delete(k);
    },
  };
}

/** True when the real extension APIs are present (not the demo shim). */
let hasExtensionRuntime = true;

function installDemoShimIfNeeded(): void {
  const g = globalThis as unknown as { chrome?: { storage?: { local?: unknown }; runtime?: unknown } };
  if (g.chrome?.storage?.local) return;
  hasExtensionRuntime = false;
  const store = memoryStore();
  g.chrome = {
    ...g.chrome,
    storage: { local: store },
    runtime: {},
  };
}

async function storageGet(key: string): Promise<unknown> {
  const raw = await chrome.storage.local.get(key);
  return raw[key];
}

async function storageSet(key: string, value: unknown): Promise<void> {
  await chrome.storage.local.set({ [key]: value });
}

async function swSend<T>(msg: Record<string, unknown>): Promise<T | null> {
  if (!hasExtensionRuntime) return null;
  try {
    return (await chrome.runtime.sendMessage(msg)) as T;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

let settings: ExtensionSettings = { ...DEFAULT_SETTINGS };
let docs: DocIndexEntry[] = [];
let currentId: string | null = null;
let dirty = false;
let localIssues: Issue[] = [];
let aiIssues: Issue[] = [];
/** Saved caret/selection range captured when an AI/humanize op starts. */
let savedRange: Range | null = null;
/** Saved selection text + whether the scope was a selection. */
let savedScope: { text: string; wasSelection: boolean } | null = null;

const autosaver = createPerKeyDebouncer(() => 800);
const analyzer = createPerKeyDebouncer(() => 700);

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function toast(message: string, isError = false): void {
  const t = $("toast");
  if (!t) return;
  t.textContent = message;
  t.classList.toggle("error", isError);
  t.classList.add("show");
  window.clearTimeout((t as HTMLElement & { _timer?: number })._timer);
  (t as HTMLElement & { _timer?: number })._timer = window.setTimeout(() => {
    t.classList.remove("show");
  }, 2600);
}

function timeAgo(ts: number): string {
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function slugifyTitle(title: string): string {
  const s = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return (s || "document").slice(0, 80);
}

function download(fileName: string, blob: Blob): void {
  const a = document.createElement("a");
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/* ------------------------------------------------------------------ */
/* Text-node range mapping (issue application)                         */
/* ------------------------------------------------------------------ */

interface TextMap {
  text: string;
  ranges: Array<{ start: number; end: number; node: Text }>;
}

function buildTextMap(root: Node): TextMap {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textParts: string[] = [];
  const ranges: TextMap["ranges"] = [];
  let offset = 0;
  let node: Node | null;
  while ((node = walker.nextNode()) !== null) {
    const t = node as Text;
    textParts.push(t.data);
    ranges.push({ start: offset, end: offset + t.data.length, node: t });
    offset += t.data.length;
  }
  return { text: textParts.join(""), ranges };
}

/**
 * Find a DOM range covering the FIRST occurrence of `original` at or
 * after the occurrence nearest to `hintOffset` (offsets from the
 * analysis text, which may include block separators the DOM does not).
 * Returns null when the original text no longer exists (stale card).
 */
function findRangeForOriginal(root: Node, original: string, hintOffset: number): Range | null {
  if (!original.trim()) return null;
  const map = buildTextMap(root);
  const positions: number[] = [];
  let idx = map.text.indexOf(original);
  while (idx >= 0) {
    positions.push(idx);
    idx = map.text.indexOf(original, idx + 1);
  }
  if (!positions.length) return null;
  const scale = map.text.length > 0 ? hintOffset / Math.max(1, docLenHint) : 0;
  const hint = Math.min(map.text.length, Math.round(scale * map.text.length));
  let best = positions[0];
  let bestDist = Infinity;
  for (const p of positions) {
    const d = Math.abs(p - hint);
    if (d < bestDist) {
      bestDist = d;
      best = p;
    }
  }
  const end = best + original.length;
  const startNode = map.ranges.find((r) => best >= r.start && best < r.end);
  const endNode = map.ranges.find((r) => end > r.start && end <= r.end);
  if (!startNode || !endNode) return null;
  const range = document.createRange();
  range.setStart(startNode.node, best - startNode.start);
  range.setEnd(endNode.node, end - endNode.start);
  return range;
}

/** Length hint of the last analyzed text (for hint scaling). */
let docLenHint = 1;

function replaceRange(range: Range, replacement: string): boolean {
  const sel = window.getSelection();
  if (!sel) return false;
  sel.removeAllRanges();
  sel.addRange(range);
  return document.execCommand("insertText", false, replacement);
}

/* ------------------------------------------------------------------ */
/* Document list (sidebar)                                             */
/* ------------------------------------------------------------------ */

async function refreshDocList(): Promise<void> {
  docs = await listDocs();
  renderDocList();
}

function renderDocList(): void {
  const list = $("docList");
  if (!list) return;
  const query = (($("docSearch") as HTMLInputElement | null)?.value ?? "").toLowerCase();
  list.textContent = "";
  const filtered = query
    ? docs.filter((d) => d.title.toLowerCase().includes(query))
    : docs;
  if (!filtered.length) {
    const empty = document.createElement("li");
    empty.className = "doc-list-empty";
    empty.textContent = query ? "No documents match." : "No documents yet — create one.";
    list.appendChild(empty);
  }
  for (const d of filtered) {
    const li = document.createElement("li");
    li.className = "doc-item" + (d.id === currentId ? " active" : "");
    li.dataset.id = d.id;
    li.tabIndex = 0;
    li.setAttribute("role", "button");
    li.setAttribute("aria-label", `Open ${d.title}`);

    const main = document.createElement("div");
    main.className = "doc-item-main";
    const titleEl = document.createElement("div");
    titleEl.className = "doc-item-title";
    titleEl.textContent = d.title;
    const meta = document.createElement("div");
    meta.className = "doc-item-meta";
    meta.textContent = `${d.wordCount} words · ${timeAgo(d.updatedAt)}`;
    main.append(titleEl, meta);

    const del = document.createElement("button");
    del.type = "button";
    del.className = "doc-item-del";
    del.textContent = "×";
    del.title = "Delete document";
    del.setAttribute("aria-label", `Delete ${d.title}`);
    del.addEventListener("click", (e) => {
      e.stopPropagation();
      void handleDeleteDoc(d.id, d.title);
    });

    li.append(main, del);
    li.addEventListener("click", () => void openDoc(d.id));
    li.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        void openDoc(d.id);
      }
    });
    list.appendChild(li);
  }
  const info = $("storageInfo");
  if (info) {
    info.textContent = `${docs.length}/${DOC_LIMITS.maxDocs} documents · local only`;
  }
}

async function handleDeleteDoc(id: string, title: string): Promise<void> {
  if (!window.confirm(`Delete “${title}”? This cannot be undone.`)) return;
  await deleteDoc(id);
  if (currentId === id) {
    currentId = null;
    const next = (await listDocs())[0];
    if (next) await openDoc(next.id);
    else {
      const doc = await createDoc();
      await refreshDocList();
      await openDoc(doc.id);
    }
  } else {
    await refreshDocList();
  }
  toast("Document deleted");
}

async function openDoc(id: string): Promise<void> {
  if (dirty && currentId) await saveNow();
  const doc = await loadDoc(id);
  if (!doc) {
    await refreshDocList();
    return;
  }
  currentId = doc.id;
  const editor = $("editor") as HTMLElement | null;
  const titleInput = $("docTitle") as HTMLInputElement | null;
  if (editor) editor.innerHTML = sanitizeDocHtml(doc.html); // storage layer sanitized too — belt and braces
  if (titleInput) titleInput.value = doc.title;
  localIssues = [];
  aiIssues = [];
  dirty = false;
  setSaveState("Saved · just now");
  await storageSet("docs:last", doc.id);
  renderDocList();
  runLiveAnalysis();
  const offlineChip = $("offlineChip");
  if (offlineChip) offlineChip.hidden = true;
  editor?.focus();
}

async function handleNewDoc(): Promise<void> {
  const doc = await createDoc();
  await refreshDocList();
  await openDoc(doc.id);
  toast("New document created");
}

/* ------------------------------------------------------------------ */
/* Saving + autosave                                                   */
/* ------------------------------------------------------------------ */

function setSaveState(label: string): void {
  const chip = $("saveState");
  if (chip) chip.textContent = label;
}

async function saveNow(): Promise<void> {
  if (!currentId) return;
  const editor = $("editor") as HTMLElement | null;
  const titleInput = $("docTitle") as HTMLInputElement | null;
  if (!editor) return;
  await saveDoc(currentId, {
    html: editor.innerHTML,
    ...(titleInput?.value !== undefined ? { title: titleInput.value } : {}),
  });
  dirty = false;
  setSaveState(`Saved · ${timeAgo(Date.now())}`);
  await refreshDocList();
}

/* ------------------------------------------------------------------ */
/* Live analysis: stats + local issues + score                         */
/* ------------------------------------------------------------------ */

function docText(): string {
  const editor = $("editor") as HTMLElement | null;
  return editor ? docHtmlToText(editor.innerHTML) : "";
}

function runLiveAnalysis(): void {
  const text = docText();
  docLenHint = Math.max(1, text.length);
  const stats = computeTextStats(text);
  const wc = $("docWords");
  if (wc) wc.textContent = `${stats.words} words`;
  const rt = $("readTime");
  if (rt) rt.textContent = `${stats.readingMinutes} min read`;

  localIssues = settings.enableLocalChecks
    ? localCheck(text, {
        spelling: settings.checkSpelling,
        grammar: settings.checkGrammar,
        punctuation: settings.checkPunctuation,
      }).filter((i) => i.confidence >= settings.minConfidence)
    : [];
  renderIssues();
  renderScore(text);
  if (activePanel === "humanize") renderSignal(text);
}

function renderScore(text: string): void {
  const dash = $("scoreDashboard");
  if (!dash) return;
  const score = computeScoreBreakdown(text, [...localIssues, ...aiIssues]);
  dash.textContent = "";
  const overall = document.createElement("div");
  overall.className = "score-overall";
  const num = document.createElement("span");
  num.className = `score-overall-num band-${scoreBand(score.overall)}`;
  num.textContent = String(score.overall);
  const cap = document.createElement("span");
  cap.className = "score-overall-label";
  cap.textContent = "Overall — Correctness · Clarity · Engagement · Delivery";
  overall.append(num, cap);
  dash.appendChild(overall);
  const rows: Array<[string, number]> = [
    ["Correctness", score.correctness],
    ["Clarity", score.clarity],
    ["Engagement", score.engagement],
    ["Delivery", score.delivery],
  ];
  for (const [label, value] of rows) {
    const row = document.createElement("div");
    row.className = "score-row";
    const l = document.createElement("span");
    l.className = "score-label";
    l.textContent = label;
    const v = document.createElement("span");
    v.className = "score-value";
    v.textContent = String(value);
    const bar = document.createElement("div");
    bar.className = "score-bar";
    const fill = document.createElement("div");
    fill.className = `score-fill band-${scoreBand(value)}`;
    fill.style.width = `${Math.max(0, Math.min(100, value))}%`;
    bar.appendChild(fill);
    row.append(l, bar, v);
    dash.appendChild(row);
  }
}

/* ------------------------------------------------------------------ */
/* Issue cards (local + AI)                                            */
/* ------------------------------------------------------------------ */

function allIssues(): Issue[] {
  const seen = new Set<string>();
  const out: Issue[] = [];
  for (const i of [...localIssues, ...aiIssues]) {
    const key = `${i.original}|${i.category}|${i.replacement}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(i);
  }
  return out;
}

function renderIssues(): void {
  const list = $("issuesList");
  const count = $("issueCount");
  const empty = $("issuesEmpty");
  if (!list || !count || !empty) return;
  const issues = allIssues();
  count.textContent = String(issues.length);
  list.textContent = "";
  empty.hidden = issues.length > 0;
  for (const issue of issues) {
    const li = document.createElement("li");
    li.className = "issue-card";
    li.dataset.issueId = issue.id;

    const pill = document.createElement("span");
    pill.className = "issue-pill";
    pill.dataset.cat = issue.category;
    pill.setAttribute("aria-hidden", "true");
    pill.textContent = issue.category.replace("_", " ");
    const sr = document.createElement("span");
    sr.className = "sr-only";
    sr.textContent = issue.category;

    const expl = document.createElement("p");
    expl.className = "issue-explanation";
    expl.textContent = issue.explanation;

    const row = document.createElement("div");
    row.className = "issue-row";
    const orig = document.createElement("span");
    orig.className = "issue-original";
    orig.textContent = issue.original;
    const arrow = document.createElement("span");
    arrow.className = "issue-arrow";
    arrow.textContent = "→";
    const edit = document.createElement("input");
    edit.type = "text";
    edit.className = "issue-edit";
    edit.value = issue.replacement;
    edit.setAttribute("aria-label", `Replacement for ${issue.original}`);
    row.append(orig, arrow, edit);

    const actions = document.createElement("div");
    actions.className = "issue-row";
    const apply = document.createElement("button");
    apply.type = "button";
    apply.className = "primary";
    apply.textContent = "Apply";
    const dismiss = document.createElement("button");
    dismiss.type = "button";
    dismiss.textContent = "Dismiss";
    apply.addEventListener("click", () => void applyIssue(issue, edit.value));
    dismiss.addEventListener("click", () => {
      removeIssue(issue.id);
      renderIssues();
      renderScore(docText());
    });
    actions.append(apply, dismiss);

    li.append(pill, sr, expl, row, actions);
    list.appendChild(li);
  }
}

function removeIssue(id: string): void {
  localIssues = localIssues.filter((i) => i.id !== id);
  aiIssues = aiIssues.filter((i) => i.id !== id);
}

async function applyIssue(issue: Issue, replacement: string): Promise<void> {
  const editor = $("editor") as HTMLElement | null;
  if (!editor || !currentId) return;
  const text = docText();
  const hint = text.indexOf(issue.original);
  const range = findRangeForOriginal(editor, issue.original, hint >= 0 ? hint : 0);
  if (!range) {
    toast("Original text not found — it may have changed.", true);
    return;
  }
  void snapshotDoc(currentId); // reversible safety net
  editor.focus();
  const ok = replaceRange(range, replacement);
  if (!ok) {
    toast("Could not apply the change.", true);
    return;
  }
  removeIssue(issue.id);
  renderIssues();
  dirty = true;
  setSaveState("Editing…");
  autosaver.schedule("save", () => void saveNow());
  analyzer.schedule("live", runLiveAnalysis);
  toast("Suggestion applied");
}

/* ------------------------------------------------------------------ */
/* AI check (Review tab)                                               */
/* ------------------------------------------------------------------ */

async function runAiCheck(): Promise<void> {
  const text = docText();
  if (!text.trim()) {
    toast("Nothing to check yet — write something first.", true);
    return;
  }
  const btn = $("aiCheckBtn") as HTMLButtonElement | null;
  if (btn) btn.disabled = true;
  try {
    const res = await swSend<{
      ok: boolean;
      issues?: Issue[];
      analyzedText?: string;
      offline?: boolean;
      error?: string;
    }>({ type: "side-panel-check-text", text });
    if (!res) {
      toast("AI check needs the extension runtime (LM Studio).", true);
      return;
    }
    if (!res.ok) {
      toast(res.error ?? "AI check failed.", true);
      return;
    }
    aiIssues = res.issues ?? [];
    const offline = Boolean(res.offline);
    const chip = $("offlineChip");
    if (chip) chip.hidden = !offline;
    renderIssues();
    renderScore(text);
    toast(offline ? "Offline — local rules only" : `AI check complete — ${aiIssues.length} findings`);
  } finally {
    if (btn) btn.disabled = false;
  }
}

/* ------------------------------------------------------------------ */
/* AI assist panel                                                     */
/* ------------------------------------------------------------------ */

type PanelId = "review" | "ai" | "humanize";
let activePanel: PanelId = "review";

function activatePanel(panel: PanelId): void {
  activePanel = panel;
  const map: Record<PanelId, { tab: string; body: string }> = {
    review: { tab: "ptab-review", body: "panel-review" },
    ai: { tab: "ptab-ai", body: "panel-ai" },
    humanize: { tab: "ptab-humanize", body: "panel-humanize" },
  };
  for (const p of Object.keys(map) as PanelId[]) {
    const tab = $(map[p].tab);
    const body = $(map[p].body);
    if (!tab || !body) continue;
    const on = p === panel;
    tab.classList.toggle("active", on);
    tab.setAttribute("aria-selected", String(on));
    body.hidden = !on;
  }
  if (panel === "humanize") renderSignal(docText());
  if (panel === "ai") updateAiScopeChip();
}

function currentSelectionRange(): Range | null {
  const editor = $("editor") as HTMLElement | null;
  const sel = window.getSelection();
  if (!editor || !sel || sel.rangeCount === 0) return null;
  const r = sel.getRangeAt(0);
  if (!editor.contains(r.commonAncestorContainer)) return null;
  return r.collapsed ? null : r;
}

function updateAiScopeChip(): void {
  const chip = $("aiScope");
  if (!chip) return;
  const selRange = currentSelectionRange();
  if (selRange) {
    const t = selRange.toString();
    chip.textContent = `Selection · ${computeTextStats(t).words} words`;
  } else {
    const words = computeTextStats(docText()).words;
    chip.textContent = `Whole document · ${words} words`;
  }
}

interface AiScope {
  text: string;
  range: Range | null;
  wasSelection: boolean;
}

function aiScope(): AiScope {
  const range = currentSelectionRange();
  if (range) {
    const text = range.toString();
    if (text.trim()) return { text, range, wasSelection: true };
  }
  return { text: docText(), range: null, wasSelection: false };
}

function setAiBusy(busy: boolean): void {
  const chip = $("aiBusy");
  if (chip) chip.hidden = !busy;
  for (const b of document.querySelectorAll<HTMLButtonElement>("#panel-ai .action-btn, #runCustomBtn")) {
    b.disabled = busy;
  }
}

function clearAiError(): void {
  const el = $("aiError");
  if (el) {
    el.hidden = true;
    el.textContent = "";
  }
}

function showAiError(message: string): void {
  const el = $("aiError");
  if (!el) return;
  el.hidden = false;
  el.textContent = message;
}

interface RewriteReply {
  ok: boolean;
  rewritten?: string;
  explanation?: string;
  error?: string;
}

async function runAiOp(op: RewriteOperation, customInstruction?: string): Promise<void> {
  clearAiError();
  if (!currentId) return;
  const scope = aiScope();
  if (!scope.text.trim()) {
    showAiError("Nothing to work on yet — write something first.");
    return;
  }
  if (scope.text.length > settings.maxTextSize) {
    showAiError(
      `Too large for one AI call (${scope.text.length} chars; max ${settings.maxTextSize}). Select a smaller portion and try again.`,
    );
    return;
  }
  const editor = $("editor") as HTMLElement | null;
  const sel = window.getSelection();
  savedRange = editor && sel && sel.rangeCount > 0 && editor.contains(sel.getRangeAt(0).commonAncestorContainer)
    ? sel.getRangeAt(0).cloneRange()
    : null;
  savedScope = { text: scope.text, wasSelection: scope.wasSelection };

  setAiBusy(true);
  try {
    const res = await swSend<RewriteReply>({
      type: "side-panel-run-rewrite",
      text: scope.text,
      op,
      customInstruction,
    });
    if (!res) {
      showAiError("AI actions need the extension runtime with LM Studio running locally.");
      return;
    }
    if (!res.ok || typeof res.rewritten !== "string") {
      showAiError(res.error ?? "The rewrite failed.");
      return;
    }
    const host = $("aiResultHost");
    if (!host) return;
    host.hidden = false;
    host.textContent = "";
    host.appendChild(
      buildResultCard({
        text: res.rewritten,
        explanation: res.explanation ?? "",
        analysis: ANALYSIS_OPERATIONS.has(op),
        host,
        opLabel: op,
      }),
    );
  } finally {
    setAiBusy(false);
  }
}

interface ResultCardOpts {
  text: string;
  explanation: string;
  analysis: boolean;
  host: HTMLElement;
  opLabel: string;
  changes?: Array<{ rule: string; count: number }>;
}

function buildResultCard(opts: ResultCardOpts): HTMLElement {
  const card = document.createElement("div");
  card.className = "result-card" + (opts.analysis ? " is-analysis" : "");

  const ta = document.createElement("textarea");
  ta.value = opts.text;
  ta.setAttribute("aria-label", `${opts.opLabel} result (editable)`);

  const meta = document.createElement("div");
  meta.className = "result-meta";
  meta.textContent =
    (opts.analysis ? "Analysis — copy it wherever you need. " : "") +
    (opts.explanation || "Edit the result before applying if you want.");

  const actions = document.createElement("div");
  actions.className = "result-actions row";

  const mk = (label: string, cls: string, fn: () => void): HTMLButtonElement => {
    const b = document.createElement("button");
    b.type = "button";
    if (cls) b.className = cls;
    b.textContent = label;
    b.addEventListener("click", fn);
    return b;
  };

  if (!opts.analysis) {
    actions.append(
      mk("Insert at caret", "primary", () => void applyResult(ta.value, "caret")),
      mk("Replace scope", "", () => void applyResult(ta.value, "scope")),
    );
  }
  actions.append(
    mk("Copy", "", async () => {
      try {
        await navigator.clipboard.writeText(ta.value);
        toast("Copied");
      } catch {
        toast("Copy failed — select the text and copy manually.", true);
      }
    }),
    mk("Discard", "subtle", () => {
      opts.host.textContent = "";
      opts.host.hidden = true;
    }),
  );

  const changes = opts.changes?.filter((c) => c.count > 0);
  if (changes?.length) {
    const list = document.createElement("ul");
    list.className = "change-list";
    for (const c of changes) {
      const li = document.createElement("li");
      li.textContent = `${c.rule}: ${c.count} change${c.count === 1 ? "" : "s"}`;
      list.appendChild(li);
    }
    card.appendChild(list);
  }

  card.append(ta, meta, actions);
  return card;
}

/**
 * Apply a result: "scope" replaces the exact selection captured when
 * the op ran; "caret" inserts at the captured caret (or the end of the
 * scope). A version snapshot is taken first so every apply is
 * reversible from Version history.
 */
async function applyResult(resultText: string, mode: "caret" | "scope"): Promise<void> {
  const editor = $("editor") as HTMLElement | null;
  if (!editor || !currentId || !resultText) return;
  void snapshotDoc(currentId);

  let target: Range | null = null;
  if (mode === "scope" && savedScope?.wasSelection && savedRange) {
    target = savedRange;
  } else if (savedRange) {
    target = savedRange.cloneRange();
    target.collapse(false); // insert after the scope
  }
  editor.focus();
  if (target) {
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(target);
  } else {
    // No captured range — move the caret to the end of the document.
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    sel?.removeAllRanges();
    sel?.addRange(range);
  }
  const ok = document.execCommand("insertText", false, resultText);
  if (!ok) {
    toast("Could not insert the result.", true);
    return;
  }
  const host = $("aiResultHost");
  if (host) host.textContent = "";
  dirty = true;
  setSaveState("Editing…");
  autosaver.schedule("save", () => void saveNow());
  analyzer.schedule("live", runLiveAnalysis);
  toast(mode === "scope" ? "Scope replaced" : "Inserted");
}

/* ------------------------------------------------------------------ */
/* Humanize panel                                                      */
/* ------------------------------------------------------------------ */

function renderSignal(text: string): void {
  const num = $("signalNum");
  const bars = $("signalBars");
  if (!num || !bars) return;
  const report = computeAiLikeness(text);
  num.textContent = String(report.index);
  num.className = `meter-num ${report.index >= 67 ? "band-weak" : report.index >= 34 ? "band-fair" : "band-good"}`;
  bars.textContent = "";
  for (const s of report.signals) {
    const row = document.createElement("div");
    row.className = "score-row";
    row.title = s.detail;
    const l = document.createElement("span");
    l.className = "score-label";
    l.textContent = s.label;
    const bar = document.createElement("div");
    bar.className = "score-bar";
    const fill = document.createElement("div");
    fill.className = `score-fill ${s.value >= 0.67 ? "band-weak" : s.value >= 0.34 ? "band-fair" : "band-good"}`;
    fill.style.width = `${Math.round(s.value * 100)}%`;
    bar.appendChild(fill);
    const v = document.createElement("span");
    v.className = "score-value";
    v.textContent = `${Math.round(s.value * 100)}`;
    row.append(l, bar, v);
    bars.appendChild(row);
  }
  if (!report.signals.length) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = report.note;
    bars.appendChild(p);
  }
}

async function runHumanize(): Promise<void> {
  if (!currentId) return;
  const scope = aiScope();
  if (!scope.text.trim()) {
    toast("Nothing to humanize yet.", true);
    return;
  }
  const editor = $("editor") as HTMLElement | null;
  const sel = window.getSelection();
  savedRange = editor && sel && sel.rangeCount > 0 && editor.contains(sel.getRangeAt(0).commonAncestorContainer)
    ? sel.getRangeAt(0).cloneRange()
    : null;
  savedScope = { text: scope.text, wasSelection: scope.wasSelection };

  const result = humanizeText(scope.text, {
    strength: settings.humanizeStrength,
    seed: seedForText(scope.text),
    formal: settings.formality === "formal",
  });
  const host = $("humanResultHost");
  if (!host) return;
  host.hidden = false;
  host.textContent = "";
  host.appendChild(
    buildResultCard({
      text: result.text,
      explanation: `Natural-cadence pass (${settings.humanizeStrength}) — offline and deterministic. Review before applying.`,
      analysis: false,
      host,
      opLabel: "humanize",
      changes: result.changes,
    }),
  );
  toast("Humanized draft ready — review, then apply");
}

/* ------------------------------------------------------------------ */
/* Version history                                                     */
/* ------------------------------------------------------------------ */

async function openHistory(): Promise<void> {
  const dialog = $("historyDialog") as HTMLDialogElement | null;
  if (!dialog || !currentId) return;
  await renderVersions();
  if (typeof dialog.showModal === "function") dialog.showModal();
}

async function renderVersions(): Promise<void> {
  const host = $("versionList");
  if (!host || !currentId) return;
  const versions = await listVersions(currentId);
  host.textContent = "";
  if (!versions.length) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = "No snapshots yet. Press Ctrl+S or click “Snapshot now”.";
    host.appendChild(p);
    return;
  }
  for (const v of versions) {
    const row = document.createElement("div");
    row.className = "version-row";
    const meta = document.createElement("div");
    meta.className = "version-meta";
    const t = document.createElement("div");
    t.className = "version-title";
    t.textContent = v.title;
    const sub = document.createElement("div");
    sub.className = "version-sub";
    sub.textContent = `${timeAgo(v.ts)} · ${v.wordCount} words`;
    meta.append(t, sub);
    const restore = document.createElement("button");
    restore.type = "button";
    restore.textContent = "Restore";
    restore.addEventListener("click", () => void handleRestore(v.ts));
    row.append(meta, restore);
    host.appendChild(row);
  }
}

async function handleRestore(ts: number): Promise<void> {
  if (!currentId) return;
  const doc = await restoreVersion(currentId, ts);
  if (!doc) {
    toast("Snapshot not found.", true);
    return;
  }
  const editor = $("editor") as HTMLElement | null;
  const titleInput = $("docTitle") as HTMLInputElement | null;
  if (editor) editor.innerHTML = sanitizeDocHtml(doc.html); // storage layer sanitized too — belt and braces
  if (titleInput) titleInput.value = doc.title;
  dirty = false;
  setSaveState(`Restored · ${timeAgo(doc.updatedAt)}`);
  await refreshDocList();
  runLiveAnalysis();
  toast("Version restored (current state was snapshotted first)");
}

/* ------------------------------------------------------------------ */
/* Export / print                                                      */
/* ------------------------------------------------------------------ */

function exportDocument(format: "md" | "txt" | "html" | "docx"): void {
  const titleInput = $("docTitle") as HTMLInputElement | null;
  const editor = $("editor") as HTMLElement | null;
  if (!editor || !currentId) return;
  const title = titleInput?.value?.trim() || "Untitled document";
  const html = editor.innerHTML;
  const base = slugifyTitle(title);
  switch (format) {
    case "md":
      download(`${base}.md`, new Blob([docHtmlToMarkdown(html)], { type: "text/markdown;charset=utf-8" }));
      break;
    case "txt":
      download(`${base}.txt`, new Blob([docHtmlToText(html)], { type: "text/plain;charset=utf-8" }));
      break;
    case "html":
      download(`${base}.html`, new Blob([wrapStandaloneHtml(title, html)], { type: "text/html;charset=utf-8" }));
      break;
    case "docx": {
      const bytes = buildDocx(title, html);
      download(
        `${base}.docx`,
        new Blob([bytes as unknown as BlobPart], {
          type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        }),
      );
      break;
    }
  }
  toast(`Exported ${base}.${format}`);
}

/* ------------------------------------------------------------------ */
/* Toolbar + editor wiring                                             */
/* ------------------------------------------------------------------ */

function exec(cmd: string, arg?: string): void {
  $("editor")?.focus();
  document.execCommand(cmd, false, arg);
  dirty = true;
  setSaveState("Editing…");
  autosaver.schedule("save", () => void saveNow());
  analyzer.schedule("live", runLiveAnalysis);
}

function execBlock(tag: string): void {
  // formatBlock needs the tag WITHOUT brackets; blockquote toggles back
  // to p when already active.
  const current = document.queryCommandValue("formatBlock").toLowerCase();
  exec("formatBlock", current === tag ? "p" : tag);
}

function updateToolbarStates(): void {
  const editor = $("editor") as HTMLElement | null;
  const sel = window.getSelection();
  const inEditor = Boolean(editor && sel && sel.rangeCount > 0 && editor.contains(sel.getRangeAt(0).commonAncestorContainer));
  for (const btn of document.querySelectorAll<HTMLButtonElement>(".tool-btn[data-cmd]")) {
    const cmd = btn.dataset.cmd ?? "";
    let active = false;
    if (inEditor) {
      try {
        active = cmd !== "removeFormat" && document.queryCommandState(cmd);
      } catch {
        active = false;
      }
    }
    btn.classList.toggle("active", active);
  }
  let block = "";
  if (inEditor) {
    try {
      block = document.queryCommandValue("formatBlock").toLowerCase();
    } catch {
      block = "";
    }
  }
  for (const btn of document.querySelectorAll<HTMLButtonElement>(".tool-btn[data-block]")) {
    btn.classList.toggle("active", block === (btn.dataset.block ?? ""));
  }
  updateAiScopeChip();
}

function promptLink(): void {
  const url = window.prompt("Link URL (https:// or mailto:)");
  if (!url) return;
  const trimmed = url.trim();
  if (!/^(https?:\/\/|mailto:)/i.test(trimmed)) {
    toast("Only http(s) and mailto links are supported.", true);
    return;
  }
  exec("createLink", trimmed);
}

function bindToolbar(): void {
  for (const btn of document.querySelectorAll<HTMLButtonElement>(".tool-btn[data-cmd]")) {
    btn.addEventListener("click", () => exec(btn.dataset.cmd ?? ""));
  }
  for (const btn of document.querySelectorAll<HTMLButtonElement>(".tool-btn[data-block]")) {
    btn.addEventListener("click", () => execBlock(btn.dataset.block ?? "p"));
  }
  ($("linkBtn") as HTMLElement | null)?.addEventListener("click", promptLink);
  ($("printBtn") as HTMLElement | null)?.addEventListener("click", () => window.print());
  ($("exportBtn") as HTMLElement | null)?.addEventListener("click", () => {
    const menu = $("exportMenu");
    if (menu) menu.hidden = !menu.hidden;
  });
  for (const btn of document.querySelectorAll<HTMLButtonElement>("#exportMenu button")) {
    btn.addEventListener("click", () => {
      ($("exportMenu") as HTMLElement | null)?.setAttribute("hidden", "");
      exportDocument((btn.dataset.format ?? "txt") as "md" | "txt" | "html" | "docx");
    });
  }
  document.addEventListener("click", (e) => {
    const menu = $("exportMenu");
    if (menu && !menu.hidden && !(e.target as Element).closest?.(".menu-wrap")) {
      menu.hidden = true;
    }
  });
  ($("historyBtn") as HTMLElement | null)?.addEventListener("click", () => void openHistory());
}

/* ------------------------------------------------------------------ */
/* Init                                                                */
/* ------------------------------------------------------------------ */

function bindEditor(): void {
  const editor = $("editor") as HTMLElement | null;
  if (!editor) return;
  editor.addEventListener("input", () => {
    dirty = true;
    setSaveState("Editing…");
    autosaver.schedule("save", () => void saveNow());
    analyzer.schedule("live", runLiveAnalysis);
    aiIssues = [];
    const chip = $("offlineChip");
    if (chip) chip.hidden = true;
  });
  editor.addEventListener("paste", () => {
    // Sanitization happens at save time (sanitizeDocHtml); the paste
    // event itself is left to the browser's own paste sanitizer.
    dirty = true;
    setSaveState("Editing…");
    autosaver.schedule("save", () => void saveNow());
    analyzer.schedule("live", runLiveAnalysis);
  });
  document.addEventListener("selectionchange", updateToolbarStates);

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void snapshotAndToast();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      promptLink();
    }
  });

  window.addEventListener("beforeprint", () => {
    const t = $("printTitle");
    const titleInput = $("docTitle") as HTMLInputElement | null;
    if (t) t.textContent = titleInput?.value ?? "";
  });
  window.addEventListener("beforeunload", () => {
    if (dirty && currentId) void saveNow();
  });
}

async function snapshotAndToast(): Promise<void> {
  if (!currentId) return;
  if (dirty) await saveNow();
  const versions = await snapshotDoc(currentId);
  toast(versions.length ? `Snapshot saved (${versions.length} kept)` : "Document unchanged — no new snapshot needed");
  if (($("historyDialog") as HTMLDialogElement | null)?.open) await renderVersions();
}

function bindSidebar(): void {
  ($("newDocBtn") as HTMLElement | null)?.addEventListener("click", () => void handleNewDoc());
  ($("importBtn") as HTMLElement | null)?.addEventListener("click", () => {
    ($("importFile") as HTMLInputElement | null)?.click();
  });
  ($("importFile") as HTMLInputElement | null)?.addEventListener("change", async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file || !currentId) return;
    if (dirty) await saveNow();
    const content = await file.text();
    const res = await importDoc(file.name, content);
    input.value = "";
    if (!res.ok || !res.doc) {
      toast(res.error ?? "Import failed.", true);
      return;
    }
    await refreshDocList();
    await openDoc(res.doc.id);
    toast(`Imported ${file.name}`);
  });
  ($("docSearch") as HTMLElement | null)?.addEventListener("input", renderDocList);
  ($("openSettingsBtn") as HTMLElement | null)?.addEventListener("click", () => {
    if (hasExtensionRuntime) chrome.runtime.openOptionsPage();
    else toast("Settings live in the extension's Options page.", true);
  });
}

function bindPanel(): void {
  ($("ptab-review") as HTMLElement | null)?.addEventListener("click", () => activatePanel("review"));
  ($("ptab-ai") as HTMLElement | null)?.addEventListener("click", () => activatePanel("ai"));
  ($("ptab-humanize") as HTMLElement | null)?.addEventListener("click", () => activatePanel("humanize"));
  ($("panelFab") as HTMLElement | null)?.addEventListener("click", () => {
    ($("docsPanel") as HTMLElement | null)?.classList.toggle("open");
  });

  ($("aiCheckBtn") as HTMLElement | null)?.addEventListener("click", () => void runAiCheck());
  for (const btn of document.querySelectorAll<HTMLButtonElement>("#panel-ai .action-btn")) {
    btn.addEventListener("click", () => void runAiOp((btn.dataset.op ?? "improve") as RewriteOperation));
  }
  ($("runCustomBtn") as HTMLElement | null)?.addEventListener("click", () => {
    const v = ($("customInstruction") as HTMLInputElement | null)?.value.trim() ?? "";
    if (!v) {
      showAiError("Type a custom instruction first.");
      return;
    }
    void runAiOp("custom", v);
  });
  ($("customInstruction") as HTMLElement | null)?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") ($("runCustomBtn") as HTMLButtonElement | null)?.click();
  });

  ($("humanizeBtn") as HTMLElement | null)?.addEventListener("click", () => void runHumanize());
  ($("humanizeStrength") as HTMLSelectElement | null)?.addEventListener("change", async (e) => {
    const v = (e.target as HTMLSelectElement).value;
    settings = await saveSettings({ humanizeStrength: v as ExtensionSettings["humanizeStrength"] });
    toast("Humanizer strength saved");
  });

  // Goals popover
  const goalsBtn = $("goalsBtn") as HTMLButtonElement | null;
  const goalsPop = $("goalsPop");
  goalsBtn?.addEventListener("click", () => {
    if (!goalsPop) return;
    goalsPop.hidden = !goalsPop.hidden;
    goalsBtn.setAttribute("aria-expanded", String(!goalsPop.hidden));
    if (!goalsPop.hidden) populateGoals();
  });
  for (const sel of ["goalDialect", "goalAudience", "goalFormality", "goalDomain"]) {
    ($(sel) as HTMLSelectElement | null)?.addEventListener("change", async () => {
      settings = await saveSettings({
        dialect: ($("goalDialect") as HTMLSelectElement).value as ExtensionSettings["dialect"],
        audience: ($("goalAudience") as HTMLSelectElement).value as ExtensionSettings["audience"],
        formality: ($("goalFormality") as HTMLSelectElement).value as ExtensionSettings["formality"],
        domain: ($("goalDomain") as HTMLSelectElement).value as ExtensionSettings["domain"],
      });
      toast("Goals saved — they shape every AI check and rewrite");
    });
  }

  // History dialog
  ($("snapshotBtn") as HTMLElement | null)?.addEventListener("click", () => void snapshotAndToast());
  ($("historyCloseBtn") as HTMLElement | null)?.addEventListener("click", () => {
    ($("historyDialog") as HTMLDialogElement | null)?.close();
  });
}

function populateGoals(): void {
  const set = (id: string, v: string) => {
    const el = $(id) as HTMLSelectElement | null;
    if (el) el.value = v;
  };
  set("goalDialect", settings.dialect);
  set("goalAudience", settings.audience);
  set("goalFormality", settings.formality);
  set("goalDomain", settings.domain);
}

async function init(): Promise<void> {
  installDemoShimIfNeeded();
  if (!hasExtensionRuntime) {
    const banner = document.createElement("div");
    banner.className = "offline-banner";
    banner.style.margin = "8px 12px";
    banner.textContent =
      "Demo mode: the extension runtime is not present, so documents are kept in memory for this tab only and AI actions are unavailable. Load the extension in Chrome for full functionality.";
    document.querySelector(".docs-sidebar")?.prepend(banner);
  }
  settings = await getSettings();
  bindSidebar();
  bindToolbar();
  bindEditor();
  bindPanel();
  populateGoals();
  ($("humanizeStrength") as HTMLSelectElement).value = settings.humanizeStrength;

  await refreshDocList();
  const lastId = (await storageGet("docs:last")) as string | undefined;
  let doc = lastId ? await loadDoc(lastId) : null;
  if (!doc) {
    const first = docs[0];
    doc = first ? await loadDoc(first.id) : null;
  }
  if (!doc) doc = await createDoc();
  await openDoc(doc.id);
  activatePanel("review");
  // Readiness gate: the editor was contenteditable="false" while the
  // initial document loaded (typing before this point would be wiped by
  // openDoc's innerHTML assignment). Flip it on last, and expose the
  // state for tests/assistive tech.
  const editor = $("editor") as HTMLElement | null;
  if (editor) {
    editor.contentEditable = "true";
    editor.setAttribute("data-ready", "1");
    editor.focus();
  }
}

void init();
