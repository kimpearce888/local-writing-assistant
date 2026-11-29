#!/usr/bin/env node
/**
 * GAADS dependency audit — executable enforcement of DEPENDENCY_RULES.md.
 *
 * GAADS architecture-enforcement §2/§8 and recursive-feature-independence
 * §11.3: "dependency-boundary tests" and "add dependency-direction,
 * visibility, cycle, ownership, and contract checks to CI". Documentation
 * explains intent; this script catches drift.
 *
 * Rules (IDs match the audit record docs/GAADS-CONFORMANCE-AUDIT.md):
 *
 *   R1  foundation → module forbidden
 *       A file under src/shared/ must never import a removable module
 *       (docs, humanize, local-check, snippets). GAADS §5: the shared
 *       foundation must not depend on feature-specific concepts.
 *
 *   R2  cross-module private access forbidden
 *       Only the module's own files may import its internals. Everyone
 *       else imports the module's public contract (the directory index).
 *       `../humanize` is the contract; `../humanize/natural-cadence` is
 *       private.
 *
 *   R3  surface → surface forbidden
 *       Surfaces (background, content, sidepanel, popup, options) talk
 *       through the background's message handlers or shared contracts,
 *       never each other's internals.
 *
 *   R4  the shared foundation is genuinely shared
 *       Every file in src/shared/ must be consumed by ≥ 2 distinct
 *       top-level directories. A single-consumer file parked in shared/
 *       is the exact anti-pattern the v1.11.1 GAADS refactor eliminated;
 *       this check stops it from creeping back.
 *
 *   R5  module import sites are declared in the removal probe
 *       Every file that imports a removable module must appear in that
 *       module's `consumers` table in scripts/removal-probe.cjs. The
 *       probe fails if removal ever needs edits OUTSIDE the declared
 *       tables — so an undeclared import site IS an independence
 *       regression, caught here at import time rather than at probe time.
 *
 *   R6  the module dependency graph is acyclic
 *       Cross-module imports (contract-level, from R2-legal edges) form
 *       a DAG. Cycles are rejected with the cycle path.
 *
 * Exit code 0 = all rules pass, 1 = violations found (fail fast, naming
 * the source file, the forbidden target, the violated rule, and remedy).
 *
 * Run: npm run audit:deps   (CI: Extension job + architecture job)
 */

const fs = require("node:fs");
const path = require("node:path");

const REPO = path.resolve(__dirname, "..");
const SRC = path.join(REPO, "extension", "src");
const PROBE = path.join(REPO, "scripts", "removal-probe.cjs");

const SURFACES = ["background", "content", "sidepanel", "popup", "options"];

// ---------- load the removal probe's declared consumer tables ----------
function loadProbeConsumers() {
  const src = fs.readFileSync(PROBE, "utf8");
  const keyRe = /key:\s*"([^"]+)"/g;
  const fileRe = /file:\s*"([^"]+)"/g;
  const keys = [];
  let m;
  while ((m = keyRe.exec(src)) !== null) {
    keys.push({ key: m[1], index: m.index });
  }
  const consumers = {};
  for (let i = 0; i < keys.length; i++) {
    const start = keys[i].index;
    const end = i + 1 < keys.length ? keys[i + 1].index : src.length;
    const slice = src.slice(start, end);
    consumers[keys[i].key] = [];
    let f;
    const fre = new RegExp(fileRe.source, "g");
    while ((f = fre.exec(slice)) !== null) {
      consumers[keys[i].key].push(path.normalize(f[1]));
    }
  }
  return consumers;
}

// ---------- walk the source tree ----------
function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (entry.name.endsWith(".ts")) out.push(p);
  }
  return out;
}

// ---------- classification ----------
const MODULE_KEYS = ["docs", "humanize", "local-check", "snippets"];

function classify(absPath) {
  const rel = path.relative(SRC, absPath);
  const top = rel.split(path.sep)[0];
  if (top === "shared") return { role: "foundation", id: top, rel };
  if (MODULE_KEYS.includes(top)) return { role: "module", id: top, rel };
  if (SURFACES.includes(top)) return { role: "surface", id: top, rel };
  return { role: "host", id: top, rel };
}

function isModuleEntry(absPath, moduleKey) {
  return (
    path.relative(absPath, path.join(SRC, moduleKey, "index.ts")) === ""
  );
}

