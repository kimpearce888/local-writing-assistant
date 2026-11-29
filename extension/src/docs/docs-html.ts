/**
 * Docs workspace — portable formats for document content.
 *
 * Pure functions: HTML in → sanitized HTML / plain text / Markdown /
 * standalone HTML / minimal OOXML .docx out. NO chrome.* APIs, NO DOM,
 * NO network — everything is dependency-free so it runs identically in
 * the extension pages and in the node test suite.
 *
 * Design constraints (mirrors the offline fast-check rule engine):
 *  - FAIL CLOSED on security: the sanitizer's allowlist drops every tag,
 *    attribute, and content blob it does not explicitly recognize.
 *    Script/style/iframe-class containers lose their CONTENT as well.
 *  - Documents created in the Docs editor (p, h1-h3, ul/ol/li,
 *    blockquote, pre, b/i/u/s, a, code) round-trip exactly. Foreign HTML
 *    (imports, pastes) is flattened best-effort; simplifications are
 *    documented at each site below.
 */

/* ------------------------------------------------------------------ */
/* Entity handling                                                     */
/* ------------------------------------------------------------------ */

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  mdash: "\u2014",
  ndash: "\u2013",
  hellip: "\u2026",
  lsquo: "\u2018",
  rsquo: "\u2019",
  ldquo: "\u201c",
  rdquo: "\u201d",
  bull: "\u2022",
  middot: "\u00b7",
  copy: "\u00a9",
  reg: "\u00ae",
  trade: "\u2122",
};

