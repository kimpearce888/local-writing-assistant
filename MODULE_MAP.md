# Module Map

> One row per independently meaningful module, describing implemented
> reality (v1.11.1). Surfaces are modules too — each owns its UI, logic,
> and assets end to end.

## Extension (`extension/src/`)

| Module ID | Parent | Responsibility | Public contract | Owned data | Required dependencies | Optional dependencies | Owner/path | Test command |
|---|---|---|---|---|---|---|---|---|
| background | extension | Service worker: message routing, grammar/synonym AI calls, rewrite pipeline, insights cache | chrome.runtime message handlers; `runRewrite`, `runToneTransform` (internal) | per-tab insights cache (in-memory) | shared foundation, local-check, humanize, native-bridge (own file) | — | `src/background/` | `npm run test:unit` + E2E |
| content | extension | Inline suggestions on any page: adapters, highlight layer, suggestion engine + popup, floating widget, snippet expansion, i18n | `SuggestionEngine`, adapter contract | — | shared foundation, local-check, snippets, own `i18n`, own `concurrency` | — | `src/content/` (+ `adapters/` submodule) | `npm run test:unit` + E2E |
| sidepanel | extension | Writing workspace panel: Check / Insights / Rewrite / Write / Evaluate tabs | chrome.runtime messages to background | — | shared foundation, snippets | — | `src/sidepanel/` | `npm run test:unit` + E2E |
| popup | extension | Browser-action popup: status, mini dashboard, entry points | — | — | shared foundation | — | `src/popup/` | E2E |
| options | extension | Settings UI: toggles, dictionary, snippet manager, import/export | reads/writes settings via storage | — | shared foundation | — | `src/options/` | `npm run test:unit` (options-humanize, settings-validation) |
| docs | extension | **Removable module.** LWD Docs: full-page document workspace — multi-doc sidebar, rich-text editor, autosave, 25-slot version history, import/export (txt/md/html/docx), Review + AI Assist + Humanize panels | `docs-store` CRUD + versions, `docs-html` pure exporters/sanitizer, `signal` AI-likeness | documents + history under `docs:` namespace in chrome.storage.local | shared foundation, local-check, humanize | — | `src/docs/` + `docs.html` | `tests/docs-*.test.ts` + E2E (9 specs) |
| humanize | extension | **Removable module.** Natural-cadence humanizer: deterministic, offline, seeded rewrite pass + prompt block | `humanizeText`, `seedForText`, `buildHumanizePromptBlock`, `HumanizeStrength` consumers | — | shared/types | — | `src/humanize/` | `tests/humanize.test.ts` (33) + rewrite-humanize + options-humanize |
| local-check | extension | **Removable module.** Offline fast-check rule engine: ~90 deterministic high-precision rules merged with AI issues | `localCheck`, `mergeIssues` | — | shared/types | — | `src/local-check/` | `tests/local-check.test.ts` (52) |
| snippets | extension | **Removable module.** Text-expansion matcher (pure) | `findSnippetMatch`, `SnippetMatch` | — | shared/snippet-schema (foundation) | — | `src/snippets/` | `tests/snippets.test.ts` (9) |
| shared | extension | Foundation: type vocabulary, settings storage, snippet data schema, prompts, AI validation, analysis, score, tone, text-utils, debounce | everything it exports | settings/dictionary/snippet CRUD (chrome.storage.local) | — | — | `src/shared/` | per-file test suites |

### Foundation inventory (genuinely shared — every item has 2+ module consumers)

`types.ts` (contract vocabulary), `storage.ts` (settings + CRUD),
`snippet-schema.ts` (data contract), `prompts.ts` (prompt builders),
`ai-validation.ts` (response parsing/validation), `analysis.ts`, `score.ts`,
`tone.ts`, `text-utils.ts`, `debounce.ts`. The native-messaging client
(`native-bridge.ts`) is NOT foundation — it lives in `src/background/`
(its only consumer context) since v1.11.1.

## Beyond the extension

| Unit | Responsibility | Owner/path | Tests |
|---|---|---|---|
| Native host | Go binary: native-messaging bridge to localhost LM Studio/Ollama | `native-host/` | `npm run test:native` + `test:integration` |
| Installers | Windows/Linux registration + key embedding | `installer/`, `packaging/`, `scripts/` | CI cross-compile + packaging |
| Landing page | GitHub Pages site | `site/` | CI network audit (link check) |
| E2E harness | Real-browser suite (mock AI over real host) | `tests/e2e/`, `playwright.config.cjs` | `npm run test:e2e` |
| Test lab | 24/24 human-like E2E evidence suite | `test-lab/`, `test-evidence/` | archived runs |
| Removal probe | GAADS §6 executable removability enforcement | `scripts/removal-probe.cjs` | `npm run test:removal` |

## Rules

- Modules are identified by capability and ownership, not file count; the
  four bolded **removable modules** are the proven-removal boundary.
- `adapters/` inside content is the only nested submodule (editor
  integrations have independent replaceable implementations).
- Module tests live in `tests/` (flat, one primary file per module); the
  probe's `test`/`extraTests` fields are the executable ownership record.
- Adding a removable module: implement it in `src/<name>/`, declare
  consumers, append a MODULES entry to `scripts/removal-probe.cjs`.
