# LWD Docs — full-page writing workspace: research + implementation plan

Status: PLANNED → IMPLEMENTED in the same commit series (see CHANGELOG).
Module: `extension/src/docs/` — one module directory since the v1.11.1
GAADS refactor: `docs-store.ts` (persistence), `docs-html.ts` (portable
formats), `signal.ts`, `index.ts` + `docs.css` (full-page app), plus the
popup entry, vite entry, E2E.
Standard: follows the Global AI Agent Development Standard (GAADS) —
independent modules, explicit contracts, safe enable/disable, tested removal
path, truthful verification.

## 0. What was asked

"Add an option where it is possible to create/write things like docs with
the features/options Grammarly Docs has — but it does not need to follow
things blindly, we can do things better."

The reference product (Grammarly Docs, app.grammarly.com/ddocs) is a
full-page writing app built around three pillars the screenshots show:

1. **Document management** — sidebar with New document / Upload file
   (.docx, .odt, .rtf, .txt) / Download as .docx / Print / Version history.
2. **A rich-text editor** — toolbar (B / I / U / H1 / H2 / link / lists /
   quote), word count, autosave, Goals + Overall score badge.
3. **Three assist panels** — Review suggestions (Correctness / Clarity /
   Engagement / Delivery + numbered suggestion cards), "Write with
   generative AI" (Identify any gaps, Ideas for improvement, Pick out my
   main point, Ideate / Write / custom prompt), and "Check for AI text &
   plagiarism".

## 1. Research digest: what the reference surface actually does

### 1.1 Editor shell

| Grammarly Docs element | Mechanism |
| --- | --- |
| Left sidebar | Document list (cloud), upload/download/print, version history |
| Center | `contentEditable` rich-text doc + formatting toolbar + word count |
| Right — Review | Goals button, Overall score badge, 4 category bars, numbered suggestion cards, "Accept"/"Dismiss" per card |
| Right — Generative AI | Prompt list (gap analysis, ideas, main point, ideate/write recipes) + free-text prompt |
| Right — AI & plagiarism | Cloud similarity index + AI-detector verdict (paid) |

### 1.2 What the plagiarism/AI panel actually needs

- **Plagiarism**: a web-scale corpus index + search infrastructure. There
  is no local way to do this honestly — any "local plagiarism check"
  would be theater.
- **AI-text detection**: perplexity/burstiness/classifier signals
  (research digest in docs/HUMANIZE-PLAN.md §1.1). Signal-level heuristics
  are implementable locally, but a *verdict* ("98% AI") is exactly the
  biased classifier pattern Liang et al. 2023 documented against
  non-native writers.

## 2. Deviations — "we can do things better"

| Grammarly does | LWD Docs does | Why better |
| --- | --- | --- |
| Cloud storage, account required | Documents in `chrome.storage.local`, no account | Private by default; works offline; export = no lock-in |
| Generative AI behind subscription | Every AI action included — runs on the user's OWN local model (LM Studio) | No quota, no per-seat pricing, prompts never leave the machine |
| Plagiarism + "AI score" verdicts (paid, cloud) | **Humanize tab**: local AI-likeness *signal* (transparent, per-signal breakdown) + one-click natural-cadence pass (offline, deterministic) + honest note that web-scale plagiarism needs an index we refuse to ship | No fake verdicts, no bias-amplifying classifier, a useful offline action instead of an upsell wall |
| Score formula hidden | Score bars + the underlying issue list are shown together; every card can be inspected, applied, or dismissed | Transparent, user stays in control |
| Suggestion cards force-choice | Cards are suggestions: Apply / Dismiss / ignore-forever | Same as the rest of the product |
| Editor settings buried | Docs settings live beside the editor (autosave, humanizer strength, goals) | Fewer clicks |
| .docx/.odt/.rtf upload (cloud conversion) | Import .txt / .md / .html locally; export .md / .txt / .html / .docx + Print | .docx export is real OOXML (no dependency); import of binary formats would need a full parser — documented honestly |

