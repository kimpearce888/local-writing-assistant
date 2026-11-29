/**
 * Options page. Loads and saves all ExtensionSettings, manages the
 * custom dictionary, site exclusions, diagnostics, and settings
 * backup/restore.
 */

import {
  DEFAULT_SETTINGS,
  ExtensionSettings,
} from "../shared/types";
import {
  addSiteExclusion,
  addSnippet,
  addWordToDictionary,
  clearDictionary,
  clearDiagnostics,
  clearSnippets,
  getDiagnostics,
  getDictionary,
  getSettings,
  getSiteExclusions,
  getSnippets,
  removeSiteExclusion,
  removeSnippet,
  removeWordFromDictionary,
  resetSettings,
  saveSettings,
  setDictionary,
  takePendingSnippet,
  validateSettings,
} from "../shared/storage";

const $ = (id: string) => document.getElementById(id) as HTMLElement | null;

async function loadSettingsToUI(): Promise<void> {
  const s = await getSettings();
  setCheck("enabled", s.enabled);
  setCheck("autoCheck", s.autoCheck);
  setCheck("inlineSuggestions", s.inlineSuggestions);
  setCheck("checkSpelling", s.checkSpelling);
  setCheck("checkGrammar", s.checkGrammar);
  setCheck("checkPunctuation", s.checkPunctuation);
  setCheck("checkClarity", s.checkClarity);
  setCheck("checkWordChoice", s.checkWordChoice);
  setCheck("enableLocalChecks", s.enableLocalChecks);
  setCheck("enableHumanize", s.enableHumanize);
  setValue("humanizeStrength", s.humanizeStrength);
  setCheck("showFloatingWidget", s.showFloatingWidget);
  setCheck("hoverSuggestions", s.hoverSuggestions);
  setCheck("doubleClickSynonyms", s.doubleClickSynonyms);
  setCheck("autoToneDetect", s.autoToneDetect);
  setCheck("enableSnippets", s.enableSnippets);
  setValue("tone", s.tone);
  setValue("dialect", s.dialect);
  setValue("audience", s.audience);
  setValue("formality", s.formality);
  setValue("domain", s.domain);
  setNumber("debounceMs", s.debounceMs);
  setValue("snippetTriggerPrefix", s.snippetTriggerPrefix);
  updateSnippetPrefixPreview();
  setNumber("maxTextSize", s.maxTextSize);
  setNumber("maxConcurrent", s.maxConcurrent);
  setNumber("minConfidence", s.minConfidence);
  setValue("lmStudioUrl", s.lmStudioUrl);
  setNumber("temperature", s.temperature);
  setNumber("maxTokens", s.maxTokens);
  setNumber("requestTimeoutMs", s.requestTimeoutMs);
  await refreshModels(s.model);
  await refreshDictionary();
  await refreshExclusions();
  await refreshSnippets();
}

function setCheck(id: string, val: boolean): void {
  const el = $(id) as HTMLInputElement | null;
  if (el) el.checked = val;
}
function setValue(id: string, val: string): void {
  const el = $(id) as HTMLInputElement | HTMLSelectElement | null;
  if (el) el.value = val;
}
function setNumber(id: string, val: number): void {
  const el = $(id) as HTMLInputElement | null;
  if (el) el.value = String(val);
}
function readNumber(id: string, fallback: number): number {
  const el = $(id) as HTMLInputElement | null;
  if (!el) return fallback;
  const n = Number(el.value);
  return Number.isFinite(n) ? n : fallback;
}
function readBool(id: string): boolean {
  const el = $(id) as HTMLInputElement | null;
  return el?.checked ?? false;
}
function readStr(id: string): string {
  const el = $(id) as HTMLInputElement | HTMLSelectElement | null;
  return el?.value ?? "";
}

