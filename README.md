# Local Writing Assistant — Offline AI Grammar Checker & Writing Workspace for Chrome

[![CI](https://github.com/kimpearce888/local-writing-assistant/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/kimpearce888/local-writing-assistant/actions/workflows/ci.yml)
[![Release](https://github.com/kimpearce888/local-writing-assistant/actions/workflows/release.yml/badge.svg)](https://github.com/kimpearce888/local-writing-assistant/releases)
[![Version](https://img.shields.io/badge/version-1.11.2-047857.svg)](https://github.com/kimpearce888/local-writing-assistant/releases/latest)
[![Unit tests](https://img.shields.io/badge/unit%20tests-330%2F330-brightgreen.svg)](#quality-gates)
[![E2E](https://img.shields.io/badge/E2E-25%2F25%20passing-brightgreen.svg)](#quality-gates)
[![License: MIT](https://img.shields.io/badge/license-MIT-yellow.svg)](LICENSE)
[![No cloud](https://img.shields.io/badge/runtime-no%20cloud%2C%20no%20telemetry-1f6feb.svg)](PRIVACY.md)

**Local Writing Assistant** is a free, open-source, privacy-first AI writing assistant for Chrome and Chromium on Windows and Linux. It delivers Grammarly-style real-time grammar checking, rewrites, tone detection, text expansion, and a full-page document workspace — powered entirely by a language model running **on your own machine** ([LM Studio](https://lmstudio.ai), [Ollama](https://ollama.com), or any OpenAI-compatible local server). Your text never leaves your computer: no cloud AI, no telemetry, no account, no subscription.

<kbd>Jump to:</kbd> [Why local](#why-local-beats-cloud) · [Features](#features) · [Compare with Grammarly](#grammarly-comparison-matrix) · [Install](#install) · [Shortcuts](#keyboard-shortcuts) · [Architecture](#architecture--security) · [Quality gates](#quality-gates) · [What's new](#whats-new) · [FAQ](#faq)

<p align="center">
  <img src="docs/screenshots/suggestion-popup.png" alt="Real-time inline grammar suggestion in a web email editor: the phrase is underlined and a popup card offers Replace, Ignore, and Add to dictionary" width="720" />
</p>

---

## Why local beats cloud

Cloud writing assistants have three structural problems:

| Problem | Cloud assistants | Local Writing Assistant |
|---|---|---|
| **Privacy** | Every draft — resumes, contracts, medical notes — is uploaded to a vendor's servers | Text never leaves your machine. The only network hop is `127.0.0.1` (loopback) to the model server you installed |
| **Cost** | The useful features sit behind a subscription; free tiers meter your writing | Free forever. The "AI quota" is your own GPU — unlimited checks, rewrites, and generations |
| **Offline** | No internet = no assistant at all | A deterministic offline rule engine (~90 rules) keeps checking spelling, doubled words, a/an agreement, and punctuation spacing with **zero latency**, even with the model server turned off |

This is not a Grammarly clone — it is an original local-first design that matches the core UX (inline underlines, suggestion cards, floating widget, performance scores, tone, goals) and then goes further where a cloud product structurally cannot: editable suggestions, unlimited local generation, version history you own, and verifiable network isolation.

## Features

### Real-time checking in any web editor
- **Debounced while-you-type analysis** — grammar, spelling, punctuation, clarity, and word choice in any `<textarea>` or `contenteditable` (web mail, CMS boxes, forms, docs)
- **Colored inline underlines** with hover-to-open suggestion cards: Accept / Ignore / Add to dictionary
- **Editable suggestions** — tweak any proposed replacement before applying it (cloud tools make you take it or leave it)
- **Floating assistant widget** — Grammarly-style circle docked to the focused editor: spinning while checking, suggestion-count badge, detected-tone emoji, quick menu (open panel, check now, detect tone, pause site, settings)

### LWD Docs — a private, full-page writing workspace (v1.11)
- **Multi-document sidebar** with autosave and **25-slot version history** — every restore is itself reversible, so no edit is ever lost
- **Rich-text editor**: headings, lists, quotes, links, live writing stats
- **Import** `.txt` / `.md` / `.html`; **export** Markdown, TXT, HTML, **.docx** (dependency-free OOXML writer, generated on-device) + print
- **Review panel** — overall score plus suggestion cards across the whole document (offline rules + local model)
- **AI Assist panel** — selection-aware rewrites and custom instructions inside your document
- **Humanize panel** — a transparent, local AI-likeness signal plus a one-click offline natural-cadence pass (varied sentence length, plain wording, no boilerplate). This replaces cloud "AI detection" panels with something you can actually inspect — no cloud index, no opaque verdicts
- No account, no cloud, no paywall. Documents live in your browser's local storage and can be exported or permanently deleted at any time

<p align="center">
  <img src="test-evidence/docs-v1.11/01-docs-workspace-review.png" alt="LWD Docs full-page workspace: document canvas with Review panel showing suggestion cards, score, and version history sidebar" width="720" />
</p>

### Rewrite, tone, and generation — unlimited
- **25 rewrite operations** (improve, shorten, expand, professional, casual, …) and **19 tone transformations**, driven by your own model with no quota
- **Continue writing** — style-matched continuation of your draft
- **Double-click synonyms** — thesaurus card on any word; click a synonym to replace it
- **Snippets (text expansion)** — type `;sig` (or any shortcut) anywhere and it expands instantly; right-click any selection → *Save selection as snippet*. Unlimited, per-device, works in every editor, JSON export/import
- **Tone detection** — 26-tone detector with a local heuristic fallback when the model is offline
- **Goals** — dialect (US/UK/CA/AU), audience, formality, and domain tune every check and rewrite

### Scores, stats, and control
- **Performance scores** — Overall + Correctness / Clarity / Engagement / Delivery, computed locally from your issue list
- **Writing stats** — words, characters, sentences, paragraphs, reading and speaking time, Flesch readability grade, vocabulary richness
- **Custom dictionary, per-site exclusions, per-site pause**, diagnostics tool, light/dark mode, settings import/export
- Works with **LM Studio, Ollama, or any OpenAI-compatible local server** — pick your engine and your model

## Grammarly comparison matrix

| Feature | Grammarly (cloud) | Local Writing Assistant (v1.11) |
|---|---|---|
| Real-time inline suggestions | Yes | Yes (debounced while typing) |
| Floating widget (spinner → count → tone emoji) | Yes | Yes |
| Hover suggestion card | Yes | Yes |
| **Edit a suggestion before applying** | No | **Yes** |
| Performance scores (Correctness / Clarity / Engagement / Delivery) | Yes | Yes (computed locally) |
| Tone detector | Paid | **26 tones, free**, offline heuristic fallback |
| Writing stats + readability | Yes | Yes (Flesch + speaking time) |
| Goals (dialect / audience / formality / domain) | Paid | **Free** |
| Double-click synonyms | Yes | Yes |
| Snippets (text expansion) | Quota + cloud sync | **Unlimited, local, instant** |
| Continue writing | Quota | **Unlimited** (your own model) |
| Rewrite / tone operations | Quota | **25 ops + 19 tones, unlimited** |
| Full-page Docs workspace | Account + cloud | **Local-only, no account, works offline** |
| Docs version history | Server snapshots | **25 local snapshots, restore always reversible** |
| Docs export | .docx via cloud | .md / .txt / .html / .docx + print (all on-device) |
| Generative AI in Docs | Paid quota | **Unlimited** — your own local model |
| "AI detection" panel | Paid, opaque cloud verdict | **Humanize tab**: transparent local AI-likeness signal + offline natural-cadence pass |
| Works fully offline | No | **Yes** (offline rule engine + heuristic tone + stats) |
| Text leaves your device | **Yes** | **Never** |

## Install

Direct downloads (always the latest release):

| Platform | Download | Size ≈ |
|---|---|---|
| **Windows** (Chrome / Edge / Brave) | [`Local-Writing-Assistant-Windows.zip`](https://github.com/kimpearce888/local-writing-assistant/releases/latest/download/Local-Writing-Assistant-Windows.zip) | 2.5 MB |
| **Linux** (Chrome / Chromium / Brave / Edge / Vivaldi) | [`Local-Writing-Assistant-Linux.zip`](https://github.com/kimpearce888/local-writing-assistant/releases/latest/download/Local-Writing-Assistant-Linux.zip) | 2.5 MB |

Every release also publishes a `SHA256SUMS.txt` — verify your download against it before installing (see [SECURITY.md](SECURITY.md)).

### Windows (one-click)

1. Extract `Local-Writing-Assistant-Windows.zip` anywhere.
2. Double-click **`Install.bat`**. Done.

The installer handles everything in a single run: installs and registers the native host EXE, copies the extension to `%LOCALAPPDATA%\LocalWritingAssistant\extension`, **detects / downloads / silent-installs / launches LM Studio**, starts the LM Studio server on port 1234 via the `lms` CLI, and opens LM Studio's GUI with a 6-step walkthrough if no model is loaded yet.

### Linux (no `sudo` required)

1. Extract `Local-Writing-Assistant-Linux.zip` anywhere.
2. Run `./install.sh` (or `bash install.sh`). Done.

The installer detects your browser (Chrome, Chromium, Brave, Edge, Vivaldi), installs the native host to `~/.local/share/LocalWritingAssistant/`, writes the native-messaging manifest to `~/.config/<browser>/NativeMessagingHosts/` (per-user — no root), copies the extension, and bootstraps LM Studio (AppImage detection, or `lms server start --port 1234`, or a link to https://lmstudio.ai/).

> **Advanced users** with an existing setup: pass `-SkipLMStudio` (Windows) or `--skip-lm-studio` (Linux) to skip the model-server bootstrap.

**The one unavoidable manual step:** downloading a model. You click **Download** on a chat-capable model (e.g. **Qwen2.5 7B Instruct**), wait for the multi-GB download, then click **Start Server**. License acceptance + model choice are inherently human decisions, so the installer sets everything up *around* that step and then guides you through it.

### Chrome loading modes

- **Mode A — enterprise force-install (Windows, managed Chrome):** IT admins add the Pages-hosted feed `https://kimpearce888.github.io/local-writing-assistant/update.xml` (extension ID `lclfegmpnhibpkijgmlpjaoemnjpabcp`) to `ExtensionInstallForcelist`, and Chrome silently installs/updates the signed CRX on every machine in the org. Requires enterprise-managed Chrome and the published CRX.
- **Mode B — personal Chrome (Windows and Linux):** modern Chrome ignores off-store force-install on personal profiles, so the installer prints a one-time **Load unpacked** walkthrough (Developer mode ON → select the extension folder). This is the normal path for personal machines.

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `Alt+Shift+L` | Full writing check in the focused editor |
| `Alt+Shift+R` | Rewrite side panel for the current selection |
| `Alt+Shift+O` | Open the side panel / snippets |

Remappable in `chrome://extensions/shortcuts`. The right-click menu on any selection exposes **Improve writing · Make shorter · Make professional · Rewrite…** plus snippet capture.

## Architecture & security

```
WEB PAGE → CONTENT SCRIPT → SERVICE WORKER → NATIVE MESSAGING → GO HOST EXE → LM STUDIO / OLLAMA → LOCAL LLM
                                                               (127.0.0.1 only)
```

Four layers, each a separate security boundary:

- The **Go native host** accepts only 6 known commands (`ping`, `get_config`, `get_models`, `check_connection`, `grammar_check`, `rewrite`), exposes no shell/exec, and its custom HTTP dialer refuses any non-loopback destination — even a misconfigured URL cannot send text off the machine
- The **content script** runs in Chrome's isolated world with a locked CSP; remote pages cannot reach it, and it reads only the focused editable element when you invoke an action
- The extension holds **no broad network power**: it talks to one helper process, which talks to the model server you installed

Full details: [ARCHITECTURE.md](ARCHITECTURE.md) · [PRIVACY.md](PRIVACY.md) · [SECURITY.md](SECURITY.md) · [MODULE_MAP.md](MODULE_MAP.md) · [DEPENDENCY_RULES.md](DEPENDENCY_RULES.md)

## Quality gates

| Suite | What it covers | Count |
|---|---|---|
| Vitest (unit) | AI response validation + offset reconciliation, offline rule engine, text utils, stale-result protection, sensitive-field detection, prompts + prompt-injection sanitizer, settings validation, UTF-8 truncation, tone/score/goals, snippets, concurrency limiter, natural-cadence humanizer, LWD Docs (store, portable HTML/MD/DOCX export, AI-likeness signal), storage CRUD contract (settings/dictionary/snippets/exclusions/pause/diagnostics), options-page reset race regression | **330/330** |
| Go unit | Native-messaging protocol, security allowlists (incl. adversarial URL encodings), payload clamps, LM Studio + Ollama-compat clients | **11/11** |
| Go integration | Wire-protocol round-trip against the built host binary, mock-AI mode; the 4 live-Ollama cases skip honestly when no local Ollama exists | 12 pass + 4 skip |
| Playwright E2E | Real Chrome + mock AI: popup, textarea, contenteditable, replace, password skip, prompt-injection safety, ignore, scroll, side panel, pause site + 9 LWD Docs scenarios (editor, Review cards, AI assist, humanize, version history, export, multi-doc sidebar, responsive panel) + 3 human-pass regressions (ghost highlights, master disable, widget-menu pause/resume) | **25/25** |
| GAADS removal probe | Each module (local-check, snippets, humanize, docs) deleted in a disposable worktree; typecheck + production build + remaining unit suite + stale-reference scan must all pass | **28/28** |
| GAADS dependency audit | 6 executable rules from DEPENDENCY_RULES.md: foundation→module forbidden, contract-only module access, surface isolation, genuinely-shared foundation, probe-declared import sites, acyclic module DAG — every rule mutation-proven to catch its drift class | **6/6 PASS** |

All gates run on every push/PR via GitHub Actions — including the removal probe (dedicated `architecture` job) and the dependency audit (Extension job), so the GAADS boundary is enforced continuously, not on demand. The E2E suite uses `LOCAL_MOCK_AI=true`, so it is fully reproducible in CI without a real model server. The v1.11.1 refactor was verified **behavior-preserving**: byte-identical prompt output, every gate re-run on the refactored tree (see [docs/RELEASE-1.11.1.md](docs/RELEASE-1.11.1.md)).

## What's new

### v1.11.2 — full-feature coverage supplement (2026-11-29)
Every advertised feature mapped to its automated coverage and the closable gaps closed: **+38 unit tests** (the whole `shared/storage.ts` CRUD contract — settings, dictionary, snippets, site exclusions, pause keys, diagnostics caps — plus a regression pinning the options-page Reset race) and **+3 real-Chrome E2E regressions** (ghost highlights on emptied editors, master-disable marker cleanup, floating-widget pause/resume). Two doc-truth fixes ship in the artifacts: the store listing no longer advertises a non-existent "Explain" context-menu op, and the manifest `open-assistant` command description now says "side panel". **Zero behavior change.** One-stop records: [test-evidence/COVERAGE-MATRIX.md](test-evidence/COVERAGE-MATRIX.md) · [docs/RELEASE-1.11.2.md](docs/RELEASE-1.11.2.md).

### v1.11.1 — GAADS structural refactor (2026-11-29)
Internal architecture refactor per the **Global AI Agent Development Standard** (`recursive-feature-independence`). Every module now owns its code: nine single-consumer files moved out of `shared/` into their owning modules (`src/docs/`, `src/content/`, `src/background/`), three modules promoted to real directories (`src/local-check/`, `src/humanize/`, `src/snippets/`), and two foundation→module dependency edges inverted (snippet schema extracted to the foundation; humanize prompt block injected by the caller). **Zero behavior change** — new baseline docs: [ARCHITECTURE.md](ARCHITECTURE.md), [MODULE_MAP.md](MODULE_MAP.md), [DEPENDENCY_RULES.md](DEPENDENCY_RULES.md).

### v1.11.0 — LWD Docs (2026-11-29)
The headline feature: a full-page document workspace — multi-document sidebar, rich-text editor with autosave and 25-slot version history, import .txt/.md/.html, export .md/.txt/.html/**.docx** + print, whole-document Review panel, selection-aware AI Assist, and the **Humanize** tab (transparent local AI-likeness signal + one-click offline natural-cadence pass). Design and deliberate deviations: [docs/DOCS-PLAN.md](docs/DOCS-PLAN.md).

### Earlier milestones
- **v1.10.0** — offline fast-check engine (~90 deterministic rules, zero latency, works without the model) + snippets export/import + natural-cadence rewrites
- **v1.5.0** — full Linux support (installer, native host, diagnostics, CI cross-compile + smoke test)
- **v1.4.0** — one-click Windows install with automatic LM Studio bootstrap
- **v1.2.0–v1.3.0** — two from-scratch production audits; 8 BLOCKER-class bugs fixed before 1.0-level quality was declared

Full history: [CHANGELOG.md](CHANGELOG.md).

## FAQ

**Is my writing ever sent to the internet?**
No. The extension's only network path is the native-messaging bridge to a helper process on your machine, and that process's HTTP dialer refuses any non-loopback destination. Your model server listens on `127.0.0.1`. There is no telemetry, no analytics, no account, and no remote code.

**Does it work without an internet connection?**
Yes. The offline rule engine (~90 deterministic rules) catches misspellings, doubled words, a/an agreement, "should of", and spacing/punctuation errors instantly with zero latency; tone falls back to local heuristics, and stats/scores/humanize are fully offline. Real-time model suggestions resume when your local model server is back.

**Which models and engines are supported?**
Any OpenAI-compatible local server: LM Studio (recommended — the installers bootstrap it), Ollama, llama.cpp server, vLLM, or similar. Chat-capable instruct models in the 3B–14B range (e.g. Qwen2.5 7B Instruct) are a good default.

**Is it really free?**
Yes — MIT licensed, no feature paywall, no account. The compute is your own hardware.

**How is this different from Grammarly?**
Same core UX (inline underlines, suggestion cards, floating widget, scores, tone, goals), plus things cloud products structurally cannot offer: editable suggestions, unlimited rewrites and generation, local document workspace with reversible version history, full offline checking, and verifiable network isolation. See the [comparison matrix](#grammarly-comparison-matrix).

**Does it read my passwords or private fields?**
No — the content script skips password, credit-card, and other sensitive fields (covered by unit and E2E tests, including prompt-injection safety scenarios).

**Can my company deploy it silently?**
Yes, on enterprise-managed Windows Chrome via `ExtensionInstallForcelist` pointing at the Pages-hosted `update.xml` (Mode A). Personal Chrome profiles use the one-time "Load unpacked" flow (Mode B).

**What data does LWD Docs store, and where?**
Documents, version snapshots, and settings live in your browser's local storage on your machine. You can export them (.md/.txt/.html/.docx) or delete them permanently at any time. Nothing syncs anywhere.

## Project documentation

| Document | Contents |
|---|---|
| [PRIVACY.md](PRIVACY.md) | The privacy model, data flows, and what is never collected |
| [SECURITY.md](SECURITY.md) | Threat model, security boundaries, checksum verification, reporting policy |
| [ARCHITECTURE.md](ARCHITECTURE.md) / [MODULE_MAP.md](MODULE_MAP.md) | Layer diagram, module ownership, dependency rules |
| [DEVELOPMENT.md](DEVELOPMENT.md) | Build, test, and packaging workflow |
| [CHANGELOG.md](CHANGELOG.md) | Full release history |
| [docs/STORE-LISTING.md](docs/STORE-LISTING.md) | Chrome Web Store listing copy + permission justifications |
| [docs/RELEASE-1.11.2.md](docs/RELEASE-1.11.2.md) | One-stop verification record for the current release |

## Development

```bash
npm install && cd extension && npm install
npm run build:extension    # two-pass Vite build (SW module + IIFE content.js)
npm run build:native       # Go cross-compile (Windows PE32+ / Linux ELF)
npm test                   # all suites
```

## Contributing & license

Pull requests welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Every change must keep the assistant fully local (no cloud, no telemetry). For security vulnerabilities, follow the [security policy](https://github.com/kimpearce888/local-writing-assistant/security/policy) — do **not** open a public issue.

Released under the [MIT License](LICENSE).

---

**Local Writing Assistant** · v1.11.2 · 2026-11-29 · [Latest release](https://github.com/kimpearce888/local-writing-assistant/releases/latest) · [Project homepage](https://kimpearce888.github.io/local-writing-assistant/)
