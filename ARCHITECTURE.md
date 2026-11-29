# Architecture Overview

> Factual and synchronized with the implementation as of v1.11.1 (GAADS
> structural refactor). Do not describe planned architecture as implemented.

## 1. System summary

- Purpose: a fully local AI writing assistant — inline grammar/style checks,
  a side-panel writing workspace, snippet expansion, an offline fast-check
  rule engine, a natural-cadence humanizer, and LWD Docs (a full-page
  document workspace). No cloud, no telemetry.
- Project type: Chrome MV3 extension + Go native-messaging host + OS
  installers + a static landing page.
- Runtime/deployment shape: modular monolith per deliverable — one CRX/zip
  for the extension, one binary for the host, one static site.
- Primary technologies: TypeScript 5 + Vite 8 (extension), Go 1.23 (native
  host), Vitest + Playwright (tests), GitHub Actions (CI/Pages).
- Supported environments: Chromium browsers (MV3) on Windows and Linux; the
  host speaks LM Studio / Ollama-compatible `v1/chat/completions` on
  localhost.

## 2. Architectural approach

The extension follows the **Agent-First Recursive Modular Architecture**
(Global AI Agent Development Standard): features own their implementation
end to end, integrate through explicit public contracts, and can be
enabled, disabled, replaced, and removed independently (proven by
`npm run test:removal`, GAADS §6).

Concepts used and why:

- **Feature-based vertical slices** — each surface (popup, sidepanel,
  options, docs, content, background) owns its UI, logic, and assets.
- **Recursive module boundaries** — the content script has an `adapters/`
  submodule for editor integrations; LWD Docs owns its store, HTML layer,
  signal, and app.
- **Removable capability modules** — `local-check`, `snippets`, `humanize`,
  and `docs` are removable modules with declared consumers, proven by the
  removal probe on every change.
- **Small shared foundation** — `src/shared/` holds only genuinely shared
  code: the type vocabulary, settings storage, text/prompt/analysis
  utilities. Since v1.11.1 it never imports a module (dependency direction
  is enforced by the probe's consumer tables).
- **Dependency inversion at the AI seam** — the shared prompt builders
  accept a pre-rendered `humanizeBlock` from the caller instead of
  importing the humanize module.

Patterns deliberately NOT used: microservices (one extension bundle),
runtime plugin loading (source-level modules suffice), DDD vocabulary
(the domain is small), and a generic plugin framework (ordinary module
contracts suffice).

## 3. Runtime and build overview

- Entry points: `extension/public/manifest.json` declares the background
  service worker (`src/background/service-worker.ts`, ES module), content
  script (`src/content/index.ts`, IIFE via a second Vite pass — MV3 content
  scripts cannot use ES imports), and the HTML pages (`popup.html`,
  `sidepanel.html`, `options.html`, `docs.html`).
- Build: `npm run build:extension` = `vite build` (pages + SW) + `vite
  build --mode content` (IIFE content.js). The public/ folder (manifest,
  icons, _locales, content.css) is copied verbatim.
- Native host: `native-host/` builds one static Go binary (Windows amd64
  + Linux amd64 via `npm run build:native:all`), registered via native
  messaging manifests by the installers.
- Registration is declarative and single-file: Vite inputs + the Chrome
  manifest are the only places a surface is registered; no scattered
  per-feature registries exist.
- Deployment: tags build release zips (CI); GitHub Pages serves the
  landing page on every push to main.

## 4. Module hierarchy

See `MODULE_MAP.md`.

## 5. Dependency rules

See `DEPENDENCY_RULES.md`.

## 6. Contracts and communication

- Type vocabulary: `shared/types.ts` (settings, operations, issues, tones)
  is the cross-module contract; every consumer imports it directly.
- Message flow: surfaces → `chrome.runtime` messages → background service
  worker → `background/native-bridge.ts` (the only chrome.runtime
  port to the native host) → localhost LM Studio/Ollama HTTP.
- Module contracts are the module's exported surface (`src/<module>/`
  directory exports); consumers import the public contract only.
- The removal probe's per-module consumer tables (`scripts/removal-probe.cjs`)
  are the executable record of every declared consumer.

## 7. Data ownership and lifecycle

- `shared/storage.ts` owns settings, dictionary, and snippet CRUD
  (`chrome.storage.local`); the snippet data schema lives in the
  foundation (`shared/snippet-schema.ts`).
- `docs/docs-store.ts` owns documents and version history under the
  `docs:` storage namespace; removal of the docs module leaves stored
  user documents intact (source removal never deletes user data).
- The probe documents retention for every removable module in its notes.

## 8. Module lifecycle

- Runtime enable/disable: user toggles (Options page) disable behavior at
  the authoritative execution boundary (analysis pipelines check settings
  before calling a module); a disabled feature exposes no active paths.
- Build-time inclusion: every module is bundled per surface by Vite tree
  shaking; removing a module's directory and rebuilding excludes it.
- Source-module removal: proven by `npm run test:removal` — disposable
  worktree, delete module + tests, excise declared consumers, re-run
  typecheck/build/unit suite, stale-reference scan.
- Runtime unloading: not applicable — MV3 bundles are load-time; a browser
  restart applies after source removal. Never promised otherwise.
- Data migration/retention: documented per module in the probe notes.

## 9. Verification

| Concern | Command/check | Where it runs | Current status |
|---|---|---|---|
| Build | `npm run build:extension` | local + CI | PASS (v1.11.1) |
| Typecheck | `npm run typecheck` / `typecheck:tests` | local + CI | PASS |
| Unit tests | `npm run test:unit` (292) | local + CI | 292/292 PASS |
| Go unit tests | `npm run test:native` | local + CI | PASS |
| Wire integration | `npm run test:integration` | local + CI | PASS (live-Ollama deployment checks skip without a local model, by design) |
| Cross-compile | `npm run build:native:all` | local + CI | PASS (win64 + linux) |
| E2E (real browser, mock AI) | `npm run test:e2e` | local (xvfb) + CI | 22/22 PASS |
| Dependency boundaries + removal | `npm run test:removal` (4 modules, 28 checks) | local on refactor; probe table updated in-tree | 28/28 PASS |
| Static network audit | `npm run audit:network` | local + CI | PASS |
| Static security audit | `npm run audit:security` | local + CI | PASS |

## 10. Material architecture decisions

See `architecture/decisions/`.
