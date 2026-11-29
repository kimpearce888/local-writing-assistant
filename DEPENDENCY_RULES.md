# Dependency Rules

Enforced for the extension source tree (`extension/src/`) since the
v1.11.1 GAADS structural refactor.

## 1. Allowed dependency direction

```text
surfaces (background, content, sidepanel, popup, options)
   → removable modules (docs, humanize, local-check, snippets)
   → shared foundation (types, storage, snippet-schema, prompts,
     ai-validation, analysis, score, tone, text-utils, debounce)
```

- Surface → module: allowed (module's public contract only).
- Surface → foundation: allowed.
- Module → foundation: allowed.
- Module → module: allowed only through public contracts where a module
  genuinely consumes another capability (e.g. docs uses local-check and
  humanize); the removal probe's consumer tables are the declared record.
- Foundation → module: **FORBIDDEN** (see §4).
- Foundation → foundation: allowed (internal cohesion).
- Surface → surface: forbidden (surfaces talk through the background's
  message handlers or shared contracts, never each other's internals).

## 2. Public versus private access

- A module's exported symbols are its public contract. Consumers import
  `src/<module>/` (the directory's public surface) or `shared/<file>`.
- Cross-module imports of a module's internal files (not the index)
  are forbidden; every removable module is a single-contract directory.
- Data access follows storage ownership (see MODULE_MAP §data): only
  `shared/storage.ts` reads/writes settings/dictionary/snippets; only
  `docs/docs-store.ts` touches the `docs:` namespace.

## 3. Shared/platform code

Every file in `src/shared/` must have 2+ module consumers. Current
inventory and justification live in MODULE_MAP.md. Feature code parked in
shared/ is an anti-pattern this refactor eliminated:

- docs-html/docs-store → moved to `src/docs/` (docs was their only consumer)
- concurrency, i18n → moved to `src/content/` (content-only)
- rewrite, native-bridge → moved to `src/background/` (background-only)
- local-check, humanize, snippets → promoted to module directories
- The snippet DATA SCHEMA (types, limits, sanitize, ids) stayed in the
  foundation (`snippet-schema.ts`) because storage, Options UI, and the
  matcher all consume it — a genuinely shared data contract. The matcher
  alone is the removable module.
- The humanize prompt block is injected via dependency inversion: the
  caller (`background/rewrite.ts`) renders `buildHumanizePromptBlock()`
  and passes the string to the feature-agnostic prompt builders
  (`humanizeBlock?: string`). `shared/prompts.ts` has zero module imports.

## 4. Forbidden dependencies

| Source | Forbidden target | Reason | Automated check |
|---|---|---|---|
| `src/shared/*` | any `src/<module>/` or surface | foundation must not depend on feature concepts (GAADS anti-pattern) | removal probe consumer tables — a foundation file needing excision is a regression; probe editFile throws on unexpected tables |
| any module | another module's internals | contracts only | stale-reference scan (`npm run test:removal`) + review |
| content scripts | ES module imports at runtime | MV3 content scripts run as classic scripts | build shape (IIFE second pass) + `npm run build:extension` |
| any source | network endpoints beyond localhost | privacy contract (no cloud, no telemetry) | `npm run audit:network` (CI-enforced) |
| any source | forbidden security patterns | hardening contract | `npm run audit:security` (CI-enforced) |

## 5. Circular dependency policy

Circular module dependencies are prohibited. The graph above is acyclic;
the TypeScript compiler plus the removal probe's worktree rebuilds prove
no cycle is required to compile/link any subset.

## 6. Exceptions

None. (Before v1.11.1 there were two documented foundation→module edges —
`storage.ts → snippets` and `prompts.ts → humanize` — both eliminated by
the schema extraction and the prompt-block inversion. No replacements
have been introduced.)

## 7. Enforcement (executable)

Every rule above is enforced by `scripts/dependency-audit.cjs`
(`npm run audit:deps`) and runs in CI (Extension job) on every push/PR:

| Audit rule | Enforces |
|---|---|
| R1 | §4 row 1 — foundation → module forbidden |
| R2 | §2/§4 — cross-module access through the public contract only |
| R3 | §1 — surface → surface forbidden |
| R4 | §3 — every `shared/` file genuinely shared (≥ 2 consumer directories) |
| R5 | removal-probe consumer tables — every module import site must be declared, so the probe can never need an undeclared edit (an undeclared import site IS an independence regression) |
| R6 | §5 — the module dependency graph is acyclic |

Failures name the source file, the forbidden target, the violated rule, and
the remedy. The removal probe additionally runs in CI as its own
`architecture` job on every push/PR. Requirement-by-requirement conformance
record: `docs/GAADS-CONFORMANCE-AUDIT.md`.
