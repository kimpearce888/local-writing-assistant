# Human-like E2E pass — every option, feature and item, driven like a user

**Date:** 2026-11-29 · **Build:** extension `dist` at repo tip (with this pass's fixes) ·
**Runner:** real Chromium 159 (Playwright persistent context, unpacked extension, Xvfb display) ·
**AI path:** mock native host (`LOCAL_MOCK_AI=true`) — deterministic outputs

## Scope

Every user-reachable surface was driven by scripted interaction (clicks, typing,
keyboard, file uploads, downloads) and asserted on UI state, storage state, or
downstream effects — plus screenshots at each step:

| Part | Surfaces | Scenarios |
|---|---|---|
| Part 1 | Content script (inline markers, suggestion popup, stale protection, sensitive fields, floating widget menu, snippets, disable/enable), Popup (status, insights, connection test, diagnostics, pause/resume, site enable/disable), Options (all 15 toggles, all selects, numeric persistence, dictionary, snippets, exclusions, export/import incl. hostile-file clamping, reset, diagnostics) | 37 |
| Part 2a | Side panel (tabs, check flow, accept/dismiss/accept-all, insights dashboard, tone, synonyms, **all 41 writing actions**, custom instruction, copy, select→panel→Replace-on-page, empty-text feedback) | 16 |
| Part 2b | Humanize feature (ON/OFF difference, determinism), background registrations (context menus, keyboard commands), native host protocol roundtrip (framed stdio), installer script syntax | 8 |

**Result: 57 PASS, 0 FAIL, 5 NOTEs (honest environment limits — see below).**
Raw evidence: `results-part1.json`, `results-part2a.json`, `results-part2b.json`,
`screenshots/` (62 PNGs).

## Bugs found by this pass — all fixed in the same change set

1. **Widget menu was unreachable for a real user** (`floating-widget.ts`).
   Mousedown on the widget's trigger focused the button → the editor blurred →
   the blur handler hid the widget *before the click could land* — the menu
   could never open for anyone. Traced with a capture-phase event log
   (`mousedown → blur → hide → click lands on body`). Fix: the widget root
   `preventDefault()`s mousedown so focus never leaves the editor; clicks
   (and their user-gesture status, needed by `sidePanel.open()`) still fire.
   Verified: menu opens with all 5 items, every item works.

2. **Reset settings silently did nothing** (`options/index.ts`). Clicking Reset
   blurs the control the user just edited; the browser then fires that
   control's `change` event, whose async `saveFromUI` write raced past
   `resetSettings()`'s defaults write and resurrected the pre-reset values
   (traced: change dispatched 2 ms before the reset write, landing 2 ms after
   it — final state = old values). Fix: a reset guard arms on the button's
   mousedown+focus (deterministically before the blur→change) and
   re-checks after every await in `saveFromUI`. Verified: reset now lands
   defaults for mouse and keyboard paths.

3. **Ghost highlights over an emptied editor** (`suggestion-engine.ts`).
   `analyze()` early-returned on empty text without completing, so the
   previous text's issues/markers/badge stayed visible over a now-empty field.
   Fix: the empty-text path hands the completion callback an empty result.

4. **Master disable toggle left stale markers** (`content/index.ts`). Pause and
   site exclusions cleared highlights live, but the Enable toggle only gated
   future analysis — old markers lingered until the next focus. Fix: the
   settings-change handler now detaches everything when `enabled` flips off
   and rescans when it flips back on.

5. **Synonyms silent no-op** (`sidepanel/index.ts`). A model reply that parses
   to zero usable synonyms left the list empty with no message — the button
   just appeared to do nothing. Fix: a muted "(no synonyms found)" placeholder,
   matching the dictionary list's "(empty)" convention.

6. **Copy fixes** — the snippet doc-comment contradicted the tested
   whitespace-stripping contract (`snippets.ts`), and the Options error message
   promised a "no spaces" rejection that never happens; both now describe the
   real contract.

## Automated gates re-run after the fixes (all green)

| Gate | Result |
|---|---|
| `npm run typecheck` + `typecheck:tests` | PASS |
| `npx vitest run` | **253/253** |
| `npm run test:native` (Go) | PASS |
| `npm run test:integration` (Go) | PASS (4 live-Ollama skips: deployment-time) |
| `npm run test:e2e` (packaged Playwright suite) | **13/13** |
| `npm run test:removal` | **21/21** |
| `npm run audit:security` / `audit:network` | PASS / PASS |

## Honest limits of this pass (not run here, and why)

- **Real model calls** (LM Studio / Ollama): the mock host replaces them in
  every automated run; wire-level and live-model Go tests cover the host side,
  and a real-model smoke needs a deployment with a local server running.
- **Real side-panel gesture surface**: the widget menu click fires and the
  browser survives, but Chromium's native side-panel surface is not exposed to
  the automation driver in this sandbox — the same `sidepanel.html` document
  was driven as a tab instead (S1 NOTE → S1b).
- **Popup mini-dashboard with page insights**: `popup.html` opened as a tab
  reads "its own" tab's insights; the real popup overlays a page tab. The
  dashboard rendering itself is verified in the side panel (S9).
- **Keyboard-command dispatch and context-menu click**: Chrome dispatches
  these internally; registration is verified (`chrome.commands.getAll`,
  `contextMenus.update()` probe) and the handlers' effects are exercised via
  the same messages the handlers send.
- **Badge "!" error path**: requires a failing real backend; unreachable in
  mock mode.
- **Windows installer on real Windows / CRX signing**: covered statically
  (`docs/WINDOWS-STATIC-AUDIT.md`) and by `bash -n`; needs real-OS runs.
- **`rewrite-selection` shortcut binding** showed as unbound in
  `chrome.commands.getAll` inside this sandbox profile — suggested keys can be
  declined per-environment; verify in chrome://extensions/shortcuts on a real
  install.
- **Humanize strengths at the UI level coincide on the mock's ALL-CAPS output**
  (the fold/contraction passes are case-sensitive by design; only the
  case-insensitive hedge-frame rule fires). Strength differentiation on
  normal-cased model output is asserted by the unit suite
  (`tests/rewrite-humanize.test.ts`, `tests/humanize.test.ts`). The ON/OFF
  difference IS visible end-to-end (H1/H2).
