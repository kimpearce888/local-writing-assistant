# Project Agent Instructions

This file records project-specific facts and commands. It supplements, and
does not silently replace, the user's Global AI Agent Development Standard.

## Required global standard

For software engineering tasks, load `agent-first-software-development` and
the relevant supporting skills. Apply recursive feature independence at
every meaningful capability boundary, adapted to this project's actual
technology and scope. If the agent cannot access global Skills, read the
equivalent project-installed copy or follow the summarized requirements in
this file and report the limitation.

## Project identity

- Product/system: Local Writing Assistant — Chrome MV3 extension + Go
  native-messaging host + OS installers + static landing page
- Project type: privacy-first local AI writing assistant (no cloud, no
  telemetry; all inference on localhost LM Studio/Ollama)
- Primary language(s): TypeScript 5, Go 1.23
- Frameworks/runtime: Vite 8 build; Chrome MV3 (module SW + IIFE content);
  Go native messaging; Vitest + Playwright test stack
- Build/package tooling: npm workspaces-by-directory; esbuild via Vite;
  `scripts/package.cjs`; GitHub Actions
- Supported platforms: Windows + Linux (Chromium browsers)
- Deployment/distribution model: GitHub releases (zips + SHA256SUMS),
  Chrome Web Store zip, GitHub Pages landing site

## Architecture entry points

- Overview: `ARCHITECTURE.md`
- Module ownership map: `MODULE_MAP.md`
- Dependency rules: `DEPENDENCY_RULES.md`
- Architecture decisions: `architecture/decisions/`
- Handover state: `HANDOVER.md`

## Commands

- Setup: `npm ci` (root) + `cd extension && npm ci` (extension deps)
- Build: `npm run build:extension`; native: `npm run build:native:all`
- Format/lint: Go — `go vet ./...` + `gofmt -l .` (CI-enforced)
- Type/static checks: `npm run typecheck` + `npm run typecheck:tests`
- Focused tests: `npx vitest run tests/<file>.test.ts`
- Full tests: `npm run test` (units + Go native + integration)
- Run application: load `extension/dist` unpacked in Chrome; register the
  native host (see HANDOVER.md §1)
- Package/release: `npm run package` (tag builds run in CI)
- Architecture checks: `npm run test:removal` (GAADS §6 removal probe,
  CI-enforced), `npm run audit:deps` (dependency rules R1–R6, CI-enforced),
  `npm run audit:network`, `npm run audit:security`; conformance record:
  `docs/GAADS-CONFORMANCE-AUDIT.md`
- E2E: `npm run test:e2e` (needs a display — `xvfb-run` in headless
  environments; CHROME_PATH may be required)

Do not invent commands. Verify them from the repository and update this
section when they change.

## Project-specific constraints

- Data retention/deletion: source removal never deletes user data; the
  removal probe's per-module notes document retention (see ADR-0001).
- Security/privacy: no non-localhost network endpoints (audited); prompt
  injection defenses in ai-validation + prompts; sensitive-field
  protection (passwords never analyzed).
- Compatibility: MV3 content scripts are classic scripts — the content
  build is IIFE via the second Vite pass; do not add ES imports there.
- Offline/network constraints: everything works offline via local-check;
  AI features degrade gracefully when the host is unreachable.
- Licensing/dependency constraints: no runtime npm dependencies in the
  extension bundle beyond what Vite inlines; keep it that way.

## Working rules

- Inspect the current architecture and working tree before editing.
- Preserve unrelated user changes.
- Work inside the owning module and use public contracts only; never add a
  foundation→module import (see DEPENDENCY_RULES.md §4).
- Keep dependencies explicit and avoid cycles.
- Run the narrowest relevant tests first, then impacted integration and
  architecture checks; run `npm run test:removal` after any change to a
  removable module or its consumers.
- Report actual commands and outcomes; distinguish passed, failed,
  blocked, skipped, and not run.
- Document material deviations and why they are necessary.
