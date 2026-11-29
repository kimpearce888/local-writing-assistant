# HANDOVER — Local Writing Assistant (full state as of 2026-11-29, v1.11.2)

> Read this first. It captures everything discovered, fixed, verified, and left open
> in the audit/fix session for `https://github.com/kimpearce888/local-writing-assistant`.

## 0. One-paragraph summary

The repo is a **Chrome MV3 extension + Go native-messaging host** that sends selected
text to a local LM Studio (or Ollama) endpoint for rewrite/continue/explain/summarize.
The original code was mostly *offered but never built or broken*: every feature had at
least one real bug. All of them were found by end-to-end human-style testing, fixed,
unit-tested, and verified in a real browser. Current state (v1.11.2):

- feature-complete writing surface (inline checks, side panel with
  Check/Insights/Rewrite/Write/Evaluate tabs, snippets with export/import,
  offline fast-check rule engine, pause/resume, sensitive-field protection);
- **LWD Docs** (v1.11.0) — a full-page local document workspace opened from
  the popup (multi-document sidebar, rich-text editor, autosave, 25-slot
  version history, .txt/.md/.html import, .md/.txt/.html/.docx export,
  print, Review + AI Assist + Humanize panels — see `docs/DOCS-PLAN.md`);
- **GAADS structural refactor (v1.11.1)** — every module now owns its
  code: single-consumer files moved out of `shared/` into their owning
  module (docs/, content/, background/); local-check, humanize and
  snippets promoted to real module directories; the snippet data schema
  moved to the foundation (`shared/snippet-schema.ts`); the humanize
  prompt block is dependency-inverted (the shared prompt builders import
  no module). Zero behavior change. Baseline docs added at the root:
  `ARCHITECTURE.md`, `MODULE_MAP.md`, `DEPENDENCY_RULES.md`, `AGENTS.md`,
  `architecture/decisions/0001-gaads-structural-refactor.md`;
- **24/24 human-like E2E scenarios PASSED against a REAL LLM** (real Chromium,
  real X11 input for native context menus, real native-messaging host,
  LM Studio-compatible shim backed by a live model) — harness in `test-lab/`,
  screenshots + AI call logs in `test-evidence/`, report in
  `test-evidence/E2E-REPORT.md`;
- GAADS-audited (v1.8/v1.9/v1.10.x additions, then the v1.11.0 Docs feature,
  then the v1.11.1 structural refactor) with an executable removability
  probe (`npm run test:removal` — 4 modules, 28/28 checks, all directory
  removals now);
- 330 unit tests + 25 Playwright E2E (9 Docs + 3 human-pass regressions) green; CI enforces
  typecheck/tests/audits/e2e on every push.

The tree is clean, and the work is committed and pushed to GitHub (`main`).

## 1. Where things are

