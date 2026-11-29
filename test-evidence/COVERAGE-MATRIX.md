# Feature → Coverage Matrix (full-feature coverage supplement)

Date: 2026-11-29 · Tree: post-v1.11.1 (coverage supplement, no behavior change)

This is the one-stop record for the **full-feature coverage supplement**
(task: map every advertised feature to its automated coverage, close the
real gaps, keep the claims honest). It was produced by enumerating every
feature the README / site / store listing advertise, inventorying every
existing test (Vitest, Playwright, Go, removal probe, human pass), and
closing the gaps that were closable in this environment.

## 0. What this session added

| Addition | File | Why |
|---|---|---|
| **35 unit tests** — storage CRUD contract (settings, dictionary, snippets incl. consume-once pending handoff + defensive re-validation, site exclusions, ignored words/suggestions, diagnostics caps, `paused:<host>` keys) | `tests/storage-crud.test.ts` | ~30 exported functions in `shared/storage.ts` had **zero** unit coverage — they were the persistence contract every surface relies on, exercised only indirectly |
| **3 unit tests** — Reset-settings race regression (real options module in jsdom, replaying the exact mousedown → blur/change → click interleaving) | `tests/options-reset.test.ts` | The human pass found and fixed the "Reset silently did nothing" race, but the fix had **no regression test** |
| **3 E2E tests** — ghost-highlight clearing on empty editor; master-disable clears stale markers + blocks analysis until re-enabled; floating-widget menu reachable by real click → pause → widget hides → resume path | `tests/e2e/regressions.spec.cjs` | Human-pass bugs #3, #4 and #1 had no automated regression; the widget-pause flow and popup resume path had no E2E at all |
| **Doc-truth fixes** — store listing advertised an "Explain" context-menu action that does not exist anywhere in the code (the side panel has Summarize + Continue; the real context menu is Improve writing / Make shorter / Make professional / Rewrite… / Check writing now / Detect tone / Save selection as snippet); manifest `open-assistant` description said "popup" while the handler opens the side panel | `docs/STORE-LISTING.md`, `extension/public/manifest.json` | Advertised-feature truthfulness — every claim must match the shipped surface |

**New gate numbers (all re-run locally on this tree, all green):**
Vitest **330/330** (27 files) · Playwright E2E **25/25** (real Chrome under
Xvfb, mock AI) · Go native 11/11 + integration 12 pass / 4 honest live-Ollama
skips · removal probe 28/28 · typecheck + test typecheck clean · network
audit (104 files) + security audit (307 files) PASS · production build
content.js 72.07 kB.

## 1. The matrix

Legend: **U** = unit (Vitest/Go) · **E** = Playwright E2E · **H** = human
pass (57 scripted real-Chrome scenarios, `test-evidence/human-pass/`) ·
**R** = removal probe / audits.

| Advertised feature | Unit | E2E | Human pass |
|---|---|---|---|
| Real-time checking while typing (debounce) | debounce + regression ×8 | user-flows #1 | C-series |
| Inline underlines + hover/accept/ignore/dictionary | engine ×52, popup flow | ext #2–4, #7 | C-series, P-series |
| Editable suggestions (tweak before applying) | — | user-flows #3 | S-series |
| Floating widget (spinner/count/tone/menu) | — | **regressions #3** (menu + pause) | C-series (incl. race fix) |
| Offline fast-check (~90 rules) | local-check ×52 | user-flows #2, docs #3 | C-series |
| Sensitive-field skipping | ×9 | ext #5 | C-series |
| Prompt-injection defense | prompts ×5 + ops | ext #6 | Part 2b |
| Stale-result protection | ×3 + debounce | — | C-series |
| 25 rewrite ops / 19 tones | prompts ×7 + goals ×9 | ext #4, docs #5 | S-series (all 41 actions) |
| Humanize (natural-cadence + AI-likeness signal) | ×33 + integration ×8 + signal ×4 + options ×4 | docs #4 | Part 2b |
| Snippets (expand, context-menu capture, export/import) | ×9 + schema ×7 + **CRUD ×10 (new)** | — | C13, O-series |
| Continue writing | goals-prompt | — | S-series |
| Synonyms (double-click) | parsers ×22 | — | S11 (+ silent-no-op fix) |
| Tone detection (26 + heuristic fallback) | ×22 | — (mock-AI shape makes UI E2E non-deterministic — conscious limit) | S-series |
| Goals (dialect/audience/formality/domain) | ×9 | — | O-series |
| Performance scores | ×8 | — (title attr asserted in regressions #3) | S9 insights |
| Writing stats + Flesch | ×9 | — | S9 |
| LWD Docs (sidebar/editor/autosave/versions/import/export/Review/AI Assist/Humanize) | store ×9 + html ×26 + signal ×4 | **9 dedicated scenarios** | docs E2E + H-series |
| Custom dictionary | **CRUD ×5 (new)** | — | O-series |
| Site exclusions | **CRUD ×3 (new)** | — | O-series |
| Per-site pause | **CRUD ×4 (new)** | manual-flow #3 + **regressions #3** | P-series |
| Master enable/disable | validate ×12 + **reset ×3 (new)** | **regressions #2** | P-series |
| Reset settings | **regression ×3 (new)** | — | P-series (bug fixed) |
| Settings import/export | validate ×12 | — | O-series (incl. hostile files) |
| Diagnostics | **CRUD ×2 (new)** | — | P/O-series |
| Native host protocol + security (loopback, 6 commands, clamps) | Go ×11 + integration ×12 | every scenario (real binary) | Part 2b |
| Installers | `bash -n` + static audit | — | Part 2b (syntax only) |
| Enterprise CRX / update.xml | verify:crx 8/8 | — | — |
| Privacy audits (no network/telemetry patterns) | R — network 104 + security 307 files | — | — |

## 2. Consciously remaining limits (unchanged, honest)

- **Real-model E2E**: all automated suites run on `LOCAL_MOCK_AI=true`;
  the real-LLM proof is the archived 24/24 human-style run
  (`test-evidence/E2E-REPORT.md`). Tone/rewrite UI E2E on mock output is
  non-deterministic by design — unit + human-pass cover them instead.
- **Chrome-native dispatch surfaces**: keyboard-command dispatch and
  context-menu click dispatch are registration-verified only (real
  dispatch needs a real Chrome gesture surface; the human pass drove
  them where possible and noted the limits).
- **Popup-as-tab environment quirk**: when the popup is opened as a
  plain tab, per-site buttons resolve the popup's own tab, so the
  E2E resume path flips the same `paused:<host>` key from the service
  worker (identical chain). The real-popup UI path was verified by the
  human pass.
- **Real Windows machine, real CRX signing, fresh live Ollama**:
  unchanged deployment-time checks (see HANDOVER §5).

## 3. Doc-truth fixes recorded

1. `docs/STORE-LISTING.md` — "Rewrite, Continue, Explain or Summarize"
   → actual capabilities; permission justification now names the real
   context-menu items. **No "Explain" op exists in the code; the store
   draft previously advertised one three times.**
2. `extension/public/manifest.json` — `open-assistant` command
   description "Open the Local Writing Assistant popup" → "Open the
   writing side panel" (matches the handler: side panel, popup fallback
   only when no tab is focused). Cosmetic text change; no behavior
   change; picks up in the next packaged build.
