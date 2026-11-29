# Natural-cadence humanizer — research + implementation plan

Status: PLANNED → IMPLEMENTED in the same commit series (see CHANGELOG).
Module: `extension/src/humanize/` (its own module directory since the
v1.11.1 GAADS refactor) (+ wiring, tests, docs).
Standard: follows the Global AI Agent Development Standard (GAADS) —
independent module, explicit contract, safe enable/disable, tested removal
path, truthful verification.

## 0. What was asked

"Every rewrite/modified content needs to be humanized so AI detectors do
not mark it as AI content." The rewrite/modified outputs in this product
are exactly the side-panel rewrite results (all `RewriteOperation`s) and
tone-transform results — the text a user can Apply/Replace. Inline
suggestions (spelling/grammar underlines) fix real errors and are not
rewrite-shaped, so they stay untouched.

## 1. Research digest (fetched sources + model knowledge)

### 1.1 What detectors actually measure

| Signal | Mechanism | Keys on | Reliability |
| --- | --- | --- | --- |
| Token perplexity | Mean per-token surprise under a reference LM; machine text is predictable | Word choice | Moderate; boilerplate/domains distort it |
| Perplexity uniformity | Low variance in per-token surprise | Probability shape | Moderate-high, shared with edited human prose |
| Burstiness | Humans mix short/long sentences; LLM output is near-uniform (Fano-factor sense, Wikipedia "Burstiness") | Sentence-length variance | Noisy; formal registers are genuinely low-burstiness; short texts defeat it (GPTZero FAQ) |
| Lexical diversity | TTR, word-frequency profile | Vocabulary richness | Noisy, topic-driven |
| Stylometric uniformity | Punctuation distribution, em-dash/semicolon rates, uniform paragraph lengths | Surface stats | Noisy alone; biases registers |
| Formulaic templates | N-gram frequency of known LLM-favorite phrases | Exact strings | High precision per phrase; humans use them too |
| Tricolon overuse | "X, Y, and Z" in every paragraph | Triadic patterns | Noisy (taught device) |
| Uniform connectives | Sentence-initial Moreover/Furthermore at constant rate | Discourse-marker distribution | Noisy; pedagogy teaches these |
| Hedging boilerplate | "It is important to note that…" clusters | N-grams | Moderate as cluster |
| Watermark (Kirchenbauer et al., arXiv:2301.10226) | Green-list token bias + p-value test | Token-bias stats | Only if the generator cooperated |
| Classifier ensembles | Fine-tuned RoBERTa/BERT mixtures | Learned features | Documented bias: Liang et al. 2023 (arXiv:2303.11160) — 11 detectors flagged >half of TOEFL essays by non-native writers |
| DetectGPT (arXiv:2301.11305) | Negative log-prob curvature under the generator | White-box log-probs | Strong zero-shot but needs the generator's own log-probs — moot for surface edits |
| GLTR (arXiv:1906.04043) | Per-token rank visualization vs top-k baseline | Sampling artifacts | Diagnostic, not a verdict |

### 1.2 Known AI-tell lexicon (threshold by frequency, never single hits)

- Abstractions/verbs: delve into, tapestry, realm, foster, leverage,
  underscore, pivotal, robust, landscape (metaphorical), a testament to,
  plays a crucial/vital role in, unlock the potential of, navigate the
  complexities of, in the realm of.
- Sentence-initial connectives: Moreover, Furthermore, Additionally,
  However, Overall, Ultimately, In conclusion, In summary, Indeed.
- Hedge/boilerplate frames: It is important to note that, It is worth
  noting that, It should be noted that, It's essential to understand
  that, In today's fast-paced world, When it comes to.
- Rhythmic tells: uniform tricolons, rule-of-three paragraphs,
  significantly/robust overuse, excessive nominalization.
- Punctuation tells: em-dash density far above human baseline; "—" as a
  mid-sentence clause connector.

Rule for the engine: match per-1k-words frequencies, not single
occurrences; one "moreover" is human, four is a tell.

### 1.3 Safe offline techniques (what this module implements)

1. Hedge-frame promotion — delete "It is important/worth/should be noted
   that" frames, promote the clause. Low risk.
2. AI-tell phrase substitution — curated map, grammar-preserving
   replacements, frequency-thresholded for overuse words. Low-medium.
3. Sentence-initial connector variation — rotate within the same logical
   relation class only (additive/adversative/causal); never swap
   "however"→"moreover". Low risk.