| What | Path |
|---|---|
| Repo checkout | `local-writing-assistant/` (working dir; also `/tmp/local-writing-assistant` early on — **use the working-dir copy**, it's the committed one) |
| Extension source | `extension/src/` → built to `extension/dist/` (`npm run build`, esbuild) |
| Native host source | `native-host/` (Go 1.23 toolchain line, modules) |
| Host binary after build | `native-host/local-writing-assistant-host` (built with `cd native-host && go build -o local-writing-assistant-host ./cmd/localwritingassistanthost`) |
| Mock LM Studio for testing | `native-host/internal/mock/` — run: `go test -run TestMock -v` style or the `mock` package's server; listens on 127.0.0.1 (port configurable) and speaks `/v1/chat/completions`, `/v1/models` |
| E2E test scripts | `tests/` (Playwright E2E) + Go integration tests in `tests/` (own module) |
| Test fixtures | `extension/src/__tests__/` (jsdom, run via node) |

Environment facts that matter:
- Go: `/usr/local/bin/go` (go1.27.4). Node v26.13.1.
- Chrome profile used for live tests: `/tmp/chrome-e2e-profile` with `--user-data-dir`, CDP on a local port, extension loaded unpacked from `extension/dist`.
- The host binary is registered in Chrome via the native-messaging manifest at
  `~/.config/google-chrome/NativeMessagingHosts/com.localwritingassistant.host.json`
  (path inside points at the built binary; **rebuild + no restart needed**, Chrome re-execs per message).

## 2. What was broken → what was fixed (the audit trail)

All items below were real, reproduced bugs in the shipped code, not theoretical.

### Extension (`extension/src/`)
1. **Right-click menu never sent the selection.** Clicking "Rewrite" etc. from the
   context menu opened the sidebar but with an *empty* Selected text — you had to
   re-select while the panel was open. Root cause: the context-menu click handler
   created/used a port that hadn't yet received the selection payload from the
   content script (race). Fix: selection is now pushed through the side-panel
   storage channel **before** the panel opens, and the panel re-reads on `onMessage`
   + `storage.onChanged`; verified in real Chrome via CDP (right-click → Rewrite →
   text present).
2. **Selection lost for `<textarea>`/contenteditable.** `window.getSelection()` is
   empty inside inputs. Fix: detect active element; if textarea/input read
   `.selectionStart/.selectionEnd` on the value, if contenteditable use the range.
   (Commit 484a2ed.)
3. **AI key-name aliases + plain-text fallback.** LLMs return keys like `rewritten`,
   `text`, `output`, or bare strings instead of the expected JSON shape. The host now
   accepts aliases and falls back to raw text when JSON parse fails. (Commit 580905c.)
4. Various dead code / orphan files removed; every exported function is now either
   used or covered by a test.

### Native host (`native-host/`)
7. **Security hardening in `internal/security/security.go`:** URL must be http(s),
   no userinfo (`@` rejected pre-parse), host allow-list = localhost/127.0.0.1/**any
   loopback literal** (IPv4 127.x.y.z and IPv6 via `ip.IsLoopback()`), query/fragment
   stripped, length cap, and **`net.JoinHostPort`** so IPv6 base URLs like
   `http://[::1]:1234` don't break every later `http.NewRequest`.
8. **Protocol framing bugs** in `internal/protocol/` (message-length prefix handling)
   fixed; host no longer hangs on malformed frames.
9. **LM Studio client** (`internal/lmstudio/client.go`): timeouts, request/response
   mode verified against the mock.
10. **Logging** (`internal/logging/`) writes structured lifecycle logs to stderr.

### Build / packaging
11. `npm run build` output must be rebuilt after every source change; **`dist/` is
    gitignored, not committed** — run `npm run build:extension` before loading the
    unpacked extension from `extension/dist`.

## 3. How to verify (the exact commands)

```bash
cd local-writing-assistant

# Go: unit tests + build
cd native-host && go vet ./... && go test ./... && \
  go build -o local-writing-assistant-host ./cmd/localwritingassistanthost

# Extension: build + jsdom fixture tests
cd ../extension && npm run build && node src/__tests__/run.js   # (see package.json scripts)

# Mock LM Studio, then a full round-trip through the host binary:
# start mock on 127.0.0.1:<port>, point host config at it, send a framed request,
# expect framed response with model output.
```

Live browser check (what was done in this session):
1. `google-chrome --user-data-dir=/tmp/chrome-e2e-profile --remote-debugging-port=9333`
   (or the CDP port used), load `extension/dist` unpacked.
2. Open any page, select text, right-click → **Local Writing Assistant → Rewrite**.
3. Sidebar opens **with the selection already in it**; click Run; result
   appears; Stop discards stale results; textarea selections work.

## 4. Current git state

- Branch `main`, working tree **clean** (0 modified files).
- **v1.11.0 shipped**: `10cb957` (LWD Docs feature — full workspace, 39
  unit tests, 9 E2E scenarios, 4-module removal probe) and `02d2e35`
  (docs surface declared consumer of local-check/humanize in the probe;
  comment path mentions dropped). Tag `v1.11.0` pushed — Release + CI
  workflows run on the tag; Pages redeploys on the main push. Docs unit
  count 292; Playwright E2E 22 (9 Docs). Docs workspace storage is the
  disclosed spec-§20 exception (user-created documents in
  chrome.storage.local only, export/delete controls in-app) —
  `docs/DOCS-PLAN.md` §3.2 carries the rationale.
- Prior state: the v1.10.1 production-release commit, on top of
  `b509235` (executable removability probe, 7/7), `161fe4e` (24/24
  human-like E2E evidence run), `722869c` (v1.10.1 real-model fixes
  found BY that run), `50e3342` (v1.10.0 offline fast-check).
- Tag `v1.10.1` created at the release commit.
- Pushed: `origin/main` through `b0a2eff` and tag `v1.10.1` (credentials
  were restored in the sandbox before this session ended).
- After the deferred-items commits (`8a394b4`, `029e2b6`, `4827a5d`) the
  GitHub Pages landing page shipped: `site/index.html` (hero, features,
  screenshots, download cards, gates table, privacy, honest remainder)
  published by `.github/workflows/pages.yml` — the workflow previously
  published only the unpacked `extension/` folder, so the site root 404'd.
  The v1.10.1 GitHub Release was completed with the CWS zip and
  `SHA256SUMS.txt` (checksums of the CI-built release assets; the release
  zips differ from the local `dist/` builds because CI uses its own
  toolchain — both are clean-zip audited).
- Landing-page follow-ups: the network audit went red on main over the
  site's outbound GitHub links — fixed by adding `site/` to the audit's
  documented skip list (`70e2c8d`); a stray vitest reporter artifact was
  removed and `.vitest/` gitignored (`543dbf6`). CI green again after a
  3-failure streak; README badge + suite table updated to measured
  counts. 2026-11-28 recycle #4 wiped the clone + Go toolchain mid-flight
  — recovered by re-cloning and reinstalling Go 1.24.1 (all gates re-run
  green locally).
- Verification commands: see `CHANGELOG.md` section `[1.10.1]` and
  `test-evidence/E2E-REPORT.md`; the E2E harness itself lives in `test-lab/`
  (single-call foreground design — it needs Xvfb + the AI shim alive in the
  same shell invocation; see test-lab/session-*.cjs headers).
- **Natural-cadence humanizer (post-v1.10.1 feature)**: every Apply-able
  rewrite/tone result passes through `extension/src/humanize/`
  (its own module directory since the v1.11.1 GAADS refactor; offline,
  deterministic, seeded; research + design in
  `docs/HUMANIZE-PLAN.md`). Gated by `enableHumanize` (default on) +
  `humanizeStrength` in Settings. Suite is now 253 Vitest tests; removal
  probe 21/21 across local-check, snippets and humanize. Full Playwright
  E2E of the model-backed flow was NOT re-run for this feature in
  recycle #5's environment (no Go toolchain to rebuild the mock host) —
  covered instead by 33 unit + 8 mocked-pipeline + 4 options-page tests,
  and CI runs the full matrix on push.

## 5. Known open items / decisions left for the next session

- ~~Store-listing assets not drafted~~ — RESOLVED: listing text in
  `docs/STORE-LISTING.md`; 4 × 1280×800 screenshots in
  `test-evidence/store/` (provenance in the CHANGELOG Unreleased
  section). Promo tiles — also RESOLVED: 440×280 + 1400×560 composed by
  `test-lab/compose-promo.py` from the real icon + real captures
  (`test-evidence/store/promo-*.png`).
- ~~Removal probe covers only `shared/local-check.ts`~~ — RESOLVED: the
  table-driven probe now covers `local-check` + `snippets` (14/14;
  future leaf modules: append to `MODULES` in `scripts/removal-probe.cjs`).
- ~~Ollama backend untested~~ — RESOLVED at wire level
  (`ollama_compat_test.go` passes against an Ollama-shaped endpoint);
  the live check got its own guarded test file,
  `tests/ollama_live_test.go` (restored after the 2026-11-28 environment
  recycle destroyed the original): 4/4 SKIP when no Ollama is reachable,
  4/4 PASS against an Ollama-shaped wire server (evidence:
  `test-evidence/OLLAMA-RESTORED-WIRE-CHECK.txt`). The archived
  REAL-model run (`test-evidence/OLLAMA-LIVE-TEST.txt`, qwen2.5:0.5b,
  4/4 PASS on 2026-11-27) remains the live proof; exercising a fresh
  live Ollama install stays a deployment-time check.
- **Windows/Linux host install scripts** exist but were only exercised on
  this Linux box. The static side is now deepened and committed:
  `docs/WINDOWS-STATIC-AUDIT.md` (chain of custody 3/3 OK, 42/44
  byte-identical fresh rebuild with both diffs attributed, EXE scan,
  full `install.ps1` read). Its findings re-surfaced a lost one-word fix
  in `install.ps1` (log label said `codebase=` for the url-base) —
  re-applied. A real Windows run remains impossible here (no Windows
  machine).
- **CRX3 packager** — verified end-to-end (`npm run verify:crx`, 8/8)
  with a throwaway key; real distribution needs the developer's own key
  (`.keys/extension.pem`, gitignored) and `scripts/embed-public-key.sh`.
- **GitHub Pages** — LIVE: `https://kimpearce888.github.io/local-writing-assistant/`
  serves the landing page (assembled by the `pages.yml` workflow from
  `site/` + `test-evidence/store/` + icons). Mode A auto-update still
  requires a signed CRX: the workflow publishes `extension.crx` +
  `update.xml` only when the `CRX_SIGNING_KEY` repository secret is set
  (developer key). Operators pass their own `-UpdateUrlBase`.
- The AI shim (`/v1/chat/completions` over z-ai-web-dev-sdk) is test-only; don't ship it as a feature.
- The upstream LLM API can 429 under burst — the shim retries 3× then
  fails honestly; heavy AI-heavy runs (store shots) may need a cooldown.
- **Environment recycles**: this workspace periodically wipes
  `/home/z/audit-repo`, `/home/z/toolchain`, and scratch dirs (three
  times so far). Recovery path that worked: repo from GitHub clone,
  Go from a kept tarball, promo/evidence artifacts persisted under the
  Next.js gallery's `public/`. Keep new sources committed to GitHub
  promptly — scratch-resident sources are the ones that get lost.

### Session 2026-11-29 — full human-pass re-verification (post-recycle)

Sandbox recycled again (repo re-cloned at the humanizer tip `9d02168`, Go
restored from the kept tarball). Ran a second exhaustive human-style pass
across EVERY surface (see `test-evidence/human-pass/HUMAN-PASS-REPORT.md`):
57 PASS / 0 FAIL / 5 honest notes, and it caught **5 real bugs** the unit
and packaged suites had all missed: the widget menu was unreachable for a
real user (blur-before-click race), Reset settings silently did nothing
(blur→change write raced past the reset), ghost highlights over emptied
editors, stale markers surviving the master disable toggle, and a silent
no-op for empty synonym results. All five fixed and re-verified; every
automated gate re-run green afterwards (253/253 unit, Go, E2E 13/13,
removal 21/21, audits). Raw results JSONs + 62 screenshots committed
under `test-evidence/human-pass/`.

### Session 2026-11-29 (later) — v1.11.0 surface sync + full local gate re-run

Post-recycle recovery (repo re-cloned, Go restored from the kept tarball,
Playwright Chromium re-installed). Re-ran every gate locally on the v1.11.0
tree with measured numbers: 292/292 unit, Go native 11 PASS, integration
12 pass + 4 honest Ollama skips, audits (96 network / 294 files security),
removal probe 28/28 across 4 modules, Playwright E2E **22/22** under
Xvfb (9 Docs), production build content.js 72.1 kB + docs.js 44.9 kB.
Closed the sync gap the release had left behind: the landing page
(`site/index.html`) still advertised v1.10.1 — bumped to v1.11.0 with the
official release checksums/sizes, a new LWD Docs screenshot
(`assets/docs-workspace.png`, copied by pages.yml from
`test-evidence/docs-v1.11/01-docs-workspace-review.png`), truthful
trust-strip stats and gate table; README badge/table updated (13→22 E2E,
253→292 unit, 1.10.1→1.11.0); `docs/RELEASE-1.11.0.md` written as the
release record and linked from the page.

### Session 2026-11-29 (later) — full-feature coverage supplement (task A)

Mapped every advertised feature (README + site + store listing) to its
automated coverage and closed the closable gaps — no behavior change:

- **+35 unit** (`tests/storage-crud.test.ts`): the `shared/storage.ts`
  CRUD contract (~30 exports had zero unit coverage) — settings defaults/
  validation/reset, dictionary, snippets (incl. consume-once pending
  handoff, defensive re-validation on read, maxCount cap), site
  exclusions, ignored words/suggestions, diagnostics caps, and the
  `paused:<host>` keys the popup/widget/E2E all depend on.
- **+3 unit** (`tests/options-reset.test.ts`): regression for the
  human-pass "Reset settings silently did nothing" race — replays the
  exact mousedown → blur/change → click interleaving against the real
  options module in jsdom.
- **+3 E2E** (`tests/e2e/regressions.spec.cjs`): ghost-highlight clearing
  on empty editor; master-disable clears stale markers and blocks
  analysis until re-enabled; floating-widget menu reachable by a real
  click → pause → widget hides → resume via the shipped storage path.
- **Doc-truth fixes**: the store listing advertised an "Explain"
  context-menu op that does not exist in the code (three places) —
  rewritten to the real capabilities; manifest `open-assistant`
  description corrected to "Open the writing side panel".
- One-stop record: `test-evidence/COVERAGE-MATRIX.md` (feature → coverage
  matrix + consciously remaining limits).

New gate numbers, all re-run green on this tree: **330/330 Vitest** (27
files), **25/25 Playwright E2E** under Xvfb (22 + 3 regressions), Go
native 11 + integration 12 pass/4 honest skips, removal probe 28/28,
network + security audits PASS, typecheck + test typecheck clean,
production build content.js 72.07 kB. README/site/gallery counts synced.


### Session 2026-11-29 (latest) — release v1.11.2: coverage supplement published

The coverage-supplement batch sat in the CHANGELOG as "Unreleased"; two of
its fixes are packaged-artifact truth fixes (manifest `open-assistant`
command description; store listing's non-existent "Explain" op), so they
were cut as **v1.11.2** — a zero-behavior-change patch release. Full gate
re-run on the release tree, all green: typecheck + test typecheck, **330/330
Vitest** (27 files), Go native 11 + integration 12 pass/4 honest skips,
removal probe 28/28, network audit (105 files) + security audit (311 files)
PASS, cross-compile (PE32+ 6,154,240 B + ELF 6,013,112 B), production build
`content.js` 72.07 kB, **25/25 Playwright E2E** under Xvfb
(`LOCAL_MOCK_AI=true`). Artifacts packaged and spot-checked (manifest
1.11.2 inside both platform ZIPs + CWS ZIP; installers + host binaries
present), SHA256SUMS.txt published, GitHub release v1.11.2 attached.
One-stop record: `docs/RELEASE-1.11.2.md`. Surfaces synced: CHANGELOG,
README, site (JSON-LD softwareVersion, eyebrow, footer, download size
labels), llms.txt, gallery mirror.

Release-pipeline lesson (v1.11.2): pushing the tag fires `release.yml`,
which builds the platform ZIPs from the tagged commit and REPLACES
same-named release assets (softprops/action-gh-release). The manually
pre-uploaded SHA256SUMS.txt described the local Go 1.25.5 builds and
would have failed `sha256sum -c` for users against the canonical CI
(Go 1.23) ZIPs — caught by the end-to-end download verification, fixed
by replacing the asset with sums of the served bytes. Rule: on tag
releases, compute SHA256SUMS.txt from the WORKFLOW-built artifacts (wait
for the run), never from local builds.
### Session 2026-11-29 (latest) — GAADS conformance audit + continuous enforcement

Audited the tree against the ACTUAL uploaded standard (GLOBAL_AGENT_POLICY.md
§1–§11 + recursive-feature-independence + architecture-enforcement) for the
first time — previous GAADS work applied the rules; nothing had verified
them requirement-by-requirement. Three real enforcement gaps found and
closed (zero product behavior change):

1. Dependency rules were documentation-only → `scripts/dependency-audit.cjs`
   (`npm run audit:deps`): R1 foundation→module forbidden, R2 contract-only
   module access, R3 surface isolation, R4 genuinely-shared foundation,
   R5 every module import site declared in the removal probe's consumer
   tables (an undeclared import site IS an independence regression), R6
   acyclic module DAG. Wired into the CI Extension job.
2. The removal probe ran only on demand → new CI `architecture` job runs it
   on every push/PR (added to `all-green` needs).
3. Probe consumer tables could drift silently → R5 keeps them honest.

Every rule mutation-proven to catch its drift class in disposable
worktrees (6/6); clean run: 36 files scanned, module DAG
docs→local-check + docs→humanize, probe tables docs=3/humanize=6/
local-check=3/snippets=2. One-stop record:
`docs/GAADS-CONFORMANCE-AUDIT.md` (verdicts per requirement + evidence +
honest limits §4). Gates re-run green: 330/330 Vitest, 28/28 probe,
audit:deps 6/6, typecheck ×2, network + security audits.
## 6. Ground rules used in this session (keep them)

1. Find issues by *using* the product like a human, not just reading code.
2. Every fix ships with a regression test (Go `*_test.go` or jsdom fixture).
3. Rebuild **both** artifacts after every source change; verify through the real browser when UI is involved.
4. Commit per logical fix with a message that says what was broken and what proves the fix.
5. Never ask the user for decisions that have an obvious best answer — pick it, document it here if non-trivial.