export function decodeEntities(s: string): string {
  return s.replace(
    /&([a-zA-Z][a-zA-Z0-9]*|#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6});/g,
    (whole, name: string) => {
      if (name[0] === "#") {
        const code =
          name[1] === "x" || name[1] === "X"
            ? parseInt(name.slice(2), 16)
            : parseInt(name.slice(1), 10);
        if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return whole;
        // Lone surrogates are left as-is by String.fromCodePoint.
        try {
          return String.fromCodePoint(code);
        } catch {
          return whole;
        }
      }
      const v = NAMED_ENTITIES[name.toLowerCase()];
      return v ?? whole;
    },
  );
}

/** Escape bare &/</> in text nodes, keeping existing entity references. */
function escapeLooseText(s: string): string {
  return s
    .replace(/&(?!(?:[a-zA-Z][a-zA-Z0-9]*|#[0-9]{1,7}|#[xX][0-9a-fA-F]+);)/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/* ------------------------------------------------------------------ */
/* Tokenizer                                                           */
/* ------------------------------------------------------------------ */

interface TagToken {
  kind: "tag";
  name: string;
  closing: boolean;
  selfClosing: boolean;
  attrs: Record<string, string>;
}
interface TextToken {
  kind: "text";
  /** Decoded text (entities resolved). */
  value: string;
}
type Token = TagToken | TextToken;

const VOID_TAGS = new Set([
  "br", "hr", "img", "wbr", "input", "meta", "link", "base", "source", "track", "area", "col", "embed",
]);

/** Parse one tag's attribute string. Values are entity-decoded. */
function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([a-zA-Z_:@][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    const name = m[1].toLowerCase();
    if (!(name in attrs)) {
      attrs[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
    }
  }
  return attrs;
}

/**
 * Index-based HTML tokenizer. Handles comments, doctype/CDATA blobs, raw
 * content of <script>/<style>-class containers (their bodies are skipped
 * wholesale — a sanitizer must never reinterpret them), quoted
 * attributes, and stray `<` characters in text.
 */
function tokenizeHtml(html: string): Token[] {
  const tokens: Token[] = [];
  const DROP_RAW_CONTENT = new Set([
    "script", "style", "iframe", "object", "embed", "svg", "math",
    "template", "noscript", "textarea", "title", "xmp", "noembed", "noframes",
  ]);
  let pos = 0;
  const n = html.length;

  const pushText = (raw: string) => {
    if (raw) tokens.push({ kind: "text", value: decodeEntities(raw) });
  };

  while (pos < n) {
    const lt = html.indexOf("<", pos);
    if (lt < 0) {
      pushText(html.slice(pos));
      break;
    }
    if (lt > pos) pushText(html.slice(pos, lt));

    // Comment.
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      pos = end < 0 ? n : end + 3;
      continue;
    }
    // Doctype / CDATA / processing instruction — skip to '>'.
    if (/^<[!?]/.test(html.slice(lt, lt + 2))) {
      const end = html.indexOf(">", lt + 2);
      pos = end < 0 ? n : end + 1;
      continue;
    }
    // Closing tag.
    if (html.startsWith("</", lt)) {
      const m = /^<\/\s*([a-zA-Z][a-zA-Z0-9-]*)/.exec(html.slice(lt));
      if (!m) {
        pushText("&lt;");
        pos = lt + 1;
        continue;
      }
      const gt = html.indexOf(">", lt);
      pos = gt < 0 ? n : gt + 1;
      tokens.push({ kind: "tag", name: m[1].toLowerCase(), closing: true, selfClosing: false, attrs: {} });
      continue;
    }
    // Opening tag.
    const openRe = /^<([a-zA-Z][a-zA-Z0-9-]*)/.exec(html.slice(lt));
    if (!openRe) {
      pushText("&lt;");
      pos = lt + 1;
      continue;
    }
    const name = openRe[1].toLowerCase();
    // Find the closing '>' respecting quotes.
    let i = lt + 1 + name.length;
    let quote: string | null = null;
    let gt = -1;
    for (; i < n; i++) {
      const ch = html[i];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ">") {
        gt = i;
        break;
      }
    }
    if (gt < 0) {
      pushText(html.slice(lt));
      break;
    }
    const attrRaw = html.slice(lt + 1 + name.length, gt);
    const selfClosing = /\/\s*$/.test(attrRaw);
    pos = gt + 1;
    tokens.push({ kind: "tag", name, closing: false, selfClosing, attrs: parseAttrs(attrRaw) });
    // Raw-content containers: skip everything up to the matching close tag.
    if (!selfClosing && !VOID_TAGS.has(name) && DROP_RAW_CONTENT.has(name)) {
      const closeRe = new RegExp(`</\\s*${name}\\s*>`, "i");
      const rest = html.slice(pos);
      const m = closeRe.exec(rest);
      pos = m ? pos + m.index + m[0].length : n;
    }
  }
  return tokens;
}

/* ------------------------------------------------------------------ */
/* Sanitizer                                                           */
/* ------------------------------------------------------------------ */

/**
 * Allowed tags. `null` = no attributes; a Set = only those attributes.
 * Anything not listed here is dropped (its text content survives).
 */
const ALLOWED_TAGS: Readonly<Record<string, ReadonlySet<string> | null>> = {
  p: null,
  br: null,
  div: null,
  h1: null,
  h2: null,
  h3: null,
  b: null,
  strong: null,
  i: null,
  em: null,
  u: null,
  s: null,
  strike: null,
  del: null,
  ul: null,
  ol: null,
  li: null,
  blockquote: null,
  pre: null,
  code: null,
  span: null,
  a: new Set(["href"]),
};

/**
 * Tags whose entire content is dropped, not just the tag itself.
 *
 * NOTE: script/style/iframe-class containers are NOT here — the
 * tokenizer skips their raw content (and their close tag) wholesale, so
 * no close token ever reaches the sanitizer; dropping-with-content here
 * would strand the depth counter at 1 forever and swallow the rest of
 * the document. This list is only for STRUCTURAL containers whose close
 * tags flow through the token stream normally.
 */
const DROP_WITH_CONTENT = new Set([
  "form", "select", "option", "button", "canvas", "audio", "video",
  "frame", "frameset", "applet", "dialog", "slot", "portal",
  "plaintext", "listing",
]);

/** Block-ish names that get a space when dropped so words never glue. */
const SPACERS = new Set([
  "table", "thead", "tbody", "tfoot", "tr", "td", "th", "caption",
  "figure", "figcaption", "section", "article", "aside", "header",
  "footer", "nav", "main", "hr", "img", "picture", "fieldset", "details",
  "summary", "address", "center",
]);

function isSafeHref(href: string): string | null {
  const s = href.trim();
  if (/^(https?:\/\/|mailto:)/i.test(s)) return s;
  return null;
}

/**
 * Allowlist HTML sanitizer for document bodies. Output is safe to hand
 * to contentEditable: no scripts, no event handlers, no styles, no
 * foreign content; links are limited to http(s)/mailto.
 */
export function sanitizeDocHtml(html: string): string {
  const tokens = tokenizeHtml(html);
  const out: string[] = [];
  let dropDepth = 0;
  let dropRoot = "";
  const openStack: string[] = [];

  for (const tok of tokens) {
    if (tok.kind === "text") {
      if (dropDepth === 0) out.push(escapeLooseText(tok.value));
      continue;
    }
    const { name, closing } = tok;
    if (dropDepth > 0) {
      // Nested same-tag opens deepen; the matching close unwinds one level.
      if (!closing && name === dropRoot) dropDepth++;
      else if (closing && name === dropRoot) {
        dropDepth--;
        if (dropDepth === 0) dropRoot = "";
      }
      continue;
    }
    if (DROP_WITH_CONTENT.has(name)) {
      // VOID tags can never have content — drop the tag itself only.
      if (!closing && !tok.selfClosing && !VOID_TAGS.has(name)) {
        dropDepth = 1;
        dropRoot = name;
      }
      continue;
    }
    const allowedAttrs = ALLOWED_TAGS[name];
    if (allowedAttrs === undefined) {
      // Unknown tag: dropped, but keep separation between words.
      if (SPACERS.has(name) && !closing) out.push(" ");
      continue;
    }
    if (closing) {
      const idx = openStack.lastIndexOf(name);
      if (idx >= 0) {
        // Close any implicitly-open descendants first (well-formedness).
        for (let k = openStack.length - 1; k >= idx; k--) {
          out.push(`</${openStack[k]}>`);
        }
        openStack.length = idx;
      }
      continue;
    }
    let attrStr = "";
    if (allowedAttrs) {
      for (const a of allowedAttrs) {
        if (a in tok.attrs) {
          const v = a === "href" ? isSafeHref(tok.attrs[a]) : tok.attrs[a];
          if (v !== null) attrStr += ` ${a}="${escapeXml(v)}"`;
        }
      }
    }
    if (name === "br" || (tok.selfClosing && VOID_TAGS.has(name))) {
      out.push("<br>");
      continue;
    }
    if (tok.selfClosing) continue;
    out.push(`<${name}${attrStr}>`);
    openStack.push(name);
  }
  // Close anything left open.
  for (let k = openStack.length - 1; k >= 0; k--) out.push(`</${openStack[k]}>`);
  return out.join("");
}

/* ------------------------------------------------------------------ */
/* Structural parser — one walk feeding every exporter                 */
/* ------------------------------------------------------------------ */

export interface DocRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  code?: boolean;
  link?: string;
}

export type DocBlock =
  | { type: "heading"; level: 1 | 2 | 3; runs: DocRun[] }
  | { type: "paragraph"; runs: DocRun[] }
  | { type: "list-item"; ordered: boolean; index: number; runs: DocRun[] }
  | { type: "quote"; runs: DocRun[] }
  | { type: "code-block"; text: string };

interface ParseState {
  blocks: DocBlock[];
  runs: DocRun[];
  fmt: { bold: number; italic: number; underline: number; strike: number; code: number };
  link: string | null;
  listStack: Array<{ ordered: boolean; counter: number }>;
  quoteDepth: number;
  /** Inside <pre> — collect raw text lines. */
  preText: string[] | null;
}

function pushText(st: ParseState, text: string): void {
  if (!text) return;
  st.runs.push({
    text,
    bold: st.fmt.bold > 0 || undefined,
    italic: st.fmt.italic > 0 || undefined,
    underline: st.fmt.underline > 0 || undefined,
    strike: st.fmt.strike > 0 || undefined,
    code: st.fmt.code > 0 || undefined,
    link: st.link ?? undefined,
  });
}

const BLOCK_FLUSH_TAGS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "div"]);
const FORMAT_TAGS: Record<string, keyof ParseState["fmt"]> = {
  b: "bold",
  strong: "bold",
  i: "italic",
  em: "italic",
  u: "underline",
  ins: "underline",
  s: "strike",
  strike: "strike",
  del: "strike",
  code: "code",
  kbd: "code",
  samp: "code",
  tt: "code",
};

/**
 * Parse sanitized (or unsanitized — unsafe tokens are ignored here too)
 * HTML into a flat block list. Nested lists are flattened to a single
 * level (documented simplification); blockquotes hold one block per
 * inner paragraph. A pending heading level upgrades the next flushed
 * run group, so `<h2>Text</h2>` yields a heading block even though the
 * runs only arrive as text between the tags.
 */
export function parseDocBlocks(html: string): DocBlock[] {
  const st: ParseState = {
    blocks: [],
    runs: [],
    fmt: { bold: 0, italic: 0, underline: 0, strike: 0, code: 0 },
    link: null,
    listStack: [],
    quoteDepth: 0,
    preText: null,
  };
  const headingByTag: Record<string, 1 | 2 | 3> = { h1: 1, h2: 2, h3: 3 };
  let pendingHeading: 1 | 2 | 3 | null = null;

  const flush = () => {
    const text = st.runs.map((r) => r.text).join("");
    const runs = st.runs.map((r) => ({ ...r, text: r.text.replace(/\u00a0/g, " ") }));
    st.runs = [];
    const level = pendingHeading;
    pendingHeading = null;
    if (!runs.length || !text.trim()) return;
    // Trim stray boundary whitespace (e.g. the space emitted for a
    // dropped block tag) so lines never start or end with a space.
    runs[0] = { ...runs[0], text: runs[0].text.replace(/^\s+/, "") };
    const last = runs[runs.length - 1];
    runs[runs.length - 1] = { ...last, text: last.text.replace(/\s+$/, "") };
    const kept = runs.filter((r) => r.text !== "");
    if (!kept.length) return;
    const top = st.listStack[st.listStack.length - 1];
    if (top) {
      top.counter += 1;
      st.blocks.push({ type: "list-item", ordered: top.ordered, index: top.counter, runs: kept });
      return;
    }
    if (st.quoteDepth > 0) {
      st.blocks.push({ type: "quote", runs: kept });
      return;
    }
    if (level) st.blocks.push({ type: "heading", level, runs: kept });
    else st.blocks.push({ type: "paragraph", runs: kept });
  };

  for (const tok of tokenizeHtml(html)) {
    if (tok.kind === "text") {
      if (st.preText) {
        st.preText.push(tok.value);
      } else {
        // HTML whitespace collapses to single spaces inside blocks.
        pushText(st, tok.value.replace(/[ \t\r\n]+/g, " "));
      }
      continue;
    }
    const { name, closing } = tok;

    if (name === "pre") {
      if (closing) {
        if (st.preText) {
          const text = st.preText.join("").replace(/^\n+/, "").replace(/\n+$/, "");
          flush();
          if (text) st.blocks.push({ type: "code-block", text });
          st.preText = null;
        }
      } else {
        flush();
        st.preText = [];
      }
      continue;
    }
    if (st.preText) {
      // The only tag inside pre we honor is <br>.
      if (name === "br" && !closing) st.preText.push("\n");
      continue;
    }

    if (name === "br") {
      if (!closing) pushText(st, "\n");
      continue;
    }

    if (BLOCK_FLUSH_TAGS.has(name) || name in headingByTag || name === "ul" || name === "ol") {
      if (closing) {
        flush();
        // </ul>/</ol> ends the active list scope.
        if (name === "ul" || name === "ol") st.listStack = [];
      } else if (name === "li") {
        flush();
        // Sibling <li> items CONTINUE the active list scope so ordered
        // numbering advances across them; a fresh scope is pushed only
        // when none is active (flattened nesting, stray <li>).
        if (!st.listStack.length) st.listStack.push({ ordered: false, counter: 0 });
      } else if (name === "ul" || name === "ol") {
        flush();
        if (!st.listStack.length) {
          st.listStack.push({ ordered: name === "ol", counter: 0 });
        }
      } else {
        flush();
        // Any other block boundary ends the list scope.
        st.listStack = [];
        pendingHeading = name in headingByTag ? headingByTag[name] : null;
      }
      continue;
    }

    if (name === "blockquote") {
      flush();
      st.quoteDepth += closing ? -1 : 1;
      if (st.quoteDepth < 0) st.quoteDepth = 0;
      continue;
    }

    if (name === "a") {
      if (closing) {
        st.link = null;
      } else {
        const href = isSafeHref(tok.attrs.href ?? "");
        st.link = href;
      }
      continue;
    }

    const fmtKey = FORMAT_TAGS[name];
    if (fmtKey) {
      st.fmt[fmtKey] += closing ? -1 : 1;
      if (st.fmt[fmtKey] < 0) st.fmt[fmtKey] = 0;
      continue;
    }
    // Unknown tags: ignore (spacers get a space so words do not glue).
    if (SPACERS.has(name) && !closing) pushText(st, " ");
  }
  flush();

  return st.blocks;
}

/* ------------------------------------------------------------------ */
/* Plain text                                                          */
/* ------------------------------------------------------------------ */

function runsToText(runs: DocRun[]): string {
  return runs.map((r) => r.text).join("").replace(/\u00a0/g, " ");
}

/** Document HTML → plain text (one line per paragraph-like block). */
export function docHtmlToText(html: string): string {
  const blocks = parseDocBlocks(html);
  const lines: string[] = [];
  for (const b of blocks) {
    switch (b.type) {
      case "heading":
        lines.push(runsToText(b.runs));
        break;
      case "paragraph":
        lines.push(runsToText(b.runs));
        break;
      case "list-item":
        lines.push(`${b.ordered ? `${b.index}.` : "\u2022"} ${runsToText(b.runs)}`);
        break;
      case "quote":
        lines.push(runsToText(b.runs));
        break;
      case "code-block":
        lines.push(b.text);
        break;
    }
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/* ------------------------------------------------------------------ */
/* Markdown                                                            */
/* ------------------------------------------------------------------ */

function mdEscape(text: string): string {
  return text
    .replace(/([\\`*_[\]])/g, "\\$1")
    .replace(/^(\s*)([#>+-]|\d+\.) /gm, "$1\\$2 ");
}

function runsToMarkdown(runs: DocRun[]): string {
  let out = "";
  for (const r of runs) {
    let t = mdEscape(r.text);
    if (r.code) t = `\`${r.text.replace(/`/g, "'")}\``;
    if (r.bold) t = `**${t}**`;
    if (r.italic) t = `*${t}*`;
    if (r.strike) t = `~~${t}~~`;
    if (r.link) t = `[${r.text.replace(/[[\]]/g, "")}](${r.link})`;
    out += t;
  }
  return out.replace(/\n/g, "  \n");
}

/** Document HTML → Markdown (CommonMark-ish; no images, no tables). */
export function docHtmlToMarkdown(html: string): string {
  const blocks = parseDocBlocks(html);
  const lines: string[] = [];
  for (const b of blocks) {
    switch (b.type) {
      case "heading":
        lines.push(`${"#".repeat(b.level)} ${runsToMarkdown(b.runs)}`, "");
        break;
      case "paragraph":
        lines.push(runsToMarkdown(b.runs), "");
        break;
      case "list-item": {
        const marker = b.ordered ? `${b.index}.` : "-";
        lines.push(`${marker} ${runsToMarkdown(b.runs)}`);
        break;
      }
      case "quote":
        lines.push(`> ${runsToMarkdown(b.runs)}`, "");
        break;
      case "code-block":
        lines.push("```", b.text, "```", "");
        break;
    }
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

/* ------------------------------------------------------------------ */
/* Standalone HTML                                                     */
/* ------------------------------------------------------------------ */

/** Wrap sanitized document HTML in a standalone, styled HTML page. */
export function wrapStandaloneHtml(title: string, bodyHtml: string): string {
  const safeTitle = escapeXml(decodeEntities(title)) || "Document";
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    `<title>${safeTitle}</title>`,
    "<style>",
    "body{max-width:760px;margin:2rem auto;padding:0 1.25rem;line-height:1.6;",
    "font:16px/1.6 Georgia,'Times New Roman',serif;color:#1a1a1a;}",
    "h1,h2,h3{line-height:1.25;} blockquote{border-left:3px solid #ccc;",
    "margin:1rem 0;padding:.25rem 1rem;color:#555;} pre{background:#f4f4f4;",
    "padding:.75rem;border-radius:6px;white-space:pre-wrap;} code{background:#f4f4f4;padding:.1rem .3rem;}",
    "</style>",
    "</head>",
    "<body>",
    bodyHtml,
    "</body>",
    "</html>",
  ].join("\n");
}

/* ------------------------------------------------------------------ */
/* DOCX (minimal OOXML, stored-entry zip)                              */
/* ------------------------------------------------------------------ */

/* CRC-32 (IEEE 802.3), table-driven. */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

interface ZipEntry {
  name: string;
  data: Uint8Array;
}

/**
 * Build a ZIP archive with STORED (uncompressed) entries. Word,
 * LibreOffice, and Google Docs all accept stored OOXML parts.
 */
function buildStoredZip(entries: ZipEntry[], ts: Date): Uint8Array {
  const enc = new TextEncoder();
  const dosTime =
    ((ts.getHours() & 0x1f) << 11) | ((ts.getMinutes() & 0x3f) << 5) | ((Math.floor(ts.getSeconds() / 2)) & 0x1f);
  const dosDate =
    (((ts.getFullYear() - 1980) & 0x7f) << 9) | (((ts.getMonth() + 1) & 0xf) << 5) | (ts.getDate() & 0x1f);

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  const u16 = (v: number): Uint8Array => new Uint8Array([v & 0xff, (v >>> 8) & 0xff]);
  const u32 = (v: number): Uint8Array =>
    new Uint8Array([v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]);

  for (const e of entries) {
    const nameBytes = enc.encode(e.name);
    const crc = crc32(e.data);
    const size = e.data.length;

    const local = new Uint8Array(30 + nameBytes.length);
    local.set(u32(0x04034b50), 0);
    local.set(u16(20), 4); // version needed
    local.set(u16(0x0800), 6); // UTF-8 names
    local.set(u16(0), 8); // method: stored
    local.set(u16(dosTime), 10);
    local.set(u16(dosDate), 12);
    local.set(u32(crc), 14);
    local.set(u32(size), 18);
    local.set(u32(size), 22);
    local.set(u16(nameBytes.length), 26);
    local.set(u16(0), 28);
    local.set(nameBytes, 30);
    localParts.push(local, e.data);

    const central = new Uint8Array(46 + nameBytes.length);
    central.set(u32(0x02014b50), 0);
    central.set(u16(20), 4);
    central.set(u16(20), 6);
    central.set(u16(0x0800), 8);
    central.set(u16(0), 10);
    central.set(u16(dosTime), 12);
    central.set(u16(dosDate), 14);
    central.set(u32(crc), 16);
    central.set(u32(size), 20);
    central.set(u32(size), 24);
    central.set(u16(nameBytes.length), 28);
    central.set(u16(0), 30); // extra
    central.set(u16(0), 32); // comment
    central.set(u16(0), 34); // disk
    central.set(u16(0), 36); // internal attrs
    central.set(u32(0), 38); // external attrs
    central.set(u32(offset), 42);
    central.set(nameBytes, 46);
    centralParts.push(central);

    offset += local.length + size;
  }

  const centralSize = centralParts.reduce((a, p) => a + p.length, 0);
  const eocd = new Uint8Array(22);
  eocd.set(u32(0x06054b50), 0);
  eocd.set(u16(0), 4);
  eocd.set(u16(0), 6);
  eocd.set(u16(entries.length), 8);
  eocd.set(u16(entries.length), 10);
  eocd.set(u32(centralSize), 12);
  eocd.set(u32(offset), 16);
  eocd.set(u16(0), 20);

  const all = [...localParts, ...centralParts, eocd];
  const total = all.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of all) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function runsToOoxml(runs: DocRun[]): string {
  let xml = "";
  for (const r of runs) {
    const props: string[] = [];
    if (r.bold) props.push("<w:b/>");
    if (r.italic) props.push("<w:i/>");
    if (r.underline) props.push('<w:u w:val="single"/>');
    if (r.strike) props.push('<w:strike/>');
    if (r.code) props.push('<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>');
    const rPr = props.length ? `<w:rPr>${props.join("")}</w:rPr>` : "";
    const chunks = r.text.split("\n");
    for (let i = 0; i < chunks.length; i++) {
      if (i > 0) xml += `<w:r>${rPr}<w:br/></w:r>`;
      if (chunks[i]) {
        xml += `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(chunks[i])}</w:t></w:r>`;
      }
    }
  }
  return xml;
}

function para(style: string | null, runsXml: string): string {
  const pPr = style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : "";
  return `<w:p>${pPr}${runsXml}</w:p>`;
}

/**
 * Minimal-but-valid .docx: document.xml + styles.xml + the required
 * relationship parts. Lists become bullet/number-prefixed paragraphs
 * (real Word numbering XML needs numbering.xml — documented
 * simplification; the text content is identical).
 */
export function buildDocx(title: string, bodyHtml: string, now?: Date): Uint8Array {
  const ts = now ?? new Date();
  const blocks = parseDocBlocks(bodyHtml);
  const paras: string[] = [];

  const safeTitle = decodeEntities(title).trim() || "Document";
  paras.push(para("Title", runsToOoxml([{ text: safeTitle, bold: true }])));

  for (const b of blocks) {
    switch (b.type) {
      case "heading":
        paras.push(para(`Heading${b.level}`, runsToOoxml(b.runs)));
        break;
      case "paragraph":
        paras.push(para(null, runsToOoxml(b.runs)));
        break;
      case "list-item":
        paras.push(
          para("ListParagraph", runsToOoxml([{ text: b.ordered ? `${b.index}. ` : "\u2022 ", bold: false }, ...b.runs])),
        );
        break;
      case "quote":
        paras.push(para("Quote", runsToOoxml(b.runs)));
        break;
      case "code-block": {
        for (const line of b.text.split("\n")) {
          paras.push(para(null, runsToOoxml([{ text: line, code: true }])));
        }
        break;
      }
    }
  }

  const documentXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
    "<w:body>",
    ...paras,
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417"/></w:sectPr>',
    "</w:body>",
    "</w:document>",
  ].join("");

  const stylesXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:sz w:val="22"/></w:rPr></w:style>',
    '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:rPr><w:sz w:val="56"/><w:b/></w:rPr></w:style>',
    '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="48"/></w:rPr></w:style>',
    '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style>',
    '<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style>',
    '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/></w:pPr></w:style>',
    '<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/></w:pPr><w:rPr><w:i/><w:color w:val="404040"/></w:rPr></w:style>',
    "</w:styles>",
  ].join("");

  const contentTypes = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>',
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>',
    "</Types>",
  ].join("");

  const rootRels = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>',
    "</Relationships>",
  ].join("");

  const docRels = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
    "</Relationships>",
  ].join("");

  const enc = new TextEncoder();
  return buildStoredZip(
    [
      { name: "[Content_Types].xml", data: enc.encode(contentTypes) },
      { name: "_rels/.rels", data: enc.encode(rootRels) },
      { name: "word/document.xml", data: enc.encode(documentXml) },
      { name: "word/_rels/document.xml.rels", data: enc.encode(docRels) },
      { name: "word/styles.xml", data: enc.encode(stylesXml) },
    ],
    ts,
  );
}
