/**
 * Tests for shared/docs-html.ts — sanitizer, exporters, DOCX zip bytes.
 *
 * Security-first: every test that feeds hostile markup expects the
 * dangerous construct to VANISH (fail closed), not merely be escaped.
 */

import { describe, expect, it } from "vitest";
import {
  buildDocx,
  decodeEntities,
  docHtmlToMarkdown,
  docHtmlToText,
  parseDocBlocks,
  sanitizeDocHtml,
  wrapStandaloneHtml,
} from "../extension/src/shared/docs-html";
import { markdownToDocHtml } from "../extension/src/shared/docs-store";

describe("sanitizeDocHtml", () => {
  it("strips script/style/iframe content entirely", () => {
    expect(sanitizeDocHtml("safe<script>alert(1)</script>text")).toBe("safetext");
    expect(sanitizeDocHtml("a<style>*{x:y}</style>b")).toBe("ab");
    expect(sanitizeDocHtml("a<iframe src='x'>fallback</iframe>b")).toBe("ab");
  });

  it("strips event handler attributes", () => {
    const out = sanitizeDocHtml("<p onclick=\"alert(1)\" onmouseover=\"x\">hi</p>");
    expect(out).toBe("<p>hi</p>");
    expect(out).not.toContain("onclick");
  });

  it("keeps safe links and drops unsafe schemes", () => {
    expect(sanitizeDocHtml('<a href="https://example.com">x</a>')).toBe(
      '<a href="https://example.com">x</a>',
    );
    expect(sanitizeDocHtml('<a href="mailto:a@b.c">x</a>')).toBe(
      '<a href="mailto:a@b.c">x</a>',
    );
    expect(sanitizeDocHtml('<a href="javascript:alert(1)">x</a>')).toBe("<a>x</a>");
    expect(sanitizeDocHtml('<a href="data:text/html,<script>alert(1)</script>">x</a>')).toBe(
      "<a>x</a>",
    );
  });

  it("drops unknown tags but keeps their text", () => {
    expect(sanitizeDocHtml("<font size=5>big</font>")).toBe("big");
    expect(sanitizeDocHtml("<table><tr><td>cell</td></tr></table>")).toContain("cell");
  });

  it("drops img tags", () => {
    expect(sanitizeDocHtml("<p>before<img src='https://x/y.png' alt='pic'>after</p>")).toBe(
      "<p>before after</p>",
    );
  });

  it("handles stray angle brackets as text", () => {
    expect(sanitizeDocHtml("a < b and 3<x>y")).not.toContain("<x");
    const out = sanitizeDocHtml("2 < 3");
    expect(out).toContain("&lt;");
  });

  it("closes unclosed tags (well-formed output)", () => {
    expect(sanitizeDocHtml("<p>hello")).toBe("<p>hello</p>");
    expect(sanitizeDocHtml("<b>bold<i>both")).toBe("<b>bold<i>both</i></b>");
  });

  it("removes comments and doctype/CDATA blobs", () => {
    expect(sanitizeDocHtml("a<!-- secret -->b<!doctype html>c")).toBe("abc");
  });

  it("skips script body even with tag-looking content inside", () => {
    expect(sanitizeDocHtml("<script>var x = '<p>not really</p>';</script>ok")).toBe("ok");
  });

  it("keeps the editor vocabulary round-trip stable", () => {
    const html =
      "<h1>Title</h1><p>Some <b>bold</b> and <i>italic</i> text</p><ul><li>one</li><li>two</li></ul><blockquote>quoted</blockquote>";
    expect(sanitizeDocHtml(html)).toBe(html);
  });
});

