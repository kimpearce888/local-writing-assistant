# ADR-0001: GAADS structural refactor — module ownership and dependency direction

- Status: accepted
- Date: 2026-11-29
- Decision owners: kimpearce888
- Affected modules: background, content, docs, humanize, local-check,
  snippets, shared foundation, all surfaces

## Context

The Global AI Agent Development Standard (GAADS v1.0.0) requires that every
independently meaningful module own its implementation, and that the shared
foundation stay genuinely shared. An audit of v1.11.0 found:

1. Nine files under `src/shared/` that were 100% owned by a single module
   or surface (docs-html 903 lines, docs-store 448, humanize 741,
   local-check 504, rewrite, native-bridge, concurrency, i18n, snippets) —
   the exact "shared folder as feature parking lot" anti-pattern GAADS
   names.
2. Two foundation→module dependency edges: `storage.ts` importing the
   snippets module for its data vocabulary, and `prompts.ts` importing the
   humanize module for a prompt block — the foundation depended on
   feature-specific concepts (GAADS §5 question 4).
3. The removal probe already treated local-check, snippets, humanize, and
   docs as modules, but three of them had no module directory — their
   boundaries existed only in the probe's tables.

## Decision

1. **Ownership moves** (verified single-consumer by import analysis):
   docs-html + docs-store → `src/docs/`; concurrency + i18n →
   `src/content/`; rewrite + native-bridge → `src/background/`.
2. **Module promotions**: local-check, humanize, snippets each get a
   module directory (`src/<name>/index.ts`) matching the existing docs/
   convention; the removal probe's module fields point at the directories.
3. **Snippet schema extraction** (fixes edge 1): the genuinely-shared data
   vocabulary (types, limits, sanitization, id generation) moves to
   `shared/snippet-schema.ts` (foundation — consumed by storage, Options
   UI, and the matcher); the removable snippets module is the matcher
   alone. Storage keeps FULL validation with zero module coupling; the
   probe's storage stub-injection edit is deleted.
4. **Prompt-block dependency inversion** (fixes edge 2):
   `buildRewritePrompt`/`buildTonePrompt` accept an optional pre-rendered
   `humanizeBlock: string`; the caller (`background/rewrite.ts`) composes
   it from the humanize module. `shared/prompts.ts` imports no module and
   needs zero edits when humanize is removed.
5. The removal probe is updated to the new structure and now deletes
   module directories recursively.

## Alternatives considered

- **Keep the edges, document as exceptions**: rejected — GAADS explicitly
  prefers eliminating the wrong-direction dependency over grandfathering
  it; both fixes were small and behavior-preserving.
- **Full `features/` tree restructure**: rejected — GAADS warns against
  renaming/relocating to force a template; the existing flat `src/<name>/`
  convention already matches the standard.
- **Move snippet CRUD out of storage into the snippets module**:
  rejected — the probe's v1.9.0 boundary decision (storage owns
  persistence; the module owns matching) was sound and proven; only the
  vocabulary placement was wrong.

## Consequences

- Ownership is structural: a module's code lives in its directory; shared/
  contains only genuinely shared code (2+ module consumers each).
- Module removal is simpler: snippets removal no longer edits storage at
  all; humanize removal no longer edits prompts at all.
- Behavior is unchanged (292/292 units, 22/22 E2E, byte-equivalent prompt
  output); only import topology and file location changed.
- Future foundation→module edges are regressions: the removal probe's
  consumer tables fail loudly when a foundation file needs excision.

## Verification

`npm run test:removal` — 28/28 checks PASS across 4 modules (each: delete
module dir + tests, excise only declared consumers, typecheck, production
build, full remaining unit suite, stale-reference scan). Full gate set
re-run post-refactor: typecheck, typecheck:tests, 292/292 units, build,
network + security audits, Go vet/tests/integration, win+linux
cross-compile, 22/22 Playwright E2E against the real native host binary.