async function gatherSettingsFromUI(): Promise<ExtensionSettings> {
  const current = await getSettings();
  const next: ExtensionSettings = {
    ...current,
    enabled: readBool("enabled"),
    autoCheck: readBool("autoCheck"),
    inlineSuggestions: readBool("inlineSuggestions"),
    checkSpelling: readBool("checkSpelling"),
    checkGrammar: readBool("checkGrammar"),
    checkPunctuation: readBool("checkPunctuation"),
    checkClarity: readBool("checkClarity"),
    checkWordChoice: readBool("checkWordChoice"),
    enableLocalChecks: readBool("enableLocalChecks"),
    enableHumanize: readBool("enableHumanize"),
    humanizeStrength: readStr("humanizeStrength") as ExtensionSettings["humanizeStrength"],
    showFloatingWidget: readBool("showFloatingWidget"),
    hoverSuggestions: readBool("hoverSuggestions"),
    doubleClickSynonyms: readBool("doubleClickSynonyms"),
    autoToneDetect: readBool("autoToneDetect"),
    enableSnippets: readBool("enableSnippets"),
    snippetTriggerPrefix: readStr("snippetTriggerPrefix"),
    tone: readStr("tone") as ExtensionSettings["tone"],
    dialect: readStr("dialect") as ExtensionSettings["dialect"],
    audience: readStr("audience") as ExtensionSettings["audience"],
    formality: readStr("formality") as ExtensionSettings["formality"],
    domain: readStr("domain") as ExtensionSettings["domain"],
    debounceMs: readNumber("debounceMs", DEFAULT_SETTINGS.debounceMs),
    maxTextSize: readNumber("maxTextSize", DEFAULT_SETTINGS.maxTextSize),
    maxConcurrent: readNumber("maxConcurrent", DEFAULT_SETTINGS.maxConcurrent),
    minConfidence: readNumber("minConfidence", DEFAULT_SETTINGS.minConfidence),
    lmStudioUrl: readStr("lmStudioUrl") || DEFAULT_SETTINGS.lmStudioUrl,
    model: readStr("model"),
    temperature: readNumber("temperature", DEFAULT_SETTINGS.temperature),
    maxTokens: readNumber("maxTokens", DEFAULT_SETTINGS.maxTokens),
    requestTimeoutMs: readNumber("requestTimeoutMs", DEFAULT_SETTINGS.requestTimeoutMs),
  };
  return next;
}

/**
 * True while a Reset click is being processed. Clicking Reset blurs the
 * control the user just edited, and the browser then fires that control's
 * `change` event — whose saveFromUI write races PAST resetSettings()'s
 * defaults write and silently resurrects the pre-reset values (observed
 * in a real Chrome trace: change dispatched 2ms before the reset write,
 * landing 2ms after it). Arming on the Reset button's mousedown+focus
 * (both precede the blur→change deterministically) and re-checking after
 * every await closes the race for both mouse and keyboard users.
 */
let resetInProgress = false;

async function saveFromUI(): Promise<void> {
  if (resetInProgress) return;
  const next = await gatherSettingsFromUI();
  if (resetInProgress) return; // reset started while gathering — drop this edit
  await saveSettings(next);
}

async function refreshModels(selectedId?: string): Promise<void> {
  const select = $("model") as HTMLSelectElement | null;
  if (!select) return;
  const res = (await chrome.runtime.sendMessage({ type: "popup-get-models" })) as {
    ok: boolean;
    models?: string[];
    error?: string;
  } | null;
  select.innerHTML = "";
  if (!res?.ok || !res.models || res.models.length === 0) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = res?.error ? `(refresh models: ${res.error})` : "(no models found)";
    select.appendChild(opt);
    return;
  }
  for (const m of res.models) {
    const opt = document.createElement("option");
    opt.value = m;
    opt.textContent = m;
    if (selectedId && m === selectedId) opt.selected = true;
    select.appendChild(opt);
  }
  // If the saved model is empty or no longer available, the browser would
  // still DISPLAY the first option while storage kept holding "" — and
  // every rewrite then failed with "no model selected". No `change` event
  // fires for a display-only selection, so nothing ever persisted it.
  // Auto-select the first available model AND save it immediately so the
  // UI and storage always agree.
  const saved = (await getSettings()).model;
  if (!saved || !res.models.includes(saved)) {
    const fallback = res.models[0];
    select.value = fallback;
    await saveSettings({ model: fallback });
  }
}

