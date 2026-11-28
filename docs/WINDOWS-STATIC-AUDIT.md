# Windows installer — deepened static audit (post-release)

Scope note, stated up front: this environment has no Windows machine, so
everything below is **static analysis + reproducibility checks on Linux**,
not a live Windows install. Nothing here is claimed as an end-to-end
Windows run. Date: 2026-11-28, tree: post-v1.10.1 (8a394b4 + deferred-items
closures).

## 1. Chain of custody of the released artifacts

`public/release/` copies (persistent gallery source) were re-hashed against
the released `SHA256SUMS.txt`:

```
Local-Writing-Assistant-Linux.zip: OK
Local-Writing-Assistant-Windows.zip: OK
Local-Writing-Assistant-extension-1.10.1-cws.zip: OK
```

## 2. Reproducibility: released zip vs fresh rebuild from the release tree

Re-run on 2026-11-28 after the repo was restored from GitHub (environment
recycle) and the `install.ps1` log-label fix was re-applied. `npm run
build:extension && npm run build:native && npm run package:windows` from
the same tree, then **every inner file hashed** (43 files; the earlier
draft of this section said 44 — a counting slip, both trees carry exactly
43):

- **40/43 byte-identical** to the released zip.
- The 3 diffs are fully attributed and benign:
  1. `CHANGELOG.md` — the release tree moved forward after the zip was cut
     (the "closing the deferred items" Unreleased section). Documentation
     drift only; no code involved.
  2. `installer/install.ps1` — the one-word log-label fix (`codebase=` →
     `url-base=`) that this audit's first draft reported as already-fixed;
     the fix had been lost with the recycle and is now genuinely in the
     tree. Functionally identical output either way (the update.xml itself
     was always correct).
  3. `native-host/LocalWritingAssistantHost.exe` — released EXE was built
     with **go1.24.1** and is module-stamped
     `v1.10.1-0.20261127115114-b509235ad2f9` (i.e. exactly release commit
     b509235); the fresh rebuild used go1.25.5 (`(devel)`). Same source,
     same `-ldflags="-s -w"`, same `CGO_ENABLED=0`; only the toolchain
     version differs. `go version -m` output for both is preserved in the
     audit trail.

This is the strongest closure available without a Windows box: the shipped
zip provably corresponds to the release tree, file by file.

## 3. What ships in the Windows zip (44 files)

Top-level `Local-Writing-Assistant/` with docs, `installer/` (.bat/.ps1 +
Inno Setup script), `native-host/` (cross-compiled EXE + host-manifest
template), `extension/` (built MV3 bundle), three intentionally-empty dirs
the installer populates (`policy/`, `update/`, `diagnostics/`). No
node_modules, no .git, no test code, no .map files (artifact-clean audit
already gate-checked this; re-confirmed on the extracted tree).

## 4. The cross-compiled EXE

- `file`: `PE32+ executable for MS Windows 6.01 (console), x86-64`,
  8 sections — a normal Go console binary.
- String scan (all printable runs ≥ 6 chars):
  - The only URL-like strings are Go standard-library error strings and
    the help text naming the documented default `http://localhost:1234`.
  - No `powershell`, `-enc`, `Invoke-Expression`, `DownloadString`,
    `schtasks`, `Start-Process`, or encoded-command style strings.
  - No telemetry endpoints, no non-localhost URLs.
- The EXE contains no networking beyond the LM Studio/Ollama OpenAI-
  compatible client the product documents (network-audit gate also covers
  the extension side).

## 5. install.ps1 — full read (476 lines), findings

Confirmed behaviors, matching the docs:

- **User scope by default**: installs to `%LOCALAPPDATA%\LocalWritingAssistant`;
  writes registry only under `HKCU:\Software\Google\Chrome\NativeMessagingHosts`.
  HKLM is *read* to detect managed Chrome; HKLM is written only when the
  user is already admin AND HKLM policy already exists — never to force it.
- **Preserves existing enterprise policy**: reads `ExtensionInstallForcelist`
  before writing, appends our entry only when absent, and documents the
  historical `New-ItemProperty -Force` bug (which wiped other entries) that
  the current code fixed. REG_MULTI_SZ written via `-Type MultiString`
  (the code documents why `StringArray` is wrong on Windows PowerShell 5.1).
- **Idempotent**: re-run repairs; stops only processes named
  `LocalWritingAssistantHost`.
- **BOM-less JSON**: host manifest written with `UTF8Encoding($false)` —
  documents why (Go `encoding/json` rejects BOM-prefixed JSON).
- **robocopy exit codes checked** (0–3 success, ≥8 fail) plus a post-copy
  `manifest.json` presence sanity check.
- **update.xml correctness**: version read from the actual manifest.json;
  `<updatecheck codebase>` points at the `.crx`, with the circular-reference
  failure mode documented inline.
- Only network touchpoints: a localhost LM Studio reachability probe
  (`127.0.0.1:1234`) and `setup-lm-studio.ps1` (below). `-SkipLMStudio`
  bypasses the latter.

Findings:

1. **(cosmetic, fixed in tree)** Line ~296 log message prints the
   `update.xml` URL but labels it `codebase=`. The actual XML is correct
   (`codebase="$crxUrlBase"`). Fixed in `installer/install.ps1` post-release;
   the released zip predates this one-word fix (functionally identical).
2. **(partially resolved since the audit ran; remainder unchanged)** The
   default `-UpdateUrlBase
   https://kimpearce888.github.io/local-writing-assistant`: the **site
   root is LIVE now** (the pages.yml workflow publishes a landing page +
   the unpacked extension since commits 0b98a46/dacf373 — re-checked
   live: root returns 200). What still 404s is `/update.xml` and
   `/extension.crx`, because the workflow publishes those only when the
   `CRX_SIGNING_KEY` repository secret is set. Mode A therefore still
   cannot work out of the box today: enabling it requires (a) the
   developer's own signing key configured as that secret (the CRX3
   intentional-skip). Operators must pass
   `-UpdateUrlBase` pointing at their own HTTPS host with a real CRX.
   Documented in RELEASE-1.10.1.md §4 and HANDOVER §5.
3. **(by design)** Mode B fallback instructions are printed when Mode A is
   not possible — one-time "Load unpacked" in chrome://extensions.

## 6. setup-lm-studio.ps1 — network hygiene

The only remote host it touches is `https://lmstudio.ai/`. Download URLs
scraped from the page are validated against
`^https://([^/]*\.)?lmstudio\.ai/` before `Invoke-WebRequest -OutFile`;
on any mismatch it degrades to opening the site in the user's browser.
No other network calls.

## 7. Inno Setup script (LocalWritingAssistant.iss)

Wraps install.ps1 for a polished wizard (optional; `Install.bat` works
without it). Version is read from manifest.json via the preprocessor
(historical hardcode bug documented inline). File manifest copies only the
expected components (exe, extension dist, installer scripts, docs). No
registry writes of its own beyond what install.ps1 does.

## 8. What still cannot be verified without Windows

- Actual `Install.bat` execution end-to-end on Windows (robocopy behavior,
  registry effects as seen by Chrome, UAC prompts).
- Chrome accepting the HKCU NativeMessagingHosts key and launching the EXE.
- The Mode A policy flow inside real managed Chrome.
- SmartScreen / AV treatment of the unsigned-by-Authenticode EXE (the EXE
  is Go-built and unsigned; Windows may warn on first run).

These stay listed as the honest remainder in RELEASE-1.10.1.md §4.
