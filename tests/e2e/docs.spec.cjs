/**
 * LWD Docs E2E — full-page writing workspace in a real Chrome with the
 * extension loaded and the mock native host (LOCAL_MOCK_AI=true).
 *
 * Covers the human path: create/type/format, autosave + persistence,
 * local suggestion apply, mock-AI check + apply, mock-AI rewrite with
 * Replace-scope, version history restore, exports (including real
 * .docx bytes), multi-document sidebar, and the responsive assist panel.
 */

const { test, expect } = require("@playwright/test");
const fs = require("node:fs");
const { launchExtensionContext, EXTENSION_ID } = require("./fixtures/extension.cjs");

const DOCS_URL = `chrome-extension://${EXTENSION_ID}/docs.html`;

async function openDocs(context) {
  const page = await context.newPage();
  await page.goto(DOCS_URL);
  await page.waitForLoadState("domcontentloaded");
  // data-ready="1" flips on after the initial document load — typing
  // before it can be wiped (the init race the gate exists to prevent).
  await page.waitForSelector('#editor[data-ready="1"]', { timeout: 15_000 });
  return page;
}

async function typeInEditor(page, text) {
  await page.click("#editor");
  await page.keyboard.type(text);
}

test.describe("LWD Docs", () => {
  test("creates a default document, autosaves, and persists across reload", async () => {
    const { context } = await launchExtensionContext();
    try {
      const page = await openDocs(context);
      // Demo banner must NOT appear when the extension runtime is real.
      await expect(page.locator(".docs-sidebar .offline-banner")).toHaveCount(0);

      await typeInEditor(page, "The quick brown fox jumps over the lazy dog");
      await expect(page.locator("#docWords")).toContainText("9 words", { timeout: 10_000 });

      // Autosave (800 ms debounce) → "Saved" chip + persistence.
      await expect(page.locator("#saveState")).toContainText("Saved", { timeout: 10_000 });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector("#editor");
      await expect(page.locator("#editor")).toContainText("The quick brown fox", {
        timeout: 10_000,
      });
    } finally {
      await context.close();
    }
  });

  test("formats with the toolbar — heading and bold", async () => {
    const { context } = await launchExtensionContext();
    try {
      const page = await openDocs(context);
      await typeInEditor(page, "Quarterly Plan");
      await page.keyboard.press("Control+a");
      await page.click('.tool-btn[data-block="h1"]');
      await expect(page.locator("#editor h1")).toHaveText("Quarterly Plan", { timeout: 5_000 });

      await page.keyboard.press("Control+End");
      await page.keyboard.press("Enter");
      await page.keyboard.type("bold words here");
      await page.keyboard.press("Home");
      await page.keyboard.press("Shift+End");
      await page.click('.tool-btn[data-cmd="bold"]');
      await expect(page.locator("#editor b")).toHaveText("bold words here", { timeout: 5_000 });
    } finally {
      await context.close();
    }
  });

  test("local suggestions appear live and Apply fixes the text", async () => {
    const { context } = await launchExtensionContext();
    try {
      const page = await openDocs(context);
      await typeInEditor(page, "teh quick test");
      // Local rule engine runs on a 700 ms debounce.
      const card = page.locator(".issue-card", { hasText: "teh" }).first();
      await expect(card).toBeVisible({ timeout: 10_000 });
      await card.locator("button", { hasText: "Apply" }).click();
      await expect(page.locator("#editor")).toContainText("the quick test", { timeout: 10_000 });
      await expect(page.locator("#editor")).not.toContainText("teh ");
    } finally {
      await context.close();
    }
  });

  test("mock AI check returns a suggestion card that applies", async () => {
    const { context } = await launchExtensionContext();
    try {
      const page = await openDocs(context);
      await typeInEditor(page, "She don't like it.");
      await page.click("#aiCheckBtn");
      // The replacement lives in the card's input VALUE, so filter by the
      // explanation text (the original "don't" is text content).
      const card = page.locator("#issuesList .issue-card", { hasText: "Subject-verb agreement" }).first();
      await expect(card).toBeVisible({ timeout: 15_000 });
      await expect(card.locator(".issue-pill")).toHaveText("grammar");
      await expect(card.locator("input.issue-edit")).toHaveValue("doesn't");
      await card.locator("button", { hasText: "Apply" }).click();
      await expect(page.locator("#editor")).toContainText("She doesn't like it.", {
        timeout: 10_000,
      });
    } finally {
      await context.close();
    }
  });

  test("AI rewrite on a selection produces a card; Replace scope applies it", async () => {
    const { context } = await launchExtensionContext();
    try {
      const page = await openDocs(context);
      await typeInEditor(page, "improve me");
      await page.keyboard.press("Control+a");
      await page.click("#ptab-ai");
      await expect(page.locator("#aiScope")).toContainText("Selection", { timeout: 5_000 });
      await page.click('#panel-ai .action-btn[data-op="improve"]');
      const ta = page.locator("#aiResultHost .result-card textarea");
      await expect(ta).toHaveValue("IMPROVE ME", { timeout: 15_000 });
      await page.locator("#aiResultHost .result-card button", { hasText: "Replace scope" }).click();
      await expect(page.locator("#editor")).toContainText("IMPROVE ME", { timeout: 10_000 });
    } finally {
      await context.close();
    }
  });

  test("version history snapshots on Ctrl+S and restores an older state", async () => {
    const { context } = await launchExtensionContext();
    try {
      const page = await openDocs(context);
      await typeInEditor(page, "v1 text");
      await page.keyboard.press("Control+s");
      await expect(page.locator("#toast")).toContainText("Snapshot saved", { timeout: 10_000 });
      await page.keyboard.press("Control+End");
      await page.keyboard.type(" plus more");
      await page.keyboard.press("Control+s");
      await expect(page.locator("#toast")).toContainText("Snapshot saved", { timeout: 10_000 });

      await page.click("#historyBtn");
      await expect(page.locator("#historyDialog")).toBeVisible();
      const rows = page.locator("#versionList .version-row");
      await expect(rows).toHaveCount(2, { timeout: 10_000 });
      // Rows are newest-first — the last row is the oldest snapshot.
      await rows.last().locator("button", { hasText: "Restore" }).click();
      await expect(page.locator("#editor")).toHaveText("v1 text", { timeout: 10_000 });
      await page.click("#historyCloseBtn");
    } finally {
      await context.close();
    }
  });

  test("export menu downloads a real .docx (PK zip signature)", async () => {
    const { context } = await launchExtensionContext();
    try {
      const page = await openDocs(context);
      await typeInEditor(page, "Export me please");
      await page.click("#exportBtn");
      await expect(page.locator("#exportMenu")).toBeVisible();
      for (const fmt of ["Markdown (.md)", "Plain text (.txt)", "HTML (.html)", "Word (.docx)"]) {
        await expect(page.locator("#exportMenu button", { hasText: fmt })).toBeVisible();
      }
      const downloadPromise = page.waitForEvent("download", { timeout: 15_000 });
      await page.locator('#exportMenu button[data-format="docx"]').click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toMatch(/\.docx$/);
      const bytes = fs.readFileSync(await download.path());
      expect(bytes.length).toBeGreaterThan(0);
      expect(bytes[0]).toBe(0x50); // "P"
      expect(bytes[1]).toBe(0x4b); // "K"
    } finally {
      await context.close();
    }
  });

  test("sidebar supports multiple documents, titles, and search", async () => {
    const { context } = await launchExtensionContext();
    try {
      const page = await openDocs(context);
      await typeInEditor(page, "first doc body");
      await page.click("#newDocBtn");
      await expect(page.locator(".doc-item")).toHaveCount(2, { timeout: 10_000 });

      // Rename the active doc; the sidebar reflects it after autosave.
      const title = page.locator("#docTitle");
      await title.click();
      await title.fill("Renamed Document");
      await page.keyboard.press("Tab");
      await expect(page.locator(".doc-item", { hasText: "Renamed Document" })).toBeVisible({
        timeout: 10_000,
      });

      await page.locator("#docSearch").fill("Renamed");
      await expect(page.locator(".doc-item")).toHaveCount(1, { timeout: 5_000 });
      await page.locator("#docSearch").fill("");
      await expect(page.locator(".doc-item")).toHaveCount(2);
    } finally {
      await context.close();
    }
  });

  test("assist panel overlays responsively below 1100px via the FAB", async () => {
    const { context } = await launchExtensionContext();
    try {
      const page = await openDocs(context);
      await page.setViewportSize({ width: 900, height: 700 });
      await expect(page.locator("#panelFab")).toBeVisible({ timeout: 5_000 });
      const panel = page.locator("#docsPanel");
      await page.click("#panelFab");
      await expect(panel).toHaveClass(/open/, { timeout: 5_000 });
      await page.click("#panelFab");
      await expect(panel).not.toHaveClass(/open/);
    } finally {
      await context.close();
    }
  });
});