async function refreshDictionary(): Promise<void> {
  const list = $("dictList");
  if (!list) return;
  const words = await getDictionary();
  list.innerHTML = "";
  if (words.length === 0) {
    const li = document.createElement("li");
    li.textContent = "(empty)";
    li.style.color = "var(--muted)";
    list.appendChild(li);
    return;
  }
  for (const w of words) {
    const li = document.createElement("li");
    const span = document.createElement("span");
    span.textContent = w;
    const btn = document.createElement("button");
    btn.textContent = "Remove";
    btn.addEventListener("click", async () => {
      await removeWordFromDictionary(w);
      await refreshDictionary();
    });
    li.appendChild(span);
    li.appendChild(btn);
    list.appendChild(li);
  }
}

async function refreshSnippets(): Promise<void> {
  const list = $("snippetList");
  if (!list) return;
  const items = await getSnippets();
  list.innerHTML = "";
  if (items.length === 0) {
    const li = document.createElement("li");
    li.textContent = "(no snippets)";
    li.style.color = "var(--muted)";
    list.appendChild(li);
    return;
  }
  for (const s of items) {
    const li = document.createElement("li");
    const code = document.createElement("code");
    code.textContent = `;${s.shortcut}`;
    const span = document.createElement("span");
    span.textContent = s.label ? `${s.label} — ` : "";
    span.appendChild(document.createTextNode(s.content.length > 80 ? `${s.content.slice(0, 80)}…` : s.content));
    span.style.color = "var(--muted)";
    const btn = document.createElement("button");
    btn.textContent = "Remove";
    btn.addEventListener("click", async () => {
      await removeSnippet(s.id);
      await refreshSnippets();
    });
    li.appendChild(code);
    li.appendChild(span);
    li.appendChild(btn);
    list.appendChild(li);
  }
}

function updateSnippetPrefixPreview(): void {
  const el = $("snippetPrefixPreview");
  if (!el) return;
  const raw = ($("snippetTriggerPrefix") as HTMLInputElement | null)?.value ?? ";";
  el.textContent = raw || "";
}

async function refreshExclusions(): Promise<void> {
  const list = $("exclusionList");
  if (!list) return;
  const items = await getSiteExclusions();
  list.innerHTML = "";
  if (items.length === 0) {
    const li = document.createElement("li");
    li.textContent = "(no exclusions)";
    li.style.color = "var(--muted)";
    list.appendChild(li);
    return;
  }
  for (const host of items) {
    const li = document.createElement("li");
    const span = document.createElement("span");
    span.textContent = host;
    const btn = document.createElement("button");
    btn.textContent = "Remove";
    btn.addEventListener("click", async () => {
      await removeSiteExclusion(host);
      await refreshExclusions();
    });
    li.appendChild(span);
    li.appendChild(btn);
    list.appendChild(li);
  }
}

