# Release v1.11.2 — full-feature coverage supplement: record

Date: 2026-11-29. This file is the one-stop record of what was verified,
what changed, and what remains open for the v1.11.2 release — a **patch
release with zero behavior change** whose purpose is to publish the
full-feature coverage supplement (test depth + documentation truth) so the
corrected packaging claims actually reach users through the release
downloads. Feature → coverage matrix:
`test-evidence/COVERAGE-MATRIX.md`.

## 0. What changed (and why)

The coverage-supplement session (post-v1.11.1) sat in the CHANGELOG as
"Unreleased". Two of its fixes are **packaged-artifact truth fixes** —
they only reach users through a release:

1. The manifest `open-assistant` command description said "popup" while
   the handler opens the side panel — users see this string in
   `chrome://extensions` → keyboard shortcuts.
2. The store listing advertised a non-existent "Explain" context-menu op
   (three places) — corrected to the real context menu (Improve writing /
   Make shorter / Make professional / Rewrite… / Check writing now /
   Detect tone / Save selection as snippet).

The rest of the batch is test depth: **+38 unit tests** (the whole
`shared/storage.ts` CRUD contract — settings defaults/validation/reset,
dictionary, snippets incl. consume-once pending handoff + defensive
re-validation + maxCount cap, site exclusions, ignored words/suggestions,
diagnostics caps, `paused:<host>` keys — plus a regression pinning the
options-page Reset-settings race) and **+3 real-Chrome E2E regressions**
(ghost highlights cleared on emptied editors; master-disable clears stale
markers and blocks analysis; floating-widget menu reachable by real click
→ pause → widget hides → resume).

No source behavior changed: the extension `src/` diff in this cycle
touches only `public/manifest.json` (description + version).

## 1. Quality gates (all re-run locally on the release tree AFTER the version bump, 2026-11-29 — the E2E suite ran against the exact `extension/dist/` that went into the packages)

| Gate | Command | Result |
| --- | --- | --- |
| Extension typecheck | `npm run typecheck` | PASS |
| Test-suite typecheck | `npm run typecheck:tests` | PASS |
| Unit tests | `npm run test:unit` | **330/330 PASS** (27 files) |
| Native host tests (Go 1.25, module targets go 1.23) | `npm run test:native` | PASS (`lmstudio`, `protocol`, `security`) |
| Integration suite (Go) | `npm run test:integration` | PASS — 12 pass; the 4 live-Ollama cases skip honestly (no local model), by design |
| Cross-compile | `npm run build:native:all` | PASS (windows/amd64 PE32+ 6,154,240 B + linux/amd64 ELF 6,013,112 B) |
| Network audit | `npm run audit:network` | PASS — 134 files scanned, no forbidden patterns |
| Security audit | `npm run audit:security` | PASS — 312 files scanned, no forbidden patterns |
| Removability probe | `npm run test:removal` | **28/28 PASS** — 4 modules, all directory removals |
| Browser E2E (Playwright) | `LOCAL_MOCK_AI=true DISPLAY=:99 npx playwright test` | **25/25 PASS** (real Chrome, real native-host binary, mock AI; 9 Docs + 3 human-pass regressions) |
| Extension production build | `npm run build:extension` | PASS (`content.js` 72.07 kB — identical to the v1.11.1 build) |

CI ran the same matrix on the release commit (GitHub Actions, green).

## 2. Artifacts (attached to the GitHub release, SHA256SUMS.txt published)

| Artifact | Size (bytes) | SHA-256 |
| --- | --- | --- |
| `Local-Writing-Assistant-Windows.zip` | 2,587,601 | `b3f85035526a96dc814be6b2d77e2497bd34d60916c887e836e1469bcfd63ee8` |
| `Local-Writing-Assistant-Linux.zip` | 2,534,144 | `e5f83bc7ca5879a5e69eb70eac79abc504cf147ac6643f32a52058c81c887856` |
| `Local-Writing-Assistant-extension-1.11.2-cws.zip` | 101,105 | `da79491e538aaabbf118c4b4175117fc6c8ce98b6a3b81b857b3d32fdfe5befc` |

Package spot-checks: `extension/manifest.json` inside both platform ZIPs
and the CWS ZIP reads `"version": "1.11.2"` (MV3); Windows ZIP carries
`Install.bat` + `LocalWritingAssistantHost.exe`; Linux ZIP carries
`install.sh` + `LocalWritingAssistantHost`. The CWS asset is the plain
ZIP of `extension/dist/` (same shape as v1.11.1 — for Chrome Web Store
upload; the CRX wrapper requires the developer's own key and stays out of
distribution).

**Build provenance (important for reproducibility):** the platform ZIPs
published on the release are built by the `release.yml` workflow from the
tagged commit (Go 1.23 on ubuntu-latest) — those sizes/hashes are what
`SHA256SUMS.txt` describes, verified end-to-end by downloading from
`releases/latest/download/` and running `sha256sum -c`. Local builds on
this dev box (Go 1.25.5) produce functionally identical packages with
different binary bytes (compiler version), so their hashes differ from
the published ones; the workflow build is canonical. The end-to-end user
verification passed AFTER the SHA256SUMS.txt asset was replaced with the
canonical sums (the first upload described the local builds and would
have failed `sha256sum -c` for users — caught and fixed the same hour).

## 3. Surfaces synced

`CHANGELOG.md` (Unreleased → v1.11.2) · `README.md` (badge, What's new,
docs map, footer) · `site/index.html` (JSON-LD softwareVersion, eyebrow,
footer, download size labels 2.5 → 2.6 MB) · `site/llms.txt` · this
record · `HANDOVER.md` session entry · gallery mirror.

## 4. Open items

None introduced. The three documented environment limitations are
unchanged (real Windows install test, `CRX_SIGNING_KEY` secret for
Mode-A auto-update, live-Ollama install) — see HANDOVER.md §5.
