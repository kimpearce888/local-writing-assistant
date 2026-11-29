# GAADS Conformance Audit — Local Writing Assistant

Date: 2026-11-29 · Tree: post-v1.11.2 (`44e95f2` + this session's enforcement work) ·
Audited against: Global AI Agent Development Standard v1.0.0 — `GLOBAL_AGENT_POLICY.md`
(§1–§11) and the applicable skills: `recursive-feature-independence` v1.2.0,
`architecture-enforcement` v1.0.0, `agent-task-execution` v1.1.0 (the two
bootstrap/activation skills govern agent *process*, not the artifact, and are
covered under §1).

This is the first audit that checks the shipped tree against **the actual
standard document, requirement by requirement**, with executable evidence for
every verdict. Prior GAADS work (v1.11.1) applied the standard's structural
rules; this audit verifies the outcomes and closes the enforcement gaps it
found.

## Verdict legend

- **CONFORMING** — requirement holds, evidence attached (command or file:line).
- **PROCESS** — the requirement governs how agents work, not the artifact; it
  is documented in the repo's agent instructions and honored by practice. Not
  machine-verifiable, stated as such.
- **NOT APPLICABLE** — with the reason.

## 0. Gaps this audit found and closed (before/after)

| # | Gap found | Standard source | Closed by |
| --- | --- | --- | --- |
| 1 | **Dependency rules were documentation-only** — `DEPENDENCY_RULES.md` declared foundation→module forbidden, contract-only module access, surface isolation, genuinely-shared foundation, but nothing executed those rules; drift would be caught only by reading | policy §6, arch-enforcement §2/§8, rfi §11.3 | `scripts/dependency-audit.cjs` (6 rules R1–R6, `npm run audit:deps`), wired into CI's Extension job |
| 2 | **The removal probe ran only on demand** — the flagship architecture gate (`npm run test:removal`, 28/28) was never in CI, so a boundary regression merged without the probe noticing | arch-enforcement §8 ("full architecture and regression checks in CI"), rfi §11 ("A test that exists but is not run routinely does not reliably protect the boundary") | new CI job `architecture` running the probe on every push/PR, added to the `all-green` aggregate |
| 3 | **Removal-probe consumer tables could drift silently** — the probe fails if removal needs an undeclared edit, but nothing kept import sites and the declared tables in sync | rfi §12.4/§12.9 (declared consumers, honest reporting) | audit rule **R5**: every import site of a removable module must appear in that module's probe `consumers` table — caught at import time instead of probe time |

All three closings are **enforcement only — zero product behavior change**.

### Mutation evidence (every rule proven to catch its drift class)

Each mutation was applied in a disposable git worktree (rfi §11: never test
deletion against the working tree), the audit was run, and the expected rule
failed with its remedy; the tree was then restored:

| Mutation | Expected | Result |
| --- | --- | --- |
| `shared/types.ts` imports `../humanize` | R1 | FAIL, foundation→module named |
| `popup/index.ts` imports `../humanize/natural-cadence` (private path) | R2 | FAIL, private access named |
| `popup/index.ts` imports `../content/suggestion-engine` | R3 | FAIL, surface→surface named |
| new `shared/orphan-helper.ts` with zero importers | R4 | FAIL, single-consumer named |
| `popup/index.ts` imports `../snippets` (not in probe's `consumers[snippets]`) | R5 | FAIL, "independence regression" named |
| `docs/index.ts` imports `../snippets` + `snippets/index.ts` imports `../docs` (contract-legal cycle) | R6 | FAIL, cycle `docs → snippets → docs` named |

Clean-tree run: `[PASS] All 6 dependency rules hold.` — 36 files scanned,
module DAG `docs→local-check, docs→humanize`, probe tables
`docs=3, humanize=6, local-check=3, snippets=2` declared consumers.

## 1. GLOBAL_AGENT_POLICY.md, requirement by requirement

| § | Requirement | Verdict | Evidence |
| --- | --- | --- | --- |
| §1 | Mandatory skill activation before software work | PROCESS | `AGENTS.md` "Required global standard" instructs loading the skills and demands the limitation be reported if unavailable; HANDOVER sessions record the practice |
| §2 | Agent-First Recursive Modular Architecture (modular monolith, feature slices, ports/adapters where fitting) | CONFORMING | Single deployable extension (modular monolith); features are vertical slices (`src/docs`, `src/humanize`, `src/local-check`, `src/snippets` own UI+logic+tests); the AI backend sits behind an adapter seam (LM Studio/Ollama/mock are interchangeable). No forced DDD/plugins — §2's own prohibition respected |
| §3 | Module qualities: ownership, contracts, declared deps, owned tests, enable/disable, replacement seam, removal path | CONFORMING | `MODULE_MAP.md` per-module rows (owner/consumers/tests); contracts = module `index.ts` re-exports (R2-enforced); each module owns its test file(s) (probe deletes them with the module); per-site pause + master disable are the product-level enable/disable, E2E-tested; replacement seam = AI adapter (mock vs live models both exercised); removal path = probe-proven |
| §4 | Dependency & communication rules (contracts only, no hidden coupling, small foundation, no cycles) | CONFORMING (now executable) | Rules documented in `DEPENDENCY_RULES.md` §1–3 AND enforced by `audit:deps` R1/R2/R3/R4/R6 — see §0 |
| §5 | Inspect project first; preserve sound architecture; baseline if missing | PROCESS | HANDOVER §1 records the architecture entry points; the v1.11.1 refactor worked within the existing layout instead of re-architecting |
| §6 | Enforce, do not merely describe; checks in CI | CONFORMING (this session) | Was the audit's biggest finding: probe + dependency audit now both run in CI (`architecture` job + Extension job step); network/security audits were already CI-enforced |
| §7 | Verification and truthful reporting; distinguish pass/fail/skip/blocked | CONFORMING | Every gate reports honest skips (4 live-Ollama skips by design, CRX3 skip without signing key); human-pass and E2E evidence committed under `test-evidence/` with raw JSONs; release records list exact commands and outcomes (`docs/RELEASE-1.11.2.md`) |
| §8 | Data & lifecycle safety (removal ≠ data deletion) | CONFORMING | `AGENTS.md` project constraints + probe per-module notes: source removal never deletes user data; `shared/storage.ts` retention documented in MODULE_MAP §data; the local-check probe note explicitly scopes the inert setting key |
| §9 | Multi-agent work: explicit scope, integration owner verifies | PROCESS | Session practice: subagent tasks carried explicit task IDs and verification requirements; coordinator (this repo's sessions) integrated and re-ran gates |
| §10 | Deviation control: explicit, justified, documented, smallest scope | CONFORMING | `architecture/decisions/0001-gaads-structural-refactor.md` records the structural deviations; `docs/DOCS-PLAN.md` records the LWD Docs product deviations |
| §11 | Non-goals (no forced plugins/microservices/over-abstraction) | CONFORMING | Four leaf modules, no plugin framework, no speculative abstractions; the removal probe stays a 28-check table-driven script |

## 2. `recursive-feature-independence` skill, key clauses

| Clause | Verdict | Evidence |
| --- | --- | --- |
| §3 boundary test; §3 parent responsibility | CONFORMING | Modules split at capability boundaries (offline rules, humanize, snippets, docs workspace); parents compose (background orchestrates rewrite+humanize via the injected prompt block) — no child logic in parents |
| §4 ownership together | CONFORMING (auto-checked) | R4 fails on any single-consumer file in `shared/`; the 10 foundation files all have 2+ consumer directories (audited output) |
| §5 small foundation | CONFORMING (auto-checked) | Foundation inventory = 10 files, each genuinely shared; v1.11.1 moves documented in DEPENDENCY_RULES §3 |
| §6 explicit contracts; §6 dependency rules | CONFORMING (auto-checked) | R2 (contract-only), R1 (foundation direction), R3 (surface isolation), R6 (acyclic DAG) |
| §7 discovery/registration; build-time vs runtime | CONFORMING with honest note | Registration is the build system itself: modules compile in via imports; the docs module adds one vite input + one popup entry (declared, probe-checked). **Disablement is build-time exclusion, not a runtime toggle** — the product's runtime toggles (pause site, master disable) govern analysis, not module loading. Documented here rather than promised |
| §9 data ownership | CONFORMING | Only `shared/storage.ts` touches settings/dictionary/snippets keys; only `docs/docs-store.ts` touches the `docs:` namespace (DEPENDENCY_RULES §2, MODULE_MAP §data) |
| §11 tests that prove independence | CONFORMING (this session) | Module tests ✓ (330 unit incl. per-module suites), contract tests ✓ (humanize/options round-trip, storage CRUD), dependency-boundary ✓ (**new** audit:deps), disabled-state ✓ (E2E pause + master-disable regressions), failure-isolation ✓ (AI-failure degradation tests), removal ✓ (probe in CI **new**), replacement ✓ (mock-AI E2E + live-model campaign against the same contract) |
| §12 safe removal procedure | CONFORMING | Probe = disposable worktree, declared-consumer excision, build + suite + stale-reference scan; rule §12.1–12.9 steps mirrored in the probe's documented phases |
| §16 definition of done | CONFORMING | Checklist items map to the evidence column above; unverified items are not claimed (see §4 honest limits) |

## 3. `architecture-enforcement` skill

| Clause | Verdict | Evidence |
| --- | --- | --- |
| §1 discover toolchain, reuse tools | CONFORMING | The audit is a zero-dependency Node script reusing the existing CI Node runtime — no new framework |
| §2 rules → checks | CONFORMING (new) | R1–R6 cover dependency direction, private-access, visibility, ownership, cycles |
| §3 model dependency rules explicitly | CONFORMING | DEPENDENCY_RULES.md §1 direction table + §4 exceptions; exceptions have owners (ADR-0001) |
| §5 enable/disable tested | CONFORMING | E2E: pause-site suppresses analysis (#19), master-disable clears stale markers and blocks analysis until re-enabled (regression #2) — enforced at the analysis boundary (the authoritative execution point), not by hiding UI |
| §7 removal tested safely | CONFORMING (now in CI) | Probe never touches the working tree; runs on every push/PR **new** |
| §8 CI integration, fail fast with remedy | CONFORMING (new) | `audit:deps` failures name source file, forbidden target, violated rule, and remedy — see the mutation table |
| §9 exceptions documented | CONFORMING | Current tree: zero audit exceptions. Any future exception must land in DEPENDENCY_RULES §4 with owner + review condition |
| §10 report | CONFORMING | This document + the audit's own output |

## 4. Honest limits (what remains manual or not verifiable here)

1. **§1 activation is prompt-level.** No CI can prove an agent loaded the
   skills before working; `AGENTS.md` instructs it and sessions report it.
   The enforcement layer (this session's work) deliberately covers what CAN
   be executable.
2. **Runtime module disablement does not exist by design.** Chrome MV3 loads
   the built bundle; independence is proven at build/removal time. The
   product-level toggles (pause, master disable, sensitive fields) are the
   runtime controls and are E2E-tested. The standard's requirement —
   "state whether restart/rebuild is required" — is answered: rebuild.
3. **R5 keeps probe tables honest, not removals continuous.** The probe runs
   per push, but a consumer could in principle import a module and declare
   itself in the probe table in the same commit — that is by design: the
   declared table is the contract, and the probe still proves removability.
4. **R4 measures directories, not intent.** A file consumed by 2+ directories
   passes even if semantically feature-specific; catching that requires human
   review (MODULE_MAP inventory review at each release).
5. **Mutation testing covered all six rules once.** The mutations were run
   manually in worktrees and removed; they are not part of CI (the clean run
   is). Re-running the mutation matrix is a release-time review step, not an
   automated gate.

## 5. Commands (exact, as run this session)

```bash
node scripts/dependency-audit.cjs          # [PASS] All 6 dependency rules hold.
npm run test:removal                       # 28/28 — 4 modules removal-safe
npm run test:unit                          # 330/330 (unchanged — enforcement-only session)
npm run typecheck && npm run typecheck:tests  # PASS
```

CI wiring diff: Extension job + `GAADS dependency audit` step; new
`architecture` job (`npm run test:removal`); `all-green` needs both.