function hookControls(): void {
  // Persist on any input change.
  document.querySelectorAll("input,select").forEach((el) => {
    el.addEventListener("change", saveFromUI);
  });
  ($("refreshModels") as HTMLElement).addEventListener("click", async () => {
    const s = await getSettings();
    await refreshModels(s.model);
  });
  ($("testConnection") as HTMLElement).addEventListener("click", async () => {
    const line = $("connStatus") as HTMLElement | null;
    if (line) {
      line.hidden = false;
      line.textContent = "Testing…";
    }
    const res = (await chrome.runtime.sendMessage({ type: "popup-test-connection" })) as {
      ok: boolean;
      data?: unknown;
      error?: string;
    } | null;
    if (line) {
      line.textContent = res?.ok ? "Connection OK." : `Failed: ${res?.error ?? "unknown"}`;
    }
  });
  ($("addWord") as HTMLElement).addEventListener("click", async () => {
    const word = ($("newWord") as HTMLInputElement).value.trim();
    if (!word) return;
    await addWordToDictionary(word);
    ($("newWord") as HTMLInputElement).value = "";
    await refreshDictionary();
  });
  ($("clearDict") as HTMLElement).addEventListener("click", async () => {
    await clearDictionary();
    await refreshDictionary();
  });
  ($("addSnippet") as HTMLElement).addEventListener("click", async () => {
    const shortcut = ($("newSnippetShortcut") as HTMLInputElement).value;
    const label = ($("newSnippetLabel") as HTMLInputElement).value;
    const content = ($("newSnippetContent") as HTMLTextAreaElement).value;
    const res = await addSnippet(shortcut, content, label);
    if (!res.ok) {
      const bad = $("snippetAddError");
      if (bad) {
        bad.hidden = false;
        bad.textContent = "Snippet not saved — the shortcut must contain at least one non-whitespace character (max 32; whitespace is stripped) and the expansion text must be non-empty.";
      }
      return;
    }
    const bad = $("snippetAddError");
    if (bad) bad.hidden = true;
    ($("newSnippetShortcut") as HTMLInputElement).value = "";
    ($("newSnippetLabel") as HTMLInputElement).value = "";
    ($("newSnippetContent") as HTMLTextAreaElement).value = "";
    await refreshSnippets();
  });
  ($("clearSnippets") as HTMLElement).addEventListener("click", async () => {
    await clearSnippets();
    await refreshSnippets();
  });
  ($("exportSnippets") as HTMLElement).addEventListener("click", async () => {
    const items = await getSnippets();
    downloadJson("snippets.json", items);
  });
  ($("importSnippets") as HTMLElement).addEventListener("click", () => {
    pickFile(async (text) => {
      try {
        const arr = JSON.parse(text);
        if (!Array.isArray(arr)) {
          alert("Import failed: expected a JSON array of snippets.");
          return;
        }
        let added = 0;
        for (const item of arr) {
          if (typeof item !== "object" || item === null) continue;
          const rec = item as Record<string, unknown>;
          const res = await addSnippet(rec.shortcut, rec.content, rec.label);
          if (res.ok) added += 1;
        }
        await refreshSnippets();
        alert(`Imported ${added} snippet(s); invalid or duplicate-shortcut entries were skipped.`);
      } catch (e) {
        alert(`Import failed: ${(e as Error).message || "invalid JSON"}`);
      }
    });
  });
  ($("snippetTriggerPrefix") as HTMLElement)?.addEventListener("input", updateSnippetPrefixPreview);
  ($("exportDict") as HTMLElement).addEventListener("click", async () => {
    const words = await getDictionary();
    downloadJson("dictionary.json", words);
  });
  ($("importDict") as HTMLElement).addEventListener("click", () => {
    pickFile(async (text) => {
      try {
        const arr = JSON.parse(text);
        if (Array.isArray(arr) && arr.every((x) => typeof x === "string")) {
          await setDictionary(arr);
          await refreshDictionary();
        }
      } catch {
        // ignore
      }
    });
  });
  ($("addExclusion") as HTMLElement).addEventListener("click", async () => {
    const host = ($("newExclusion") as HTMLInputElement).value.trim().toLowerCase();
    if (!host) return;
    await addSiteExclusion(host);
    ($("newExclusion") as HTMLInputElement).value = "";
    await refreshExclusions();
  });
  ($("exportSettings") as HTMLElement).addEventListener("click", async () => {
    const s = await getSettings();
    downloadJson("settings.json", s);
  });
  ($("importSettings") as HTMLElement).addEventListener("click", () => {
    pickFile(async (text) => {
      try {
        const parsed = JSON.parse(text);
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
          alert("Import failed: file is not a JSON object.");
          return;
        }
        // Allow only known settings fields, then pass the result through
        // validateSettings so every VALUE is type-checked and clamped too
        // (e.g. enabled: "yes", temperature: "abc", or maxTextSize: -999999
        // from a hand-edited file must never reach storage).
        const cleaned = validateSettings(parsed);
        if (Object.keys(cleaned).length === 0) {
          alert("Import failed: no recognized settings fields in file.");
          return;
        }
        await saveSettings(cleaned);
        await loadSettingsToUI();
      } catch (e) {
        alert(`Import failed: ${(e as Error).message || "invalid JSON"}`);
      }
    });
  });
  ($("resetSettings") as HTMLElement).addEventListener("mousedown", () => {
    resetInProgress = true;
  });
  ($("resetSettings") as HTMLElement).addEventListener("focus", () => {
    resetInProgress = true;
  });
  ($("resetSettings") as HTMLElement).addEventListener("click", async () => {
    resetInProgress = true;
    await resetSettings();
    await loadSettingsToUI();
    resetInProgress = false;
  });
  ($("runDiag") as HTMLElement).addEventListener("click", async () => {
    await runDiagnostics();
  });
  ($("clearDiag") as HTMLElement).addEventListener("click", async () => {
    await clearDiagnostics();
    const out = $("diagOutput");
    if (out) out.textContent = "";
  });
}