describe("docHtmlToText", () => {
  it("renders headings, paragraphs and lists as plain lines", () => {
    const html =
      "<h1>Plan</h1><p>First para.</p><ol><li>alpha</li><li>beta</li></ol><ul><li>dot</li></ul>";
    expect(docHtmlToText(html)).toBe("Plan\nFirst para.\n1. alpha\n2. beta\n• dot");
  });

  it("renders blockquote and code blocks", () => {
    expect(docHtmlToText("<blockquote>wise words</blockquote>")).toBe("wise words");
    expect(docHtmlToText("<pre><code>line one\nline two</code></pre>")).toBe(
      "line one\nline two",
    );
  });

  it("treats <br> as a line break inside a paragraph", () => {
    expect(docHtmlToText("<p>a<br>b</p>")).toBe("a\nb");
  });

  it("collapses whitespace and never glues words when tags drop", () => {
    expect(docHtmlToText("<p>word</p><section>next</section>")).toBe("word\nnext");
  });

  it("decodes entities", () => {
    expect(docHtmlToText("<p>fish &amp; chips &#8212; done</p>")).toBe("fish & chips — done");
  });
});

describe("docHtmlToMarkdown", () => {
  it("converts the editor vocabulary to CommonMark-ish markdown", () => {
    const html =
      "<h1>Head</h1><h2>Sub</h2><p>A <b>bold</b>, <i>italic</i> and <s>struck</s> sentence with a <a href=\"https://example.com\">link</a>.</p><ol><li>first</li><li>second</li></ol><blockquote>quote</blockquote>";
    const md = docHtmlToMarkdown(html);
    expect(md).toContain("# Head");
    expect(md).toContain("## Sub");
    expect(md).toContain("**bold**");
    expect(md).toContain("*italic*");
    expect(md).toContain("~~struck~~");
    expect(md).toContain("[link](https://example.com)");
    expect(md).toContain("1. first");
    expect(md).toContain("2. second");
    expect(md).toContain("> quote");
  });

  it("fences code blocks", () => {
    const md = docHtmlToMarkdown("<pre><code>x = 1\ny = 2</code></pre>");
    expect(md).toContain("```\nx = 1\ny = 2\n```");
  });

  it("escapes markdown specials in literal text", () => {
    expect(docHtmlToMarkdown("<p>5 * 3 and _under_</p>")).toContain("5 \\* 3 and \\_under\\_");
  });
});

describe("markdownToDocHtml", () => {
  it("converts headings, lists, emphasis, fences and quotes", () => {
    const md = [
      "# Title",
      "",
      "Some **bold** and *italic* with `code`.",
      "",
      "- one",
      "- two",
      "",
      "> quoted line",
      "",
      "```",
      "let x = 1",
      "```",
      "",
      "1. a",
      "2. b",
    ].join("\n");
    const html = markdownToDocHtml(md);
    expect(html).toContain("<h1>Title</h1>");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<em>italic</em>");
    expect(html).toContain("<code>code</code>");
    expect(html).toContain("<ul><li>one</li><li>two</li></ul>");
    expect(html).toContain("<blockquote><p>quoted line</p></blockquote>");
    expect(html).toContain("<pre><code>let x = 1</code></pre>");
    expect(html).toContain("<ol><li>a</li><li>b</li></ol>");
  });

  it("never passes raw HTML through from markdown", () => {
    const html = markdownToDocHtml("<script>alert(1)</script> plain");
    expect(html).not.toContain("<script");
  });
});

describe("parseDocBlocks", () => {
  it("maps the editor vocabulary onto typed blocks", () => {
    const blocks = parseDocBlocks(
      "<h1>H</h1><p>para <b>b</b></p><ul><li>li1</li><li>li2</li></ul>",
    );
    expect(blocks.map((b) => b.type)).toEqual(["heading", "paragraph", "list-item", "list-item"]);
  });

  it("numbers ordered list items in document order", () => {
    const blocks = parseDocBlocks("<ol><li>a</li><li>b</li><li>c</li></ol>");
    const items = blocks.filter((b) => b.type === "list-item");
    expect(items.map((b) => (b as { index: number }).index)).toEqual([1, 2, 3]);
  });
});

