#!/usr/bin/env node
/**
 * GAADS §6 removal probe — executable enforcement of module removability.
 *
 * For each declared LEAF MODULE, proves that the module can be removed
 * without breaking unrelated functionality:
 *
 *   1. creates a DISPOSABLE git worktree at HEAD (the user's working tree
 *      is never touched);
 *   2. deletes the module and its module-owned test file;
 *   3. excises its references from the DECLARED consumers only — if
 *      removal ever needs edits OUTSIDE this table, the module's
 *      independence has regressed and the probe must fail;
 *   4. runs typecheck + production build + the full remaining unit suite;
 *   5. scans for stale references and reports them honestly;
 *   6. removes the worktree.
 *
 * Exit code 0 = every module removal-safe, 1 = regression found.
 *
 * Extending to future leaf modules: append an entry to the MODULES table
 * below with that module's declared import sites and the minimal edits.
 *
 * Run: npm run test:removal
 */

const { execSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const REPO = path.resolve(__dirname, "..");

// Every module's declared consumers and the minimal scoped excision per
// file. Keeping these tables tiny and explicit is the point: a removal
// that needs edits outside them is an architecture regression.
const MODULES = [
  {
    key: "local-check",
    description:
      "offline fast-check rule engine (added v1.10.0; promoted from shared/ " +
      "to its own module directory in v1.11.1)",
    module: "extension/src/local-check",
    test: "tests/local-check.test.ts",
    stalePattern: "localCheck|mergeIssues|\\.\\./local-check",
    note:
      "the enableLocalChecks setting (types/storage/Options UI) is owned by " +
      "the settings module and is intentionally inert after this probe; a " +
      "full feature removal would scope it separately.",
    consumers: [
      {
        file: "extension/src/content/suggestion-engine.ts",
        edits: [
          {
            from: 'import { localCheck, mergeIssues } from "../local-check";\n',
            to: "",
          },
          {
            from: '{ ...cached, issues: mergeIssues(cached.issues, local), source: "ai" }',
            to: '{ ...cached, source: "ai" }',
          },
          {
            // Cache path no longer needs fresh local issues.
            from: [
              "    // The cache stores AI-ONLY issues; fresh local fast-check issues are",
              "    // merged in at hand-off time so dictionary/setting changes apply even",
              "    // when the model result is cached.",
              "    const cached = this.cache.get(hash);",
              "    if (cached) {",
              "      const [dictionary, ignoredWords] = await Promise.all([",
              "        getDictionary(),",
              "        getIgnoredWords(),",
              "      ]);",
              "      const local = this.buildLocalIssues(",
              "        text,",
              "        settings,",
              "        dictionary,",
              "        ignoredWords,",
              "        hash,",
              "        adapter.getEditorIdentity(),",
              "      );",
            ].join("\n"),
            to: [
              "    // The cache stores AI-ONLY issues.",
              "    const cached = this.cache.get(hash);",
              "    if (cached) {",
            ].join("\n"),
          },
          {
            from: "if (!settings.enableLocalChecks) return [];",
            to: "return []; // removal probe: local-check module removed",
          },
          {
            from: [
              "    const raw = localCheck(text, {",
              "      spelling: settings.checkSpelling,",
              "      grammar: settings.checkGrammar,",
              "      punctuation: settings.checkPunctuation,",
              "    });",
            ].join("\n"),
            to: "const raw: TaggedIssue[] = [];",
          },
          {
            from: "issues: mergeIssues(filtered, localIssues),",
            to: "issues: filtered,",
          },
        ],
      },
      {
        file: "extension/src/background/service-worker.ts",
        edits: [
          {
            from: 'import { localCheck, mergeIssues } from "../local-check";\n',
            to: "",
          },
          {
            from: [
              "    const localIssues: Issue[] = settings.enableLocalChecks",
              "      ? localCheck(analyzed, {",
              "          spelling: settings.checkSpelling,",
              "          grammar: settings.checkGrammar,",
              "          punctuation: settings.checkPunctuation,",
              "        }).filter((i) => {",
              "          if (i.confidence < settings.minConfidence) return false;",
              "          const lower = i.original.trim().toLowerCase();",
              "          if (lower && dictionary.some((d) => d.toLowerCase() === lower)) return false;",
              "          if (lower && ignored.includes(lower)) return false;",
              "          return true;",
              "        })",
              "      : [];",
            ].join("\n"),
            to: "    const localIssues: Issue[] = []; // removal probe: local-check module removed",
          },
          {
            from: "issues: mergeIssues(issues, localIssues),",
            to: "issues: issues,",
          },
        ],
      },
      {
        file: "extension/src/docs/index.ts",
        edits: [
          {
            from: 'import { localCheck } from "../local-check";\n',
            to: "",
          },
          {
            from: [
              "  localIssues = settings.enableLocalChecks",
              "    ? localCheck(text, {",
              "        spelling: settings.checkSpelling,",
              "        grammar: settings.checkGrammar,",
              "        punctuation: settings.checkPunctuation,",
              "      }).filter((i) => i.confidence >= settings.minConfidence)",
              "    : [];",
            ].join("\n"),
            to: "  localIssues = []; // removal probe: local-check module removed",
          },
        ],
      },
    ],
  },
  {
    key: "snippets",
    description:
      "text-expansion matcher (added v1.9.0; promoted from shared/ to its " +
      "own module directory in v1.11.1) — consumed by content + sidepanel " +
      "(expansion). The snippet DATA SCHEMA is foundation code " +
      "(shared/snippet-schema.ts) and is NOT part of the removable module",
    module: "extension/src/snippets",
    test: "tests/snippets.test.ts",
    // NOTE: anchored on import sites and the matcher symbol, NOT on
    // "snippets" generally — the foundation schema (snippet-schema.ts)
    // and its mentions elsewhere must NOT count as stale references.
    stalePattern: "findSnippetMatch|\\.\\./snippets",
    note:
      "the snippet storage + options-page manager (getSnippets, export/import) " +
      "is owned by the storage module and keeps working after this probe with " +
      "FULL validation — the data schema (shared/snippet-schema.ts) is " +
      "foundation code and survives; expansion simply never fires because the " +
      "matcher is gone.",
    consumers: [
      {
        file: "extension/src/content/index.ts",
        edits: [
          {
            from:
              'import { findSnippetMatch } from "../snippets";\n' +
              'import type { Snippet } from "../shared/snippet-schema";\n',
            to: "",
          },
          {
            from: "let snippetsCache: Snippet[] = [];",
            to: "const snippetsCache: readonly never[] = []; // removal probe: snippets module removed",
          },
          {
            from: [
              '  const prefix = settingsCache?.snippetTriggerPrefix ?? ";";',
              "  const match = findSnippetMatch(before, snippetsCache, prefix);",
            ].join("\n"),
            to: '  const match = null as { start: number; end: number; snippet: { content: string } } | null; // removal probe: snippets module removed',
          },
          {
            from: "  snippetsCache = await getSnippets().catch(() => []);",
            to: "  await getSnippets().catch(() => []); // removal probe: snippets cache disabled",
          },
          {
            from: [
              "      void getSnippets()",
              "        .then((list) => {",
              "          snippetsCache = list;",
              "        })",
              "        .catch(() => undefined);",
            ].join("\n"),
            to: [
              "      void getSnippets()",
              "        .then(() => {",
              "          // removal probe: snippets cache disabled",
              "        })",
              "        .catch(() => undefined);",
            ].join("\n"),
          },
        ],
      },
      {
        file: "extension/src/sidepanel/index.ts",
        edits: [
          {
            from:
              'import { findSnippetMatch } from "../snippets";\n' +
              'import type { Snippet } from "../shared/snippet-schema";\n',
            to: "",
          },
          {
            from: "let snippetsCache: Snippet[] = [];",
            to: "const snippetsCache: readonly never[] = []; // removal probe: snippets module removed",
          },
          {
            from: '  const match = findSnippetMatch(before, snippetsCache, settings.snippetTriggerPrefix ?? ";");',
            to: '  const match = null as { start: number; end: number; snippet: { content: string } } | null; // removal probe: snippets module removed',
          },
          {
            from: [
              "  try {",
              "    snippetsCache = await getSnippets();",
              "  } catch {",
              "    snippetsCache = [];",
              "  }",
            ].join("\n"),
            to: [
              "  try {",
              "    await getSnippets(); // removal probe: snippets cache disabled",
              "  } catch {",
              "    /* nothing to cache */",
              "  }",
            ].join("\n"),
          },
          {
            from: [
              "        void getSnippets()",
              "          .then((list) => {",
              "            snippetsCache = list;",
              "          })",
              "          .catch(() => undefined);",
            ].join("\n"),
            to: [
              "        void getSnippets()",
              "          .then(() => {",
              "            // removal probe: snippets cache disabled",
              "          })",
              "          .catch(() => undefined);",
            ].join("\n"),
          },
        ],
      },
      // NOTE (v1.11.1 refactor): storage.ts is no longer a declared
      // consumer. The snippet data schema (types, limits, sanitization,
      // id generation) lives in the foundation (shared/snippet-schema.ts)
      // and is NOT part of the removable module, so storage's snippet CRUD
      // keeps full validation with zero edits — the module boundary is
      // now clean in the removal direction too.
    ],
  },
  {
    key: "humanize",
    description:
      "natural-cadence humanizer (added v1.10.2; promoted from shared/ to " +
      "its own module directory in v1.11.1) — consumed by " +
      "background/rewrite.ts (both rewrite paths + prompt-block composition) " +
      "+ docs surface (Humanize panel) + settings module (toggle/strength). " +
      "The shared prompt builder no longer imports the module (dependency " +
      "inversion, v1.11.1): it receives a pre-rendered humanizeBlock from " +
      "its caller, so prompts.ts needs ZERO edits when this module is removed",
    module: "extension/src/humanize",
    test: "tests/humanize.test.ts",
    // Feature-owned tests beyond the primary file: the mocked-pipeline
    // suite asserts humanized output through rewrite.ts, and the options
    // suite asserts the toggle's presence — both must vanish with the
    // feature or the remaining suite would fail by design.
    extraTests: ["tests/rewrite-humanize.test.ts", "tests/options-humanize.test.ts"],
    stalePattern: "humanizeText|buildHumanizePromptBlock|seedForText|\\.\\./humanize|enableHumanize|humanizeStrength|HumanizeStrength",
    note:
      "the enableHumanize/humanizeStrength settings are owned by the " +
      "settings module and are intentionally inert after this probe (the " +
      "Options page stops setting them because its wiring is excised with " +
      "the feature); rewrites simply pass through unmodified. The docs " +
      "(docs/HUMANIZE-PLAN.md) intentionally survive the removal.",
    consumers: [
      {
        file: "extension/src/background/rewrite.ts",
        edits: [
          {
            from: [
              "import {",
              "  ANALYSIS_OPERATIONS,",
              "  NativeResponse,",
              "  RewriteOperation,",
              "  ToneMode,",
              '} from "../shared/types";',
            ].join("\n"),
            to: 'import { NativeResponse, RewriteOperation, ToneMode } from "../shared/types";',
          },
          {
            from: 'import { buildHumanizePromptBlock, humanizeText, seedForText } from "../humanize";\n',
            to: "",
          },
          {
            from: [
              "/**",
              " * Natural-cadence pass over every Apply-able rewrite result. Analysis",
              " * operations (never applied to the document) bypass it, as does a",
              " * disabled setting. The seed is derived from the rewritten text so the",
              " * transformation is deterministic per result (docs/HUMANIZE-PLAN.md).",
              " *",
              " * This is also where the humanize prompt block is composed (dependency",
              " * inversion): the background — the humanize module's consumer — renders",
              " * the block and hands it to the feature-agnostic prompt builder, instead",
              " * of the shared prompt layer importing the module.",
              " */",
              "function maybeHumanize(",
              "  outcome: RewriteOutcome,",
              "  settings: Awaited<ReturnType<typeof getSettings>>,",
              "  isAnalysis: boolean,",
              "): RewriteOutcome {",
              "  if (!settings.enableHumanize || isAnalysis || !outcome.rewritten) {",
              "    return outcome;",
              "  }",
              "  const res = humanizeText(outcome.rewritten, {",
              "    strength: settings.humanizeStrength,",
              "    seed: seedForText(outcome.rewritten),",
              '    formal: settings.formality === "formal",',
              "  });",
              "  return { ...outcome, rewritten: res.text };",
              "}",
              "",
              "/**",
              " * Render the humanize prompt block for an operation, honoring the",
              " * enableHumanize setting and the analysis-operation exclusion. Returns",
              " * undefined when no block should be sent. Composed here (the humanize",
              " * module's declared consumer) so the shared prompt builder stays",
              " * feature-agnostic.",
              " */",
              "function humanizeBlockFor(",
              "  settings: Awaited<ReturnType<typeof getSettings>>,",
              "  operation: RewriteOperation,",
              "): string | undefined {",
              "  if (!settings.enableHumanize || ANALYSIS_OPERATIONS.has(operation)) {",
              "    return undefined;",
              "  }",
              "  return buildHumanizePromptBlock();",
              "}",
              "",
              "",
            ].join("\n"),
            to: "",
          },
          {
            from: [
              "  const prompt =",
              '    operation === "custom"',
              "      ? buildRewritePrompt({",
              "          operation,",
              "          customInstruction,",
              "          humanizeBlock: humanizeBlockFor(settings, operation),",
              "        })",
              "      : buildRewritePrompt({",
              "          operation,",
              "          humanizeBlock: humanizeBlockFor(settings, operation),",
              "        });",
            ].join("\n"),
            to: [
              "  const prompt =",
              '    operation === "custom"',
              "      ? buildRewritePrompt({ operation, customInstruction })",
              "      : buildRewritePrompt({ operation });",
            ].join("\n"),
          },
          {
            from: "  return maybeHumanize(parseRewriteResponse(data.raw), settings, ANALYSIS_OPERATIONS.has(operation));",
            to: "  return parseRewriteResponse(data.raw);",
          },
          {
            from: [
              "  const prompt = buildTonePrompt({",
              "    tone,",
              "    humanizeBlock: settings.enableHumanize ? buildHumanizePromptBlock() : undefined,",
              "  });",
            ].join("\n"),
            to: "  const prompt = buildTonePrompt({ tone });",
          },
          {
            from: "  return maybeHumanize(parseRewriteResponse(data.raw), settings, false);",
            to: "  return parseRewriteResponse(data.raw);",
          },
        ],
      },
      // NOTE (v1.11.1 refactor): shared/prompts.ts is no longer a declared
      // consumer. Dependency inversion moved the humanize prompt block's
      // composition into the caller (background/rewrite.ts): the prompt
      // builder now accepts an optional pre-rendered `humanizeBlock` string
      // and has zero knowledge of the module. Removing the humanize module
      // requires no prompts.ts edits at all — the boundary is clean.
      {
        file: "extension/src/shared/types.ts",
        edits: [
          {
            from: [
              "/**",
              " * Natural-cadence humanizer strength (owned by the settings vocabulary;",
              " * consumed by the humanize module — see docs/HUMANIZE-PLAN.md).",
              " */",
              'export type HumanizeStrength = "light" | "balanced" | "strong";',
              "",
              "export const HUMANIZE_STRENGTHS: ReadonlySet<string> = new Set([",
              '  "light",',
              '  "balanced",',
              '  "strong",',
              "]);",
              "",
              "",
            ].join("\n"),
            to: "",
          },
          {
            from: [
              "  // Natural-cadence humanizer — offline post-processing of every",
              "  // rewrite/tone result (v1.10.2). See docs/HUMANIZE-PLAN.md.",
              "  enableHumanize: boolean;",
              "  humanizeStrength: HumanizeStrength;",
            ].join("\n"),
            to: "",
          },
          {
            from: [
              "  enableHumanize: true,",
              '  humanizeStrength: "balanced",',
            ].join("\n"),
            to: "",
          },
        ],
      },
      {
        file: "extension/src/shared/storage.ts",
        edits: [
          {
            from: "  HUMANIZE_STRENGTHS,\n",
            to: "",
          },
          {
            from: '      case "enableHumanize":\n',
            to: "",
          },
          {
            from: [
              '      case "humanizeStrength":',
              "        if (typeof v === \"string\" && HUMANIZE_STRENGTHS.has(v)) {",
              '          out.humanizeStrength = v as ExtensionSettings["humanizeStrength"];',
              "        }",
              "        break;",
          ].join("\n"),
            to: "",
          },
        ],
      },
      {
        file: "extension/options.html",
        edits: [
          {
            from: '      <label class="row"><input type="checkbox" id="enableHumanize" /> Natural-cadence rewrites (varied rhythm, plain wording, no boilerplate)</label>\n',
            to: "",
          },
          {
            from: [
              "      <label>Natural-cadence strength",
              '        <select id="humanizeStrength">',
              '          <option value="light">Light — gentle touch, fewest edits</option>',
              '          <option value="balanced">Balanced</option>',
              '          <option value="strong">Strong — most natural rhythm</option>',
              "        </select>",
              "      </label>",
            ].join("\n"),
            to: "",
          },
        ],
      },
      {
        file: "extension/src/options/index.ts",
        edits: [
          {
            from: [
              '  setCheck("enableHumanize", s.enableHumanize);',
              '  setValue("humanizeStrength", s.humanizeStrength);',
            ].join("\n"),
            to: "",
          },
          {
            from: [
              '    enableHumanize: readBool("enableHumanize"),',
              '    humanizeStrength: readStr("humanizeStrength") as ExtensionSettings["humanizeStrength"],',
            ].join("\n"),
            to: "",
          },
        ],
      },
      {
        file: "extension/src/docs/index.ts",
        edits: [
          {
            from: 'import { humanizeText, seedForText } from "../humanize";\n',
            to: "",
          },
          {
            from: [
              "  const result = humanizeText(scope.text, {",
              "    strength: settings.humanizeStrength,",
              "    seed: seedForText(scope.text),",
              '    formal: settings.formality === "formal",',
              "  });",
            ].join("\n"),
            to: [
              "  // removal probe: humanize module removed — text passes through",
              "  // unmodified (same contract as rewrite.ts's maybeHumanize excision).",
              "  const result = { text: scope.text, changes: [] };",
            ].join("\n"),
          },
          {
            from: "      explanation: `Natural-cadence pass (${settings.humanizeStrength}) — offline and deterministic. Review before applying.`,",
            to: '      explanation: "Natural-cadence pass — offline and deterministic. Review before applying.",',
          },
          {
            from: [
              '  ($("humanizeStrength") as HTMLSelectElement | null)?.addEventListener("change", async (e) => {',
              "    const v = (e.target as HTMLSelectElement).value;",
              '    settings = await saveSettings({ humanizeStrength: v as ExtensionSettings["humanizeStrength"] });',
              '    toast("Humanizer strength saved");',
              "  });",
              "",
            ].join("\n"),
            to: "",
          },
          {
            from: '  ($("humanizeStrength") as HTMLSelectElement).value = settings.humanizeStrength;\n',
            to: "",
          },
        ],
      },
    ],
  },
  {
    key: "docs",
    description:
      "Docs workspace + portable formats (added v1.11.0; consolidated " +
      "into ONE module directory by the v1.11.1 refactor) — " +
      "extension/src/docs owns docs-store.ts (CRUD + version history), " +
      "docs-html.ts (sanitizer, text/markdown/html/docx exporters), " +
      "signal.ts (AI-likeness), index.ts (app surface) + docs.css",
    module: "extension/src/docs",
    test: "tests/docs-store.test.ts",
    extraTests: ["tests/docs-html.test.ts", "tests/docs-signal.test.ts"],
    // Feature-owned surface beyond the module directory: the docs page
    // entry itself (must vanish with the feature; NOT excised — it IS
    // the feature).
    extraFiles: ["extension/docs.html"],
    stalePattern:
      "sanitizeDocHtml|docHtmlToText|docHtmlToMarkdown|wrapStandaloneHtml|buildDocx|parseDocBlocks|markdownToDocHtml|computeAiLikeness|docs-html|docs-store|docs\\.html|listVersions|snapshotDoc|restoreVersion|importDoc\\(|makeDocId|docs:last",
    note:
      "everything under extension/src/docs is feature-owned and deleted " +
      "with the module; the popup entry + vite input are excised via the " +
      "declared consumers below. The plan doc (docs/DOCS-PLAN.md) " +
      "intentionally survives the removal.",
    consumers: [
      {
        file: "extension/vite.config.ts",
        edits: [
          {
            from: '          docs: resolve(import.meta.dirname, "docs.html"),\n',
            to: "",
          },
        ],
      },
      {
        file: "extension/popup.html",
        edits: [
          {
            from: '      <button id="docsBtn" class="btn primary">Open Docs — write &amp; edit documents</button>\n',
            to: "",
          },
        ],
      },
      {
        file: "extension/src/popup/index.ts",
        edits: [
          {
            from: [
              '  ($("docsBtn") as HTMLElement).addEventListener("click", () => {',
              '    chrome.tabs.create({ url: chrome.runtime.getURL("docs.html") });',
              "    window.close();",
              "  });",
              "",
            ].join("\n"),
            to: "",
          },
        ],
      },
    ],
  },
];

function run(cmd, cwd) {
  return execSync(cmd, { cwd, stdio: "pipe", encoding: "utf8" });
}

function editFile(absPath, edits) {
  let s = fs.readFileSync(absPath, "utf8");
  for (const e of edits) {
    if (!s.includes(e.from)) {
      throw new Error(`${path.relative(REPO, absPath)}: expected snippet not found:\n${e.from}`);
    }
    s = s.replace(e.from, e.to);
  }
  fs.writeFileSync(absPath, s);
}

function linkNodeModules(worktree) {
  // Reuse the main checkout's installed dependencies so the probe takes
  // seconds, not minutes. Falls back to a real install if absent.
  for (const rel of ["node_modules", "extension/node_modules"]) {
    const src = path.join(REPO, rel);
    const dst = path.join(worktree, rel);
    if (fs.existsSync(src)) fs.symlinkSync(src, dst);
  }
}

async function probeModule(mod, results) {
  const step = (name, ok, detail = "") => {
    results.push({ name: `${mod.key}: ${name}`, ok, detail });
    console.log(`${ok ? "PASS" : "FAIL"}  ${mod.key}: ${name}${detail ? ` — ${detail}` : ""}`);
  };

  const wt = fs.mkdtempSync(path.join(os.tmpdir(), `lwa-removal-probe-${mod.key}-`));
  let failed = false;
  try {
    run(`git worktree add --detach "${wt}" HEAD`, REPO);
    step("disposable worktree created", true, wt);

    // 1. Delete the module and its module-owned tests. A module may be
    // declared as a file or (since the v1.11.1 architecture refactor) a
    // directory, so removal is always recursive.
    fs.rmSync(path.join(wt, mod.module), { recursive: true, force: true });
    fs.rmSync(path.join(wt, mod.test), { recursive: true, force: true });
    for (const extra of mod.extraModules ?? []) {
      fs.rmSync(path.join(wt, extra), { recursive: true, force: true });
    }
    for (const extra of mod.extraTests ?? []) {
      fs.rmSync(path.join(wt, extra));
    }
    for (const extra of mod.extraFiles ?? []) {
      fs.rmSync(path.join(wt, extra), { recursive: true, force: true });
    }
    step(
      "module + module-owned tests deleted",
      true,
      [mod.module, mod.test, ...(mod.extraModules ?? []), ...(mod.extraTests ?? [])].join(", "),
    );

    // 2. Excise references — declared consumers ONLY.
    for (const c of mod.consumers) {
      editFile(path.join(wt, c.file), c.edits);
    }
    step("declared consumers excised", true, mod.consumers.map((c) => c.file).join(", "));

    // 3. Prove the rest still builds, typechecks, and passes.
    linkNodeModules(wt);
    try {
      run("npm run typecheck", wt);
      step("typecheck (without module)", true);
    } catch (e) {
      step("typecheck (without module)", false, String(e.stderr || e.stdout || e.message).slice(0, 400));
      failed = true;
    }
    try {
      run("npm run build:extension", wt);
      step("production build (without module)", true);
    } catch (e) {
      step("production build (without module)", false, String(e.stderr || e.stdout || e.message).slice(0, 400));
      failed = true;
    }
    try {
      const out = run("npx vitest run 2>&1", wt);
      const m = out.match(/Tests\s+(\d+) passed/);
      step("remaining unit suite (without module)", true, m ? `${m[1]} tests passed` : "");
    } catch (e) {
      step("remaining unit suite (without module)", false, String(e.stderr || e.stdout || e.message).slice(0, 400));
      failed = true;
    }

    // 4. Honest stale-reference scan.
    let stale = [];
    try {
      const out = run(`rg -l "${mod.stalePattern}" extension/src`, wt);
      stale = out.split("\n").filter(Boolean);
    } catch {
      // rg exits non-zero when there are no matches — that's the good case.
    }
    step(
      "stale-reference scan",
      stale.length === 0,
      stale.length ? `unexpected references in: ${stale.join(", ")}` : "no code references remain",
    );
    if (stale.length) failed = true;

    console.log(`\nNote (${mod.key}): ${mod.note}\n`);
  } catch (e) {
    failed = true;
    console.error(`PROBE ERROR (${mod.key}):`, String(e.stderr || e.stdout || e.message).slice(0, 800));
  } finally {
    try {
      run(`git worktree remove --force "${wt}"`, REPO);
      console.log(`worktree removed: ${wt}`);
    } catch {
      console.error(`WARNING: could not remove worktree ${wt} — remove manually`);
    }
  }
  return failed;
}

async function main() {
  const results = [];
  let anyFailed = false;
  for (const mod of MODULES) {
    console.log(`\n=== Removal probe: ${mod.key} — ${mod.description} ===`);
    const failed = await probeModule(mod, results);
    anyFailed = anyFailed || failed;
  }

  const passed = results.filter((r) => r.ok).length;
  console.log(
    `\nRemoval probe: ${passed}/${results.length} checks passed across ${MODULES.length} modules — ${anyFailed ? "REGRESSION" : "all modules are removal-safe"}`,
  );
  process.exit(anyFailed ? 1 : 0);
}

main();