async function runDiagnostics(): Promise<void> {
  const out = $("diagOutput");
  if (!out) return;
  const lines: string[] = [];
  lines.push("[..] Running diagnostics…");
  out.textContent = lines.join("\n");
  // Run connection test.
  const res = (await chrome.runtime.sendMessage({ type: "popup-test-connection" })) as {
    ok: boolean;
    data?: unknown;
    error?: string;
  } | null;
  if (res?.ok) {
    const data = res.data as {
      nativeHost?: boolean;
      lmStudioReachable?: boolean;
      modelsEndpointOk?: boolean;
      atLeastOneModel?: boolean;
      testRequestOk?: boolean;
      models?: Array<{ id: string }>;
      message?: string;
    };
    lines.push(`[${data.nativeHost ? "PASS" : "FAIL"}] Native host installed`);
    lines.push(`[${data.lmStudioReachable ? "PASS" : "FAIL"}] LM Studio reachable`);
    lines.push(`[${data.modelsEndpointOk ? "PASS" : "FAIL"}] /v1/models endpoint`);
    lines.push(`[${data.atLeastOneModel ? "PASS" : "FAIL"}] At least one model available`);
    lines.push(`[${data.testRequestOk ? "PASS" : "FAIL"}] Test request succeeded`);
    if (data.models && data.models.length > 0) {
      lines.push(`Models: ${data.models.slice(0, 5).map((m) => m.id).join(", ")}${data.models.length > 5 ? "…" : ""}`);
    }
    if (data.message) lines.push(`Note: ${data.message}`);
  } else {
    lines.push(`[FAIL] Connection test failed: ${res?.error ?? "unknown"}`);
  }
  // Pull local diagnostics log too.
  const diag = await getDiagnostics();
  if (diag.length > 0) {
    lines.push("");
    lines.push(`Recent diagnostics (${Math.min(diag.length, 20)} of ${diag.length}):`);
    for (const entry of diag.slice(-20)) {
      lines.push(
        `[${entry.level.toUpperCase()}] ${new Date(entry.ts).toISOString()} ${entry.code}: ${entry.message}`,
      );
    }
  }
  out.textContent = lines.join("\n");
}

function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function pickFile(cb: (text: string) => void): void {
  const input = $("fileInput") as HTMLInputElement;
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    const text = await file.text();
    cb(text);
    input.value = "";
  };
  input.click();
}

(async function init() {
  hookControls();
  await loadSettingsToUI();
  // Context-menu "Save selection as snippet" hand-off: prefill the form
  // from the pending snippet and focus the shortcut input. takePendingSnippet
  // is consume-once so a stale selection can never reappear on later visits.
  try {
    const pending = await takePendingSnippet();
    if (pending) {
      const content = $("newSnippetContent") as HTMLTextAreaElement | null;
      if (content) {
        content.value = pending;
        content.scrollIntoView({ block: "center" });
      }
      ($("newSnippetShortcut") as HTMLInputElement | null)?.focus();
    }
  } catch {
    /* storage unavailable — skip prefill */
  }
  // Support deep-link to diagnostics section (#diagnostics).
  if (location.hash === "#diagnostics") {
    const card = $("diagnosticsCard");
    if (card) card.scrollIntoView();
    runDiagnostics();
  }
})();