// TypeScript resolution for extension-less specifiers: `../humanize` may
// mean `src/humanize/index.ts` (contract import) while `../humanize/x`
// means `src/humanize/x.ts` (private file). Canonicalize to the actual file.
function resolveTs(abs) {
  if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) {
    const idx = path.join(abs, "index.ts");
    if (fs.existsSync(idx)) return idx;
    return abs; // directory without index — leave as-is (will not match files)
  }
  if (fs.existsSync(abs + ".ts")) return abs + ".ts";
  return abs;
}

// ---------- import extraction ----------
function extractImports(absPath, text) {
  const specs = [];
  const fromRe = /from\s*"([^"]+)"/g;
  let m;
  while ((m = fromRe.exec(text)) !== null) {
    specs.push({ spec: m[1], line: text.slice(0, m.index).split("\n").length });
  }
  const sideEffectRe = /^\s*import\s*"([^"]+)"/gm;
  while ((m = sideEffectRe.exec(text)) !== null) {
    specs.push({ spec: m[1], line: text.slice(0, m.index).split("\n").length });
  }
  return specs
    .map((s) => ({
      ...s,
      abs: resolveTs(path.resolve(path.dirname(absPath), s.spec)),
    }))
    .filter((s) => s.abs.startsWith(SRC + path.sep));
}

