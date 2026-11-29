/**
 * E2E regressions for the bugs found by the 2026-11-29 full human pass
 * (5 real bugs the unit and packaged suites had all missed). These three
 * scenarios pin the shipped behavior at the real-Chrome level so the
 * fixes can never silently regress:
 *
 * 1. Ghost highlights — clearing/emptying the editor must remove every
 *    highlight overlay (the old code left markers floating over the page).
 *
 * 2. Master disable — toggling the assistant OFF in the popup must clear
 *    stale markers immediately and stop analysis until re-enabled (the
 *    old code left stale highlights until the next focus/rescan).
 *
 * 3. Floating-widget menu — the widget's dropdown must be reachable by a
 *    real mouse click and its "Pause on this site" item must suppress
 *    analysis live (the old blur-before-click race made the menu
 *    unreachable for every real user).
 */

const { test, expect } = require("@playwright/test");
const {
  launchExtensionContext,
  EXTENSION_ID,
  ensureHttpServer,
} = require("./fixtures/extension.cjs");

const MARKER = "[data-lwa-highlight][data-issue-id]";
const LOCAL_RULE_TEXT = "teh report is recieved";

async function openPage(context, pageName) {
  const port = await ensureHttpServer();
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${port}/${pageName}`, {
    waitUntil: "domcontentloaded",
  });
  return page;
}

test.describe("Human-pass regressions", () => {
  test("ghost highlights are cleared when the editor is emptied", async () => {
    const { context } = await launchExtensionContext();
    try {
      const page = await openPage(context, "textarea.html");

      // Type a sentence the offline rule engine flags instantly.
      await page.fill("#editor", "");
      await page.focus("#editor");
      await page.keyboard.type(LOCAL_RULE_TEXT, { delay: 25 });
      await page.waitForSelector(MARKER, { timeout: 15_000 });
      expect((await page.locator(MARKER).count()) > 0).toBe(true);

      // Empty the editor — no ghost overlays may survive.
      await page.fill("#editor", "");
      await expect
        .poll(async () => await page.locator(MARKER).count(), { timeout: 5_000 })
        .toBe(0);

      // Analysis still runs afterwards: the marker comes back.
      await page.focus("#editor");
      await page.keyboard.type(LOCAL_RULE_TEXT, { delay: 25 });
      await page.waitForSelector(MARKER, { timeout: 15_000 });
    } finally {
      await context.close();
    }
  });

  test("master disable clears stale markers and stops analysis until re-enabled", async () => {
    const { context } = await launchExtensionContext();
    try {
      const page = await openPage(context, "textarea.html");
      await page.fill("#editor", "");
      await page.focus("#editor");
      await page.keyboard.type(LOCAL_RULE_TEXT, { delay: 25 });
      await page.waitForSelector(MARKER, { timeout: 15_000 });

      // Toggle the assistant OFF in the popup. The checkbox is visually
      // hidden inside a styled <label class="switch"> (custom slider), so
      // click the label — a real user gesture that toggles the input.
      const popup = await context.newPage();
      await popup.goto(`chrome-extension://${EXTENSION_ID}/popup.html`);
      await popup
        .locator("label.switch:has(#enabledToggle)")
        .waitFor({ state: "visible", timeout: 10_000 });
      await popup.locator("label.switch:has(#enabledToggle)").click();
      await expect
        .poll(async () => await popup.locator("#enabledToggle").isChecked(), {
          timeout: 5_000,
        })
        .toBe(false);

      // Stale markers are cleared immediately (storage.onChanged detach).
      await expect
        .poll(async () => await page.locator(MARKER).count(), { timeout: 8_000 })
        .toBe(0);

      // …and no new analysis happens while disabled.
      await page.focus("#editor");
      await page.keyboard.type(" She don't like it. teh ", { delay: 25 });
      await page.waitForTimeout(2_000);
      expect(await page.locator(MARKER).count()).toBe(0);

      // Re-enabling restores analysis in place.
      await popup.locator("label.switch:has(#enabledToggle)").click();
      await expect
        .poll(async () => await popup.locator("#enabledToggle").isChecked(), {
          timeout: 5_000,
        })
        .toBe(true);
      await page.focus("#editor");
      await page.keyboard.type(LOCAL_RULE_TEXT, { delay: 25 });
      await expect
        .poll(async () => (await page.locator(MARKER).count()) > 0, {
          timeout: 15_000,
        })
        .toBe(true);
    } finally {
      await context.close();
    }
  });

  test("floating-widget menu pauses and resumes the site", async () => {
    const { context, background } = await launchExtensionContext();
    try {
      const port = await ensureHttpServer();
      const page = await context.newPage();
      await page.goto(`http://127.0.0.1:${port}/textarea.html`, {
        waitUntil: "domcontentloaded",
      });
      const pageHost = `127.0.0.1:${port}`;

      await page.fill("#editor", "");
      await page.focus("#editor");
      await page.keyboard.type(LOCAL_RULE_TEXT, { delay: 25 });
      await page.waitForSelector(MARKER, { timeout: 15_000 });

      // The widget docks to the focused editor; open its dropdown menu
      // with a real click (mousedown → mouseup → click).
      const trigger = page.locator('button[data-lwa-widget="true"]').first();
      await trigger.waitFor({ state: "visible", timeout: 10_000 });
      await trigger.click();
      const menu = page.locator('[role="menu"]');
      await menu.waitFor({ state: "visible", timeout: 5_000 });

      // Pause via the menu item.
      await menu.locator('[role="menuitem"]', { hasText: "Pause on this site" }).click();

      // Pausing detaches editors → markers cleared; typing produces none.
      await expect
        .poll(async () => await page.locator(MARKER).count(), { timeout: 8_000 })
        .toBe(0);
      await page.focus("#editor");
      await page.keyboard.type(" teh again ", { delay: 25 });
      await page.waitForTimeout(2_000);
      expect(await page.locator(MARKER).count()).toBe(0);

      // While paused the widget itself hides (shipped behavior — pause
      // detaches every editor). Resume via the shipped storage path: the
      // popup's Resume button is disabled when the popup runs as a plain
      // tab (its active-tab lookup resolves to the popup page itself — a
      // documented environment limitation, UI-verified by the human pass
      // in a real popup). Flipping the same "paused:<host>" key from the
      // background service worker exercises the identical resume chain:
      // storage.onChanged → shouldRunOnSite → editors re-attach.
      await expect
        .poll(async () => await trigger.isVisible(), { timeout: 5_000 })
        .toBe(false);

      await background.evaluate(async (host) => {
        await chrome.storage.local.remove("paused:" + host);
      }, pageHost);

      // Resuming re-attaches editors: markers come back on typing.
      await page.focus("#editor");
      await page.keyboard.type(LOCAL_RULE_TEXT, { delay: 25 });
      await expect
        .poll(async () => (await page.locator(MARKER).count()) > 0, {
          timeout: 15_000,
        })
        .toBe(true);
    } finally {
      await context.close();
    }
  });
});
