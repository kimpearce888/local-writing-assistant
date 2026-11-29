# Chrome Web Store listing draft — v1.11.0

Everything below is submission-ready copy for the Chrome Web Store
developer dashboard. Store screenshots (1280×800 PNG) are produced and
committed under `test-evidence/store/` (listed at the end).

## Store metadata

- **Name** (≤45 chars): `Local Writing Assistant — Offline AI Writer`
- **Short description** (≤132 chars):
  `Grammar, rewrite and continue writing with your own local AI model. No cloud, no telemetry — everything stays on your machine.`
- **Category**: Productivity → Tools
- **Language**: English (US)
- **Single purpose** (dashboard field):
  This extension has one purpose: improving the text the user writes in
  browser editors (grammar checking, rewriting, continuing and
  summarizing the user's own text), powered entirely by a language model
  running on the user's own machine.

## Detailed description

Local Writing Assistant brings AI writing help to every editor in your
browser — web mail, CMS boxes, docs, forms, textareas — while keeping all
processing on your own computer.

How it works:
- Select text and use the right-click menu (or Alt+Shift+R) to Improve,
  shorten or professionally reword it, or open the rewrite panel to
  Continue, Summarize it and run 40+ more writing actions in the side
  panel.
- Pause typing and the assistant instantly flags clear-cut errors
  (misspellings, doubled words, a/an mistakes, spacing) with an offline
  rule engine — no model round trip needed.
- Press Alt+Shift+L in any editor for a full writing check that combines
  the offline rules with your local AI model.
- Manage snippets in the options page and reuse them anywhere with
  Alt+Shift+O; snippets can be exported and imported as JSON.
- Write full documents in **LWD Docs** (popup → Open Docs): a private,
  full-page writing workspace with a multi-document sidebar, autosave and
  restorable version history. Import .txt/.md/.html, export Markdown,
  HTML or .docx, print, and use the Review / AI Assist / Humanize panels —
  all computed locally, with documents stored only on your machine.

Privacy by design:
- No cloud. No account. No analytics. No remote code.
- The extension talks only to a helper process on your own machine, which
  talks only to the language model you installed (LM Studio, Ollama or any
  OpenAI-compatible local server).
- Your text never leaves your computer. If the model is offline, the
  offline rule engine still works. Documents you create in LWD Docs are
  stored only in your browser's local storage and can be exported or
  deleted permanently at any time.

Getting started: install the extension ZIP for your platform from the
project README, run its installer to register the local helper, and point
the options page at your local model endpoint.

## Permission justifications (dashboard "Permission justification" fields)

- `storage` — stores your preferences, custom dictionary, ignored words
  and snippets locally in chrome.storage. Nothing is synced or sent
  anywhere.
- `nativeMessaging` — communicates with the Local Writing Assistant host
  process installed on your machine; this process is the only bridge to
  your local language-model server.
- `contextMenus` — adds the "Local Writing Assistant" items (Improve
  writing, Make shorter, Make professional, Rewrite…, Check writing now,
  Detect tone, Save selection as snippet) to the right-click menu on
  selected text.
- `sidePanel` — shows the rewrite/continue results in Chrome's side panel
  next to the page you are writing in.
- `activeTab` — reads the text you are editing and applies corrections in
  the tab you invoked the assistant on, only after you trigger an action.
- Content script on `<all_urls>` — the assistant must be available in
  every editor a user may write in (web mail, CMS, docs, forms). The
  content script only reads text from the focused editable element when
  you invoke an action; it does not browse, collect or transmit page
  content. Remote pages cannot reach it (isolated world, locked CSP).

## Privacy practices tab (data usage disclosures)

- Does this extension collect or use personal data? **No.**
- Does it transmit data for required features? **No** — all processing is
  local; the only network endpoint is the user-configured local model
  server on localhost.
- Compliance statement: no data sold, no data used for unrelated purposes,
  no data used for credit/lending decisions. Remote code is not used
  (MV3 locked CSP, verified by the repo's `npm run audit:security`).

## Screenshots (PRODUCED — `test-evidence/store/`, all exactly 1280×800)

1. `store-1-sidepanel-rewrite.png` — the rewrite side panel with a REAL
   AI result (genuine capture from the 24/24 evidence campaign,
   presented on a neutral backdrop).
2. `store-2-inline-underlines.png` — inline underline suggestions in a
   live editor (offline fast-check + AI merge).
3. `store-3-options-page.png` — options page (endpoint config +
   snippets manager).
4. `store-4-context-menu.png` — the native context menu with the Local
   Writing Assistant submenu over a selection, side panel docked.
5. `store-5-docs-workspace.png` — the LWD Docs full-page workspace with
   the Review panel's score bars and suggestion cards (v1.11.0 capture,
   resized from the 1440×900 real-Chrome capture to the CWS 1280×800
   geometry — same aspect, same content).

Promo graphics — RESOLVED: both CWS sizes are composed from the real
icon + real captures by `test-lab/compose-promo.py` (pure Pillow, no
network):

- `test-evidence/store/promo-tile-440x280.png` — small promo tile,
  brand gradient, product title, three trust pills, and a framed inset
  of the real RESULT card capture.
- `test-evidence/store/promo-marquee-1400x560.png` — marquee, headline +
  subtitle, value copy, three feature pills, version footer, layered
  real side-panel and textarea-page captures.

Regenerate with `python3 test-lab/compose-promo.py` from the repo root
(requires Pillow; outputs land in `test-evidence/store/`).
