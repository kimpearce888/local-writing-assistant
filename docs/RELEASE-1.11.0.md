# Release v1.11.0 — LWD Docs: record

Date: 2026-11-29. This file is the one-stop record of what was verified,
what was built, and what remains open for the v1.11.0 release, whose
feature is **LWD Docs** — a full-page, fully local document workspace
opened from the popup's **Open Docs** button. Research + design decisions
(including the deliberate deviations from the Grammarly Docs reference)
live in `docs/DOCS-PLAN.md`.

## 1. Quality gates (all re-run on the release tree)

| Gate | Command | Result |
| --- | --- | --- |
| Extension typecheck | `npm run typecheck` | PASS |
| Test-suite typecheck | `npm run typecheck:tests` | PASS |
| Unit tests | `npm run test:unit` | **292/292 PASS** (24 files; includes docs-store, docs-html, docs-signal, humanize) |
| Native host tests (Go) | `npm run test:native` | PASS — 11 tests (`lmstudio`, `protocol`, `security`) |
| Integration suite (Go) | `npm run test:integration` | PASS — 12 pass + 4 live-Ollama skips (no local Ollama in the environment) |
| Network audit | `npm run audit:network` | PASS — 96 files, no forbidden patterns |
| Security audit | `npm run audit:security` | PASS — 294 files, no forbidden patterns |
| Removability probe | `npm run test:removal` | **28/28 PASS** — 4 modules (local-check, snippets, humanize, docs) |
| Browser E2E (Playwright, real Chrome + Xvfb) | `LOCAL_MOCK_AI=true npx playwright test` | **22/22 PASS** — 9 cover LWD Docs (editor, Review cards, AI assist, humanize, version history, export, multi-document sidebar, responsive panel) |
| Human-like E2E (real model + real X11 input) | `test-lab/` sessions | **24/24 PASS** (evidence in `test-evidence/`; prior campaign, v1.10.x surfaces) |
| Real-Chrome Docs capture session | `scripts/capture-docs-screenshots.cjs` | 9 screenshots committed in `test-evidence/docs-v1.11/` |
| Extension production build | `npm run build:extension` | PASS (vite; `content.js` 72.1 kB, `docs.js` 44.9 kB) |

CI runs typecheck, unit, native, integration, audits, E2E and the removal
probe on every push; the v1.11.0 CI run on `93d1911` is green, and the
Release workflow built and published the tagged artifacts.

## 2. Release artifacts

Canonical public downloads live on the
[GitHub Release for v1.11.0](https://github.com/kimpearce888/local-writing-assistant/releases/tag/v1.11.0):
CI-built `Windows.zip` / `Linux.zip` from the tag, the CWS zip, and
`SHA256SUMS.txt` covering those release assets.

| Artifact | Size | SHA-256 (first 16 hex) | Contents |
| --- | --- | --- | --- |
| `Local-Writing-Assistant-Windows.zip` | 2,584,662 B | `10d2e53be0b61854…` | Native host `.exe` + installers + built extension (incl. `docs.html`) + docs |
| `Local-Writing-Assistant-Linux.zip` | 2,531,212 B | `e32c43d510433d26…` | Native host binary + installers + built extension (incl. `docs.html`) + docs |
| `Local-Writing-Assistant-extension-1.11.0-cws.zip` | 103,183 B | `bbc003717ad94a40…` | Extension only, `manifest.json` at archive root — upload-ready for the Chrome Web Store |

Full checksums (attached to the release as `SHA256SUMS.txt`):

```
e32c43d510433d2686487a9ca797adb4898dc01db142e88b46758a4ca3f7c4d5  Local-Writing-Assistant-Linux.zip
10d2e53be0b618548f4aec83f8e1e53f12110a359221a0bdb269caa0e6c9d36f  Local-Writing-Assistant-Windows.zip
bbc003717ad94a40f4cec6bdea3dc84f0661e3be63fbbf13f92bc86f8329f941  Local-Writing-Assistant-extension-1.11.0-cws.zip
```

Reproduce with: `npm run build:extension && npm run build:native && npm run build:native:linux && npm run package`
(the Go toolchain is required for the native host; the CWS zip is
`cd extension/dist && zip -r ../../dist/<name>.zip .`).

## 3. What v1.11.0 adds

- **Document workspace** (`docs.html` + `extension/src/docs/`):
  multi-document sidebar (create/rename/delete/search, last-opened
  restore, 50-document cap with oldest-pruned), rich-text editor
  (bold/italic/underline, H1–H3, lists, quote, http(s)/mailto links,
  clear formatting), live word count + reading time, debounced autosave,
  `.txt`/`.md`/`.html` import (sanitized), Markdown/plain-text/HTML/real
  `.docx` export (dependency-free stored-zip OOXML writer,
  byte-level-tested), document-only print stylesheet, and up to 25
  restorable snapshots per document (Ctrl+S and before every
  restore/AI apply/humanize pass; the current state is snapshotted first,
  so a restore is always reversible).
- **Review panel** — the same local score dashboard as the side panel
  (Overall + Correctness/Clarity/Engagement/Delivery), zero-latency local
  rule suggestions while typing, and an on-demand **Check with AI** over
  the document through the same service-worker pipeline; every card's
  replacement is editable before Apply.
- **AI Assist panel** — selection-aware rewrite/write/evaluate actions
  plus a custom instruction; applyable results pass the natural-cadence
  humanizer and land in an editable card (Insert at caret / Replace
  scope / Copy / Discard).
- **Humanize panel** — an honest replacement for the paywalled
  "AI & plagiarism" panel: a transparent local AI-likeness signal (each
  reading ships its raw numbers), a one-click offline natural-cadence
  pass, strength control, and a plain-language note on why web-scale
  plagiarism checking is refused rather than faked.
- Documents persist in `chrome.storage.local` under the
  `lwaDocs` key (already declared in the manifest's storage permission —
  no new permission was needed).

## 4. Manifest / privacy posture (unchanged by this release)

- MV3, CSP locked to `script-src 'self'; object-src 'self'` — no remote code.
- Permissions stay the minimum set: `storage`, `nativeMessaging`,
  `contextMenus`, `sidePanel`, `activeTab`. LWD Docs needed **no new
  permission** — it reads/writes only `chrome.storage.local`.
- No telemetry, no analytics, no third-party network calls.
- Version parity: `package.json` = `manifest.json` = `1.11.0`.

## 5. What remains open (honest remainder)

- **Windows installers** — exercised on Linux only (no Windows machine
  in this environment); the committed static audit
  (`docs/WINDOWS-STATIC-AUDIT.md`) covers the v1.10.1 artifacts; the
  same packaging pipeline produced the v1.11.0 zips.
- **CRX3** — pipeline verified end-to-end (`npm run verify:crx`, 8/8)
  with a throwaway key; real signed distribution needs the developer's
  own key as the `CRX_SIGNING_KEY` repository secret.
- **Live Ollama** — wire format verified by guarded tests; a fresh live
  install check remains a deployment-time action (archived real-model
  run: `test-evidence/OLLAMA-LIVE-TEST.txt`, 4/4 PASS).
- The 24-scenario human-style campaign predates v1.11.0; the Docs
  surface is covered by its own 9 Playwright E2E scenarios and the
  9 real-Chrome capture session instead.