describe("wrapStandaloneHtml", () => {
  it("produces a standalone document with the escaped title", () => {
    const out = wrapStandaloneHtml('A "<b>quote</b>"', "<p>body</p>");
    // The whole title is escaped — markup in a title can never survive.
    expect(out).toContain("<title>A &quot;&lt;b&gt;quote&lt;/b&gt;&quot;</title>");
    expect(out).toContain("<p>body</p>");
    expect(out.startsWith("<!doctype html>")).toBe(true);
  });
});

describe("buildDocx", () => {
  /** Minimal stored-zip reader: local header + data, no compression. */
  function readZipEntries(buf: Uint8Array): Map<string, Uint8Array> {
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const entries = new Map<string, Uint8Array>();
    // Walk local file headers from the start (STORED, so sizes are exact).
    let off = 0;
    while (off + 30 <= buf.length && dv.getUint32(off, true) === 0x04034b50) {
      const nameLen = dv.getUint16(off + 26, true);
      const extraLen = dv.getUint16(off + 28, true);
      const size = dv.getUint32(off + 18, true);
      const name = new TextDecoder().decode(buf.subarray(off + 30, off + 30 + nameLen));
      entries.set(name, buf.subarray(off + 30 + nameLen + extraLen, off + 30 + nameLen + extraLen + size));
      off += 30 + nameLen + extraLen + size;
    }
    return entries;
  }

  function crc32(buf: Uint8Array): number {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  it("produces a structurally valid OOXML zip with correct CRCs", () => {
    const bytes = buildDocx(
      "My title",
      "<h1>Heading</h1><p>A <b>bold</b> paragraph.</p><ul><li>item</li></ul>",
      new Date(2025, 0, 15, 10, 30, 30),
    );
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(dv.getUint32(0, true)).toBe(0x04034b50); // local file header magic

    const entries = readZipEntries(bytes);
    expect([...entries.keys()].sort()).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "word/_rels/document.xml.rels",
      "word/document.xml",
      "word/styles.xml",
    ]);

    // CRC stored in each local header must match the payload.
    let off = 0;
    while (off + 30 <= bytes.length && dv.getUint32(off, true) === 0x04034b50) {
      const nameLen = dv.getUint16(off + 26, true);
      const extraLen = dv.getUint16(off + 28, true);
      const size = dv.getUint32(off + 18, true);
      const crc = dv.getUint32(off + 14, true);
      const name = new TextDecoder().decode(bytes.subarray(off + 30, off + 30 + nameLen));
      const data = bytes.subarray(off + 30 + nameLen + extraLen, off + 30 + nameLen + extraLen + size);
      expect(crc32(data)).toBe(crc);
      off += 30 + nameLen + extraLen + size;
    }

    const docXml = new TextDecoder().decode(entries.get("word/document.xml")!);
    expect(docXml).toContain("<w:document");
    expect(docXml).toContain("Heading");
    expect(docXml).toContain("bold");
    // The bullet prefix is its own run (ListParagraph style).
    expect(docXml).toContain("\u2022 ");
    expect(docXml).toContain("item");
    const styles = new TextDecoder().decode(entries.get("word/styles.xml")!);
    expect(styles).toContain("Heading1");
  });

  it("escapes XML-sensitive characters in content", () => {
    const bytes = buildDocx("T", "<p>fish &amp; <b>chips</b> — \"quoted\"</p>");
    const entries = readZipEntries(bytes);
    const docXml = new TextDecoder().decode(entries.get("word/document.xml")!);
    expect(docXml).toContain("fish &amp; ");
    expect(docXml).toContain("chips");
    expect(docXml).toContain("&quot;quoted&quot;");
    // The em dash and quotes survive as escaped XML, never as raw markup.
    expect(docXml).not.toContain('<w:t xml:space="preserve">"');
  });
});

describe("decodeEntities", () => {
  it("decodes named and numeric entities and leaves unknown alone", () => {
    expect(decodeEntities("&amp; &lt; &nbsp; &#65; &#x42; &nosuch;")).toBe(
      "& < \u00a0 A B &nosuch;",
    );
  });
});