// ---------- main ----------
function main() {
  const probeConsumers = loadProbeConsumers();
  const files = walk(SRC);

  /** @type {{rule:string,file:string,line:number,detail:string}[]} */
  const violations = [];
  const fail = (rule, file, line, detail) =>
    violations.push({ rule, file: path.relative(REPO, file), line, detail });

  // Per-module import-site ledger (for R5/R6) and shared-file consumers (R4).
  const moduleImporters = Object.fromEntries(
    MODULE_KEYS.map((k) => [k, new Map()]), // importer absPath -> first line
  );
  const sharedConsumers = {}; // shared file absPath -> Set of top-level dirs
  const moduleEdges = []; // {from, to}

  for (const file of files) {
    const srcRole = classify(file);
    const text = fs.readFileSync(file, "utf8");
    const imports = extractImports(file, text);

    for (const imp of imports) {
      const tgt = classify(imp.abs);

      // Track ledgers regardless of rule outcomes.
      if (tgt.role === "module" && srcRole.role !== "module") {
        const ledger = moduleImporters[tgt.id];
        if (!ledger.has(file)) ledger.set(file, imp.line);
      }
      if (tgt.role === "module" && srcRole.role === "module" && srcRole.id !== tgt.id) {
        // legal (R2-checked) cross-module contract edge
        if (isModuleEntry(imp.abs, tgt.id)) moduleEdges.push({ from: srcRole.id, to: tgt.id });
      }
      if (tgt.role === "foundation" && srcRole.role !== "foundation") {
        (sharedConsumers[imp.abs] ??= new Set()).add(srcRole.id);
      }

      // R1: foundation → module
      if (srcRole.role === "foundation" && tgt.role === "module") {
        fail(
          "R1",
          file,
          imp.line,
          `foundation imports module "${tgt.id}" ("${imp.spec}") — the shared ` +
            `foundation must not depend on feature-specific concepts (GAADS §5). ` +
            `Remedy: move the dependency to the consuming surface, or invert it ` +
            `(see the humanize prompt-block inversion in DEPENDENCY_RULES.md).`,
        );
      }

      // R2: private access into another module
      if (
        tgt.role === "module" &&
        !(srcRole.role === "module" && srcRole.id === tgt.id) &&
        !isModuleEntry(imp.abs, tgt.id)
      ) {
        fail(
          "R2",
          file,
          imp.line,
          `private access into module "${tgt.id}" ("${imp.spec}") — consumers may ` +
            `import only the module contract ("../${tgt.id}"). Remedy: export the ` +
            `needed symbol from ${tgt.id}/index.ts or drop the import.`,
        );
      }

      // R3: surface → surface
      if (srcRole.role === "surface" && tgt.role === "surface" && srcRole.id !== tgt.id) {
        fail(
          "R3",
          file,
          imp.line,
          `surface "${srcRole.id}" imports surface "${tgt.id}" ("${imp.spec}") — ` +
            `surfaces talk through the background's message handlers or shared ` +
            `contracts. Remedy: route via a background message or shared contract.`,
        );
      }
    }
  }

  // R4: shared foundation genuinely shared (≥ 2 distinct consumer dirs)
  for (const dirEntry of fs.readdirSync(path.join(SRC, "shared"))) {
    if (!dirEntry.endsWith(".ts")) continue;
    const abs = path.join(SRC, "shared", dirEntry);
    const dirs = sharedConsumers[abs];
    const n = dirs ? dirs.size : 0;
    if (n < 2) {
      fail(
        "R4",
        abs,
        1,
        `single-consumer foundation file (${n} consumer ${n === 1 ? "directory" : "directories"}${dirs ? ": " + [...dirs].join(", ") : " — none"}) — ` +
          `feature code parked in shared/ is the v1.11.1 anti-pattern. Remedy: ` +
          `move it into its owning module or surface.`,
      );
    }
  }

  // R5: module import sites must be declared in the removal probe
  for (const key of MODULE_KEYS) {
    const declared = new Set(probeConsumers[key] ?? []);
    for (const [importer, line] of moduleImporters[key]) {
      const rel = path.relative(REPO, importer);
      if (!declared.has(rel)) {
        fail(
          "R5",
          importer,
          line,
          `import site of module "${key}" is not declared in ` +
            `scripts/removal-probe.cjs consumers[${key}] — the removal probe ` +
            `would need an UNDECLARED edit to excise this import, which is an ` +
            `independence regression. Remedy: add this file to consumers[${key}] ` +
            `with the minimal excision, or remove the import.`,
        );
      }
    }
  }

  // R6: module graph acyclic
  const adj = Object.fromEntries(MODULE_KEYS.map((k) => [k, []]));
  for (const e of moduleEdges) adj[e.from]?.push(e.to);
  const color = Object.fromEntries(MODULE_KEYS.map((k) => [k, 0]));
  const stack = [];
  let cycle = null;
  const dfs = (u) => {
    color[u] = 1;
    stack.push(u);
    for (const v of adj[u]) {
      if (color[v] === 1) {
        cycle = [...stack.slice(stack.indexOf(v)), v];
        return;
      }
      if (color[v] === 0) dfs(v);
      if (cycle) return;
    }
    stack.pop();
    color[u] = 2;
  };
  for (const k of MODULE_KEYS) {
    if (color[k] === 0) dfs(k);
    if (cycle) break;
  }
  if (cycle) {
    fail(
      "R6",
      PROBE,
      1,
      `module dependency cycle: ${cycle.join(" → ")} — break it by inverting ` +
        `the dependency (see the humanize prompt-block inversion) or by ` +
        `extracting the shared concept to the foundation.`,
    );
  }

  // ---------- report ----------
  const byRule = {};
  for (const v of violations) (byRule[v.rule] ??= []).push(v);

  console.log("GAADS dependency audit — DEPENDENCY_RULES.md as executable checks");
  console.log(
    `scanned ${files.length} TypeScript files under extension/src ` +
      `(${MODULE_KEYS.length} removable modules, ${SURFACES.length} surfaces, shared foundation)`,
  );
  console.log(
    `removal-probe consumer tables: ` +
      MODULE_KEYS.map((k) => `${k}=${(probeConsumers[k] ?? []).length} declared`).join(", "),
  );

  if (violations.length === 0) {
    console.log("");
    console.log(
      "R1 foundation→module: PASS · R2 private access: PASS · R3 surface→surface: PASS",
    );
    console.log(
      "R4 genuinely-shared foundation: PASS · R5 probe-declared import sites: PASS",
    );
    console.log(
      `R6 module DAG: PASS (${moduleEdges.length} contract edges: ` +
        moduleEdges.map((e) => `${e.from}→${e.to}`).join(", ") || "none" +
        ")",
    );
    console.log("");
    console.log("[PASS] All 6 dependency rules hold.");
    return;
  }

  for (const rule of Object.keys(byRule).sort()) {
    console.log("");
    console.log(`[${rule}] ${byRule[rule].length} violation(s):`);
    for (const v of byRule[rule]) {
      console.log(`  ${v.file}:${v.line}`);
      console.log(`    ${v.detail}`);
    }
  }
  console.log("");
  console.log(`[FAIL] ${violations.length} dependency violation(s) — see rules above.`);
  process.exit(1);
}

main();