4. Register-gated contraction folding — fold at a seeded *rate* (not all
   — uniform contraction rate is itself a tell). Skipped entirely when
   formal markers (hereby, whereas, pursuant, shall, thereof…) appear.
   Low risk.
5. Em-dash rationing — cap em-dashes per word budget; surplus " — "
   becomes ", " (appositive pairs collapse first). Low risk.
6. Burstiness injection — split overlong uniform sentences (> 35 words)
   at ", and/but/so/yet" into two sentences ("A, and B." → "A. And B.")
   with a seeded per-strength probability. Low risk (clause boundaries
   preserved).

Deferred (documented, out of scope for v1): passive→active rewrites
(meaning risk MEDIUM-HIGH), synonym rotation of repeated words (needs POS
awareness we do not have offline), paragraph restructuring.

Cannot be fixed offline: token perplexity, perplexity variance, curvature
— these are properties of the generator's token choices. The mitigation
for those is prompt-side (§1.4); the offline layer is the guarantee for
every path including pasted/external text.

### 1.4 Prompt-side layer (LLM path)

When humanize is enabled, rewrite/tone system prompts gain a block:
vary sentence length aggressively, mix 4–8-word sentences with 20–30-word
ones, use contractions where register allows, prefer concrete verbs over
nominalizations, never open consecutive sentences with the same
connector, avoid rule-of-three in every paragraph, and do not use the
template-phrase list. This changes the sampling distribution itself —
far more effective than post-hoc string edits.

### 1.5 Honest-claims rule

Detectors are probabilistic and biased (Liang et al. 2023; GPTZero's own
FAQ concedes imperfection, especially on short texts). No method
guarantees any score. User-facing copy frames this as natural-writing
quality — "varied rhythm, plain strong wording, no boilerplate" — and
must NOT promise detector evasion or "undetectable" results.

## 2. Module design (GAADS conformance)

- **Responsibility**: post-process any rewritten text into natural human
  cadence via deterministic, seeded, offline text edits; plus the
  prompt-side block for the generator path.
- **Public contract** (`src/humanize/index.ts`):
  ```ts
  export type HumanizeStrength = "light" | "balanced" | "strong";
  export interface HumanizeOptions { strength: HumanizeStrength; seed?: number }
  export interface HumanizeChange { rule: HumanizeRuleId; count: number }
  export interface HumanizeResult { text: string; changes: HumanizeChange[] }
  export function humanizeText(text: string, opts: HumanizeOptions): HumanizeResult
  export function buildHumanizePromptBlock(): string
  ```
- **Private implementation**: seeded mulberry32 RNG; protected-span
  computation (URLs, emails, code spans/fences, {placeholders}; edit
  list per pass with overlap resolution, applied back-to-front so the
  offset invariant holds by construction (mirrors `local-check.ts`).
- **Constraints** (mirrors snippets/local-check): NO chrome.* APIs, NO
  DOM, NO network. Pure text-in → text-out. Deterministic given
  (text, seed): the caller derives the seed from the text hash, so the
  same input always yields the same output; the LLM path provides the
  run-to-run variability itself.
- **Consumers** (declared): `background/rewrite.ts` (both rewrite and tone
  paths, gated on settings; analysis operations bypass humanization; also
  composes the prompt block — dependency inversion since v1.11.1, so the
  shared prompt builders take a pre-rendered `humanizeBlock` string and
  import nothing from this module), settings module (types/storage/
  Options UI own the toggle + strength).
- **Enable/disable**: `enableHumanize` (default true) +
  `humanizeStrength` (light/balanced/strong, default balanced) in
  `ExtensionSettings`; validated in `storage.validateSettings`; toggle +
  select in Options; disabled = byte-identical passthrough (no data
  destroyed, nothing cached).
- **Removal path**: `scripts/removal-probe.cjs` MODULES entry "humanize"
  (module + test + stale pattern + consumer edits), exercised by
  `npm run test:removal`.
- **Tests**: `tests/humanize.test.ts` — per-pass behavior, register
  gating, seeded determinism, strength ordering, protected-span
  invariants, settings validation, prompt-block presence/absence.

## 3. Verification plan

1. `npx vitest run` — full unit suite including the new tests.
2. `npm run test:removal` — removal probe stays green with the new
   module registered.
3. `npm run typecheck` + `npm run typecheck:tests`.
4. `cd extension && npm run build` — rebuild the dist bundle.
5. Browser verification of the Options toggle + a live rewrite through
   the side panel (E2E harness where available; documented honestly if
   the model-dependent flow cannot run in this sandbox).
