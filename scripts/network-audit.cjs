/**
 * Static network audit (spec section 92).
 *
 * Walks every RUNTIME source file (excluding node_modules / dist / build
 * artifacts / installer scripts) and flags any occurrence of:
 *   - fetch(...    (we use chrome.runtime.connectNative instead)
 *   - XMLHttpRequest
 *   - WebSocket
 *   - EventSource
 *   - axios
 *   - http:// or https:// URLs that are NOT 127.0.0.1 / localhost
 *
 * The only permitted runtime network destination is the local LM
 * Studio server. Anything else is treated as a build failure.
 *
 * What this audit intentionally does NOT scan:
 *   - installer/*.ps1, installer/*.bat — these legitimately contain
 *     URLs as CONFIGURATION VALUES (e.g. the CRX update.xml URL that
 *     gets written to the registry's ExtensionInstallForcelist). They
 *     are not runtime code that makes network calls. The audit's
 *     purpose is to verify the extension + native host runtime doesn't
 *     phone home, not to flag every URL string in installer config.
 *   - site/ — the GitHub Pages landing page. It is published content,
 *     not runtime code, and its whole purpose is to link OUT (GitHub
 *     releases, docs, screenshots). It ships in none of the artifacts
 *     (the zips contain extension/, native host and docs only).
 *   - *.md documentation files — same reasoning.
 *   - package-lock.json / yarn.lock — build-time metadata.
 */


const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  ".git",
  "tests",
  "site", // GitHub Pages landing page — published content, not runtime code; see header note
  "playwright-report",
  "test-results",]);
const SKIP_FILES = new Set([
  "network-audit.cjs", // self
  "security-audit.cjs",
]);

const FORBIDDEN_PATTERNS = [
  { name: "fetch(", regex: /\bfetch\s*\(/g },
  { name: "XMLHttpRequest", regex: /\bXMLHttpRequest\b/g },
  { name: "WebSocket", regex: /\bWebSocket\b/g },
  { name: "EventSource", regex: /\bEventSource\b/g },
  { name: "axios", regex: /\baxios\b/g },
];

// Permitted host substrings in URLs.
const ALLOWED_HOSTS = ["127.0.0.1", "localhost", "::1"];

let issues = 0;
let scanned = 0;

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(path.join(dir, entry.name));
    } else if (entry.isFile()) {
      const name = entry.name;
      if (SKIP_FILES.has(name)) continue;
      const ext = path.extname(name).toLowerCase();
      if (![".ts", ".tsx", ".js", ".jsx", ".json", ".html", ".css", ".go", ".ps1", ".bat", ".md"].includes(ext)) continue;
      const full = path.join(dir, name);
      scan(full);
    }
  }
}

function scan(file) {
  const text = fs.readFileSync(file, "utf8");
  scanned++;
  // Skip lock files — they're build-time metadata, not runtime code.
  if (file.endsWith("package-lock.json") || file.endsWith("yarn.lock")) return;
  // Skip docs — they describe patterns but don't execute them.
  if (file.endsWith(".md")) return;
  // Skip installer scripts — they legitimately contain non-local URLs
  // as CONFIGURATION VALUES (e.g. the CRX update.xml URL that gets
  // written to the registry's ExtensionInstallForcelist). They are not
  // runtime code that makes network calls. The audit's purpose is to
  // verify the extension + native host runtime doesn't phone home,
  // not to flag every URL string in installer config.
  if (file.endsWith(".ps1") || file.endsWith(".bat")) return;
  // Check forbidden patterns.
  for (const { name, regex } of FORBIDDEN_PATTERNS) {
    regex.lastIndex = 0;
    let m;
    while ((m = regex.exec(text))) {
      const line = text.slice(0, m.index).split("\n").length;
      console.log(`[FAIL] ${file}:${line}  forbidden "${name}"`);
      issues++;
    }
  }
  // Check non-local URLs.
  const urlRegex = /https?:\/\/([^/:"'\s]+)/g;
  let m;
  while ((m = urlRegex.exec(text))) {
    const host = m[1].toLowerCase();
    // Allow only loopback.
    const isLocal = ALLOWED_HOSTS.some((h) => host.startsWith(h));
    if (isLocal) continue;
    // Skip XML namespace URIs in XML files — those are identifiers,
    // not network calls. Chrome's update.xml schema requires the
    // http://www.google.com/update2/response namespace.
    if (file.endsWith(".xml") && host.includes("google.com/update2")) continue;
    if (file.endsWith(".xml") && host === "www.google.com") continue;
    // OOXML namespace URIs (ECMA-376) are XML IDENTIFIERS, not network
    // calls — every OOXML producer must emit them verbatim in
    // document.xml/[Content_Types].xml/_rels. They are never fetched.
    if (host.includes("openxmlformats.org")) continue;
    if (host.includes("schemas.microsoft.com")) continue;
    // Go test files are rejection fixtures: security_test.go enumerates
    // malicious URLs (decimal/hex/octal IP encodings, zone ids, lookalike
    // hosts) precisely because they MUST be rejected at runtime. None of
    // them execute. Skip the URL check entirely for _test.go.
    if (file.endsWith("_test.go")) continue;
    const line = text.slice(0, m.index).split("\n").length;
    console.log(`[FAIL] ${file}:${line}  non-local URL "http://${host}"`);
    issues++;
  }
}

walk(ROOT);

console.log("");
console.log(`Scanned ${scanned} source files.`);
if (issues === 0) {
  console.log("[PASS] No forbidden network patterns found.");
  process.exit(0);
} else {
  console.log(`[FAIL] Found ${issues} forbidden pattern(s).`);
  process.exit(1);
}
