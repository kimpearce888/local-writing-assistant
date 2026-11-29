# LWD Docs — v1.11.0 evidence (real Chrome, real input)

Captured with `scripts/capture-docs-screenshots.cjs` (Playwright drives a
real Chromium with the unpacked extension loaded and the mock native host
registered — the same harness as the E2E suite, `LOCAL_MOCK_AI=true`).
Every screenshot is a live rendering of `docs.html`, not a mock-up.

| File | What it shows |
|---|---|
| 01-docs-workspace-review.png | Full three-pane workspace: sidebar, formatted document (H1 + lists), Review panel with local score dashboard (92) and an editable local suggestion card |
| 02-review-ai-check.png | After "Check with AI" — mock-model finding merged into the suggestion list |
| 03-ai-assist-result.png | AI Assist panel with all action groups + a completed rewrite result card (Insert at caret / Replace scope / Copy / Discard) |
| 04-humanize-signal.png | Humanize tab: AI-likeness signal meter (4 transparent readings) + the honesty note on plagiarism/AI-verdict panels + strength control |
| 05-humanize-result.png | Humanized draft card with the change summary before any apply |
| 06-version-history.png | Version history dialog with snapshots and Restore |
| 07-export-menu.png | Export menu (Markdown / plain text / HTML / Word .docx) |
| 08-sidebar-multi-doc.png | Multi-document sidebar after creating a second document, title renamed |
| 09-responsive-panel.png | Below 1100px: the assist panel docks as an overlay opened by the Assist FAB |

The nine E2E scenarios covering these flows live in
`tests/e2e/docs.spec.cjs` (9/9 PASS; the full Playwright suite is 22/22).
