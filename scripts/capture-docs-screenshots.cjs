/**
 * Evidence capture: real screenshots of LWD Docs in a real Chrome with
 * the extension loaded and the mock AI host registered. Output goes to
 * test-evidence/docs-v1.11/ (committed to the repo).
 */

const path = require("node:path");
const fs = require("node:fs");
const { launchExtensionContext, EXTENSION_ID } = require("../tests/e2e/fixtures/extension.cjs");

const OUT = path.resolve(__dirname, "..", "test-evidence", "docs-v1.11");

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const { context } = await launchExtensionContext();
  const page = await context.newPage();
  await page.goto(`chrome-extension://${EXTENSION_ID}/docs.html`);
  await page.waitForSelector('#editor[data-ready="1"]');
  await page.setViewportSize({ width: 1440, height: 900 });

  // Compose a realistic document with mixed formatting.
  const editor = page.locator("#editor");
  await editor.click();
  await page.keyboard.type("Product Launch Plan");
  await page.keyboard.press("Control+a");
  await page.click('.tool-btn[data-block="h1"]');
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("The quick brown fox jumps over the lazy dog near teh river bank while teh team prepares.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Launch checklist:");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Ship the beta build to the pilot group");
  await page.click('.tool-btn[data-cmd="insertUnorderedList"]');
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Collect pilot feedback and triage the top five issues");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Publish the announcement post");
  // Wait for local rules + autosave to settle.
  await page.waitForTimeout(1800);

  // 1. Full workspace with Review panel + local suggestion cards.
  await page.screenshot({ path: path.join(OUT, "01-docs-workspace-review.png"), fullPage: false });

  // 2. Mock AI check over the document.
  await page.click("#aiCheckBtn");
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(OUT, "02-review-ai-check.png") });

  // 3. AI Assist panel with a mock rewrite result card.
  await page.keyboard.press("Control+Home");
  await page.keyboard.press("Shift+End");
  await page.click("#ptab-ai");
  await page.click('#panel-ai .action-btn[data-op="improve"]');
  await page.waitForSelector("#aiResultHost .result-card textarea", { timeout: 15_000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, "03-ai-assist-result.png") });

  // 4. Humanize panel (signal meter + honesty note).
  await page.click("#ptab-humanize");
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(OUT, "04-humanize-signal.png") });

  // 5. Humanized draft card.
  await page.click("#humanizeBtn");
  await page.waitForSelector("#humanResultHost .result-card textarea", { timeout: 10_000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, "05-humanize-result.png") });

  // 6. Version history dialog.
  await page.click("#historyBtn");
  await page.waitForSelector("#historyDialog[open]");
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, "06-version-history.png") });
  await page.click("#historyCloseBtn");

  // 7. Export menu.
  await page.click("#exportBtn");
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, "07-export-menu.png") });

  // 8. Multi-document sidebar + title.
  await page.locator("#docTitle").click();
  await page.locator("#docTitle").fill("Product Launch Plan — v1");
  await page.waitForTimeout(1200);
  await page.click("#newDocBtn");
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, "08-sidebar-multi-doc.png") });

  // 9. Responsive overlay (900px viewport, assist panel open via FAB).
  const page2 = await context.newPage();
  await page2.goto(`chrome-extension://${EXTENSION_ID}/docs.html`);
  await page2.waitForSelector('#editor[data-ready="1"]');
  await page2.setViewportSize({ width: 900, height: 780 });
  await page2.waitForTimeout(400);
  await page2.click("#panelFab");
  await page2.waitForTimeout(500);
  await page2.screenshot({ path: path.join(OUT, "09-responsive-panel.png") });

  await context.close();
  const files = fs.readdirSync(OUT);
  console.log("Captured:", files.join(", "));

}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
