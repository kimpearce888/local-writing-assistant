# Local Writing Assistant

[![CI](https://github.com/kimpearce888/local-writing-assistant/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/kimpearce888/local-writing-assistant/actions/workflows/ci.yml)
[![E2E](https://img.shields.io/badge/E2E-22%2F22%20passing-brightgreen.svg)](#testing)
[![Release](https://github.com/kimpearce888/local-writing-assistant/actions/workflows/release.yml/badge.svg)](https://github.com/kimpearce888/local-writing-assistant/releases)
[![Version](https://img.shields.io/badge/version-1.11.0-blue.svg)](https://github.com/kimpearce888/local-writing-assistant/releases/tag/v1.11.0)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![No cloud](https://img.shields.io/badge/runtime-no%20cloud%20AI-1f6feb.svg)](PRIVACY.md)

A **fully local** AI writing assistant for Chrome / Chromium on Windows and Linux, powered by [LM Studio](https://lmstudio.ai), Ollama, or any OpenAI-compatible local model server.

Your text never leaves your computer. No cloud AI, no telemetry, no account. The only engine is a model server running on your own machine (LM Studio, Ollama or any OpenAI-compatible local server) — the architecture makes the privacy promise unbreakable by construction.

<p align="center">
  <img src="docs/screenshots/suggestion-popup.png" alt="Inline grammar suggestion popup over a real email compose UI — the word 'don\'t have' is underlined and a popup offers Replace / Ignore / Add to dictionary" width="720" />
</p>

> **v1.10.0** — **offline fast-check**: a deterministic local rule engine catches common errors instantly while you type (zero latency) and keeps real suggestions working even when LM Studio is offline — plus snippets export/import. **Natural-cadence rewrites**: every rewrite result is post-processed offline into natural human rhythm — varied sentence length, plain wording, no boilerplate (see docs/HUMANIZE-PLAN.md). [See what's new →](CHANGELOG.md)

---

## Why this exists

Cloud-AI writing assistants have three problems: **privacy** (your draft cover letter leaves your machine), **cost** (subscription or your data), and **offline** (no internet = dead toolbar). This project runs the LLM locally via [LM Studio](https://lmstudio.ai) and exposes it through a Chrome extension that watches the page for editors and offers Grammarly-style inline suggestions plus a rewrite side panel. Not a Grammarly clone — an original local-first design.

---

## What it does

* **Real-time checking while you type** — debounced grammar · spelling · punctuation · clarity · word-choice analysis in any web editor, with colored inline underlines and hover-to-open suggestion cards
* **LWD Docs — a full-page writing workspace** (v1.11) — multi-document sidebar, rich-text editor (headings/lists/quote/links), autosave, version history (25 snapshots, always reversible), import .txt/.md/.html, export Markdown/TXT/HTML/**.docx** + print, and the three assist panels: Review (score + suggestion cards), AI Assist (selection-aware rewrites + custom instructions), Humanize (transparent AI-likeness signal + one-click offline natural-cadence pass) — no account, no cloud, no paywall
* **Offline fast-check** — ~90 deterministic local rules (common misspellings, doubled words, a/an agreement, “should of”, spacing/punctuation) fire instantly with zero latency and keep working with LM Studio offline; model issues win overlaps, local rules fill the gaps (better than Grammarly: it cannot check at all without the cloud)
* **Floating assistant widget** — Grammarly-style circle docked to the focused editor: spins while checking, shows the suggestion count badge, your detected-tone emoji, and a quick menu (open panel, check now, detect tone, pause site, settings)
* **Editable writing panel** — a full writing surface in the side panel: write there directly, see issues as editable suggestion cards (tweak any replacement before applying), Accept / Accept all / Dismiss
* **Performance scores** — Overall + Correctness / Clarity / Engagement / Delivery (Grammarly's four dimensions), computed locally from your issue list
* **Writing stats** — words, characters, sentences, paragraphs, reading + speaking time, Flesch readability grade, vocabulary richness
* **Tone detection** — 26-tone detector (Grammarly-aligned vocabulary) with local heuristic fallback when LM Studio is offline
* **Goals** — dialect (US/UK/CA/AU), audience, formality, domain tune every check and rewrite
* **Synonyms** — double-click any word in a web editor (or use the panel button) for a thesaurus card; click a synonym to replace the word
* **Snippets (text expansion)** — type `;sig` (or any shortcut) anywhere you write and it instantly expands to your saved text; right-click any selection → “Save selection as snippet” to capture it (better than Grammarly: unlimited, per-device, works in every editor)
* **Continue writing** — extend your draft in the panel with style-matched continuation
* 25 rewrite operations · 19 tone transformations · custom instructions
* Custom dictionary, per-site exclusions, per-site pause
* Diagnostics tool, light/dark mode, settings import/export

### Grammarly parity matrix

| Feature | Grammarly (cloud) | Local Writing Assistant (v1.11) |
|---|---|---|
| Real-time inline suggestions | ✓ | ✓ (debounced while typing) |
| Floating widget (spinner → count badge → tone emoji) | ✓ | ✓ |
| Hover to open suggestion card | ✓ | ✓ |
| Suggestion card: accept / dismiss / add to dictionary | ✓ | ✓ |
| **Edit the suggestion before applying** | ✗ | ✓ |
| Performance scores (Correctness/Clarity/Engagement/Delivery) | ✓ | ✓ (computed locally) |
| Tone detector | ✓ (paid) | ✓ (26 tones, free + offline fallback) |
| Writing stats + readability | ✓ | ✓ (Flesch + speaking time) |
| Goals (dialect / audience / formality / domain) | ✓ (paid) | ✓ (free) |
| Double-click synonyms | ✓ | ✓ |
| Snippets (text expansion) | ✓ (quota, cloud sync) | ✓ (unlimited, local, instant) |
| Continue writing | ✓ (quota) | ✓ (unlimited, local) |
| Rewrite / shorten / tone ops | ✓ (quota) | 25 ops + 19 tones, unlimited |
| Full-page Docs workspace | ✓ (account + cloud) | ✓ (local-only, no account, works offline) |
| Docs version history | ✓ (server snapshots) | ✓ (25 local snapshots, restore is always reversible) |
| Docs export | .docx (cloud conversion) | .md / .txt / .html / .docx + print (all generated on-device) |
| Generative AI in Docs | ✓ (paid quota) | ✓ (unlimited — your own local model) |
| “AI & plagiarism” panel | ✓ (paid, cloud index + detector verdict) | **Humanize tab instead**: transparent local AI-likeness signal + offline natural-cadence pass — no cloud index, no biased verdicts |
| Works offline | ✗ | ✓ (offline fast-check + heuristic tone + stats — real suggestions with LM Studio off) |
| Text leaves your device | ✓ | **never** |

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/popup-connected.png" alt="Extension popup showing connected status and model loaded" width="280" /><br/>
      <sub><b>Popup</b> — connection status, model, suggestion count, per-site controls</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/side-panel-rewrite.png" alt="Side panel showing rewrite flow with selected text and result" width="320" /><br/>
      <sub><b>Side panel</b> — rewrite the selection: improve, shorter, professional, custom…</sub>
    </td>
  </tr>
</table>

---

## Install

### Windows (one-click)

1. **Extract** `Local-Writing-Assistant-Windows.zip` anywhere.
2. **Double-click** `Install.bat`. Done.

The installer handles everything in a single run:

- Installs the native host EXE + registers it in the registry
- Copies the extension files to `%LOCALAPPDATA%\LocalWritingAssistant\extension`
- **Detects / downloads / silent-installs / launches LM Studio**
- **Starts the LM Studio server on port 1234** via the `lms` CLI
- Opens LM Studio's GUI with clear instructions if no model is loaded yet

### Linux

1. **Extract** `Local-Writing-Assistant-Linux.zip` anywhere.
2. **Run** `./install.sh` (or `bash install.sh` if the file isn't executable yet). Done.

The installer:

- Detects your browser (Google Chrome, Chromium, Brave, Microsoft Edge, Vivaldi — automatic)
- Installs the native host binary to `~/.local/share/LocalWritingAssistant/native-host/`
- Writes the native messaging manifest to `~/.config/<browser>/NativeMessagingHosts/` (per-user, no `sudo`)
- Copies the extension to `~/.local/share/LocalWritingAssistant/extension/`
- Bootstraps LM Studio (detects the AppImage, or opens https://lmstudio.ai/ in your browser if not installed)
- Tries `lms server start --port 1234` via CLI; falls back to GUI instructions
- Prints clear instructions for the one-time `Load unpacked` step

> **No `sudo` required.** Everything goes to `~/.local/share/` and `~/.config/`. The system-wide install paths (`/etc/opt/chrome/native-messaging-hosts/`) would require root, but per-user is enough for personal use.

### Both platforms

**The one unavoidable manual step:** if no model is loaded, the installer opens LM Studio at the model browser and prints a 6-step walkthrough. You click **Download** on a chat-capable model (e.g. **Qwen2.5 7B Instruct**), wait for the multi-GB download, then click **Start Server**. License acceptance + size + model choice = inherently a human decision.

### Chrome extension loading (Mode A vs Mode B)

- **Windows enterprise Chrome (Mode A):** force-installed via `ExtensionInstallForcelist` pointing at our GitHub Pages `update.xml`. This only takes effect on **enterprise-managed Chrome** (group policy enrolled); on a personal Chrome installation, modern versions ignore off-store Forcelist entries and fall back to Mode B.
- **Personal Chrome on Windows or Linux (Mode B):** Chrome refuses to silently install off-store extensions. The installer prints clear instructions for a one-time `Load unpacked` step (Developer mode ON → select the extension folder). Mode A does not exist on Linux (Linux Chrome doesn't have group policy support like Windows).

> **Advanced users** who already have LM Studio set up: pass `-SkipLMStudio` (Windows) or `--skip-lm-studio` (Linux) to the installer.

---

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `Alt+Shift+L` | Check writing in the focused editor |
| `Alt+Shift+R` | Open the rewrite side panel for the current selection |
| `Alt+Shift+O` | Open the side panel (falls back to the popup when no tab is focused) |

Remappable in `chrome://extensions/shortcuts`. Right-click selected text anywhere for **Improve writing · Make shorter · Make professional · Rewrite…**.

---

## Architecture

```
WEB PAGE  →  CONTENT SCRIPT  →  SERVICE WORKER  →  NATIVE MESSAGING  →  GO HOST EXE  →  LM STUDIO  →  LOCAL LLM
                                                              (127.0.0.1:1234 only)
```

Four layers, each a separate security boundary. The Go host accepts only 6 known commands (`ping`, `get_config`, `get_models`, `check_connection`, `grammar_check`, `rewrite`), exposes no shell/exec capability, and its custom HTTP dialer refuses any non-loopback destination — even a misconfigured URL can't escape the local machine.

Full details: [`PRIVACY.md`](PRIVACY.md) · [`SECURITY.md`](SECURITY.md) · [`DEVELOPMENT.md`](DEVELOPMENT.md). The full options page (dictionary, site exclusions, diagnostics, LM Studio config) is shown in [`docs/screenshots/options-page.png`](docs/screenshots/options-page.png).

---

## What's new

### v1.11.0 — LWD Docs

A full-page document workspace, not a blind Grammarly copy: multi-document
sidebar + rich-text editor with autosave and 25-slot version history;
import .txt/.md/.html, export .md/.txt/.html/**.docx** (dependency-free
OOXML writer) + print; Review panel (local + AI suggestion cards over the
whole document), selection-aware AI Assist, and a **Humanize** tab that
replaces the paywalled AI/plagiarism panel with a transparent local
AI-likeness signal plus a one-click offline natural-cadence pass. See
`docs/DOCS-PLAN.md` for the design and the deliberate deviations.

### v1.5.0 — Linux support

The project now runs on Linux as well as Windows. Same Go native host source, same Chrome extension, same mock-AI test suite — just a Linux binary + Linux installer + Linux diagnostics. Both ZIPs are attached to every release.

- **`installer/install.sh`** — bash installer that detects your browser (Chrome, Chromium, Brave, Edge, Vivaldi), installs the native host binary to `~/.local/share/LocalWritingAssistant/`, writes the native messaging manifest to `~/.config/<browser>/NativeMessagingHosts/`, copies the extension, and bootstraps LM Studio. No `sudo` required.
- **`installer/setup-lm-studio.sh`** — LM Studio bootstrap for Linux. Detects the AppImage in common locations (`~/Applications/`, `~/Downloads/`, `~/.local/bin/`, etc.), launches it, and tries `lms server start` via CLI. Falls back to opening https://lmstudio.ai/ if not installed.
- **`installer/diagnose.sh`** — PASS/WARN/FAIL health check for Linux. Validates the native host binary, manifest JSON shape, extension folder, and LM Studio server reachability.
- **`scripts/package.cjs`** now produces both `Local-Writing-Assistant-Windows.zip` and `Local-Writing-Assistant-Linux.zip`. Each ZIP contains only its platform's installer + binary (no Windows `.bat`/`.ps1` in the Linux ZIP, no Linux `.sh` in the Windows ZIP).
- CI now builds both Windows (PE32+) and Linux (ELF) binaries on every PR, plus a Linux smoke test that actually runs the binary in mock-AI mode and verifies it responds to a `ping`.

### v1.4.0 — one-click install (Windows)

The installer now bootstraps LM Studio automatically. **Detect → download → silent-install → launch → start server** — a fresh Windows machine goes from "extract ZIP" to "extension running with a model loaded" with one double-click. Model download remains the only manual step (license + size + user choice).

### v1.3.0 — second-pass audit fixes

Switching tabs in the side panel no longer sends rewrites to the wrong tab. Mode A self-hosting fixed (codebase URL was circular). BOM-less UTF-8 writes (PS 5.1 + Go JSON compat). ResizeObserver on the editor catches layout shifts. Custom rewrite operation prompt-injection-hardened.

### v1.2.0 — production-readiness audit

First from-scratch neutral audit fixed 8 BLOCKERs across the codebase: side-panel Replace (always errored), pause-site feature (was no-op), overlay scroll drift, contenteditable offset mismatch, listener leaks, installer wiping `ExtensionInstallForcelist`, `.bat` exit codes always 0, missing LICENSE in ZIP.

See [`CHANGELOG.md`](CHANGELOG.md) for full history.

---

## Development

```bash
npm install && cd extension && npm install
npm run build:extension    # two-pass Vite build (SW module + IIFE content.js)
npm run build:native      # Go cross-compile to Windows EXE
npm test                  # all suites
```

| Suite | What it covers | Count |
|---|---|---|
| Vitest | AI response validation + issue-offset reconciliation, offline rule engine, text utils, stale-result protection, sensitive-field detection, prompts + prompt-injection sanitizer, settings validation, UTF-8 truncation, tone/score/goals, snippets, concurrency limiter, natural-cadence humanizer (unit + mocked pipeline + options round-trip), LWD Docs (store, portable HTML/MD/DOCX export, AI-likeness signal) | 292 |
| Go unit | Native-messaging protocol, security allowlists (incl. adversarial URL encodings), payload clamps, LM Studio + Ollama-compat client | 11 |
| Go integration | Wire-protocol round-trip against built host binary, mock-AI mode; the 4 live-Ollama cases skip honestly when no local Ollama is installed | 16 (12 pass + 4 skip) |
| Playwright E2E | Real Chrome + mock AI: popup, textarea, contenteditable, replace, password skip, prompt-injection safety, ignore, scroll, side-panel, pause-site + 9 LWD Docs scenarios (editor, Review cards, AI assist, humanize, version history, export, multi-document sidebar, responsive panel) | 22 |

All run on every push/PR via GitHub Actions. The E2E suite uses `LOCAL_MOCK_AI=true` so it runs without a real LM Studio — fully reproducible in CI.

---

## Troubleshooting

Run `Diagnose.bat` from the install folder. It prints a PASS/WARN/FAIL report covering Chrome, native host, registry, extension folder, LM Studio reachability, and loaded models. If any FAIL appears, run `Install.bat` again — it's idempotent and will repair.

---

## Contributing & License

Pull requests welcome — see [`CONTRIBUTING.md`](CONTRIBUTING.md). Every change must keep the assistant fully local (no cloud, no telemetry). For security vulnerabilities, follow the [security policy](https://github.com/kimpearce888/local-writing-assistant/security/policy) — do **not** open a public issue.

Released under the MIT License — see [`LICENSE`](LICENSE).
