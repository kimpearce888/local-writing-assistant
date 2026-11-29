# Release v1.11.1 — GAADS structural refactor: record

Date: 2026-11-29. This file is the one-stop record of what was verified,
what changed, and what remains open for the v1.11.1 release — an internal
**architecture refactor** per the Global AI Agent Development Standard
(GAADS, `recursive-feature-independence`). **Zero behavior change**:
every test, build, audit, and browser flow passes exactly as in v1.11.0,
and prompt output is byte-identical. Decision record:
`architecture/decisions/0001-gaads-structural-refactor.md`.

## 0. What changed (and why)

The GAADS audit of v1.11.0 found the standard's two structural
anti-patterns:

1. **Feature code parked in the shared foundation** — nine files under
   `src/shared/` had exactly one owning module or surface (verified by
   import analysis): `docs-html.ts` (903 lines) and `docs-store.ts` (448)
   belonged to the docs surface; `concurrency.ts` and `i18n.ts` to content;
   `rewrite.ts` and `native-bridge.ts` to background; `local-check.ts`,
   `humanize.ts` and `snippets.ts` were removal-probe modules without a
   module directory.
2. **Foundation→module dependency edges** — `storage.ts` imported the
   snippets module for its data vocabulary; `prompts.ts` imported the
   humanize module for a prompt block (GAADS §5: the foundation must not
   depend on feature-specific concepts).

### The refactor

- **Ownership moves**: docs-html + docs-store → `src/docs/`;
  concurrency + i18n → `src/content/`; rewrite + native-bridge →
  `src/background/`
- **Module promotions**: `src/local-check/`, `src/humanize/`,
  `src/snippets/` — module directories matching the existing `src/docs/`
  convention; the removal probe now deletes directories
- **Snippet schema extraction**: the genuinely-shared data vocabulary
  (types, limits, sanitization, ids) lives in the foundation
  (`shared/snippet-schema.ts`); the removable snippets module is the
  matcher alone. Storage keeps FULL validation with zero module coupling —
  the probe's storage stub-injection edit is deleted
- **Prompt-block dependency inversion**: `buildRewritePrompt` /
  `buildTonePrompt` accept an optional pre-rendered `humanizeBlock`
  string composed by the caller (`background/rewrite.ts`). The shared
  prompt builders import no module and need zero edits when humanize is
  removed
- **Architecture baseline docs** (new): `ARCHITECTURE.md`,
  `MODULE_MAP.md`, `DEPENDENCY_RULES.md`, `AGENTS.md`,
  `architecture/decisions/0001-gaads-structural-refactor.md`

## 1. Quality gates (all re-run on the refactored tree)

| Gate | Command | Result |
| --- | --- | --- |
| Extension typecheck | `npm run typecheck` | PASS |
| Test-suite typecheck | `npm run typecheck:tests` | PASS |
| Unit tests | `npm run test:unit` | **292/292 PASS** (25 files — snippets suite split into matcher + schema suites) |
| Native host tests (Go 1.23) | `npm run test:native` | PASS (`lmstudio`, `protocol`, `security`) |
| Integration suite (Go) | `npm run test:integration` | PASS — live-Ollama deployment checks skip (no local model), by design |
| Cross-compile | `npm run build:native:all` | PASS (windows/amd64 PE32+ + linux/amd64) |
| Network audit | `npm run audit:network` | PASS — 98 files, no forbidden patterns |
| Security audit | `npm run audit:security` | PASS — 298 files, no forbidden patterns |
| Removability probe | `npm run test:removal` | **28/28 PASS** — 4 modules, all directory removals, consumers-only excision |
| Browser E2E (Playwright) | `npm run test:e2e` (Xvfb + bundled Chromium + real native-host binary + mock AI) | **22/22 PASS** |
| Extension production build | `npm run build:extension` | PASS (`content.js` 72.07 kB, same shape) |
| Go vet | `go vet ./...` | PASS |

Environment note: the refactor session's sandbox lacked a system Chrome;
E2E ran under Xvfb with Playwright's bundled Chromium (CHROME_PATH) against
the freshly cross-compiled native host binary — the same configuration CI
uses (`xvfb-run` + `npx playwright install chromium`).

## 2. Removability after the refactor

The probe got SIMPLER, not just updated:

- **snippets removal** no longer edits storage at all (was: 50-line stub
  injection) — the foundation schema keeps CRUD validation fully alive
- **humanize removal** no longer edits prompts at all (was: 6 edits) —
  dependency inversion removed the coupling
- **docs removal** deletes one directory + one HTML entry (was: two
  module files + a directory)
- All four modules: typecheck + production build + full remaining unit
  suite + stale-reference scan PASS in a disposable worktree

## 3. Open items

None introduced. The three documented environment limitations are
unchanged (real Windows install test, `CRX_SIGNING_KEY` secret,
live-Ollama install) — see HANDOVER.md §5.