## 3. Architecture

### 3.1 Modules (leaf, removal-safe)

- **`docs/docs-html.ts`** — pure functions: `sanitizeDocHtml`
  (allowlist sanitizer — scripts/handlers/foreign objects never survive),
  `docHtmlToText`, `docHtmlToMarkdown`, `wrapStandaloneHtml`,
  `buildDocx` (minimal stored-entry OOXML zip with CRC-32 — Word/
  LibreOffice/Google Docs compatible). No chrome.* APIs, no DOM.
- **`docs/docs-store.ts`** — typed CRUD over `chrome.storage.local`:
  index + document bodies + per-document version snapshots. All reads
  re-validate; writes are capped (50 docs, 200 KiB body, 25 versions per
  doc) so the ~10 MB local quota cannot be exhausted silently.
- **`extension/src/docs/index.ts`** — full-page app wiring the three
  surfaces to the shared pipeline. AI actions reuse the service worker's
  existing generic handlers (`side-panel-check-text`,
  `side-panel-run-rewrite`, `side-panel-run-tone`) — no SW changes, one
  code path for AI safety/validation/caching.

### 3.2 Storage contract

Keys: `docs:index` (array of `{id,title,updatedAt,wordCount,chars}`),
`docs:doc:<id>` (`{id,title,html,createdAt,updatedAt}`),
`docs:ver:<id>` (array of `{ts,title,html,wordCount,chars}`).

Spec §20 ("writing content is never persisted") applies to *captured*
page content — the inline engine must not hoard user text. Docs is a
deliberate, user-created writing workspace: the user typed the content
into OUR editor and pressed save. The exception is scoped and disclosed:
- stored ONLY in `chrome.storage.local` (never `sync`, never network);
- export + delete-forever controls are one click away in the sidebar;
- the plan/CHANGELOG/README disclose it in plain language.

### 3.3 The three panels

1. **Review** — Overall score + category bars via `computeScoreBreakdown`;
   issue cards from the local rule engine (`localCheck`, zero-latency) and
   an on-demand AI check (`side-panel-check-text`) merged with
   `mergeIssues`; Apply rewrites the editor range, Dismiss drops the card.
2. **AI Assist** — selection-aware: Rewrite group (improve/clearer/shorter/
   fix mistakes/paraphrase), Write group (continue/TL;DR/bullets-to-prose/
   custom prompt), Evaluate group (gaps/ideas/main point — analysis only).
   Results land in a card with Insert / Replace selection / Copy; analysis
   results are copy-only. Every applyable result passes the humanizer
   (same as the side panel).
3. **Humanize** — local signal meter (burstiness, sentence-length spread,
   LLM-favorite phrase rate, hedging rate — same lexicon as the
   humanizer), "Humanize document / selection" (runs `humanizeText`
   offline, shows a change summary), and the privacy/plagiarism honesty
   note. This is the tab that replaces the paywalled cloud panel.

### 3.4 Editor

`contentEditable` + `document.execCommand` formatting (B/I/U, H1/H2,
lists, quote, link, remove-format). Autosave (debounced, status chip),
manual snapshot with Ctrl+S, word count + reading time, print stylesheet.
Import: .txt/.md/.html (sanitized). Export: .md/.txt/.html/.docx. Version
history: last 25 snapshots per doc with restore.

## 4. Verification plan

- Unit: `tests/docs-html.test.ts` (sanitizer + round-trips + docx zip
  bytes), `tests/docs-store.test.ts` (CRUD, caps, validation, versions)
  against a stubbed `chrome.storage.local`.
- `npm run test:removal`: `docs-html` + `docs-store` registered as leaf
  modules with their declared consumers.
- E2E: `tests/e2e/docs.spec.cjs` — real Chrome with the mock native host:
  create doc, type, format, autosave, snapshot/restore, review panel,
  mock-AI rewrite card, export download.
- Typecheck + full unit suite + build must stay green.
