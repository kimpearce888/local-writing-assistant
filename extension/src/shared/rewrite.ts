/**
 * Rewrite API used by the side panel.
 *
 * Sends a `rewrite` request to the native host. Returns the rewritten
 * text — never applies it directly. The caller (side panel) is
 * responsible for the explicit Replace step.
 */

import {
  ANALYSIS_OPERATIONS,
  NativeResponse,
  RewriteOperation,
  ToneMode,
} from "../shared/types";
import { sendNative } from "../shared/native-bridge";
import { buildRewritePrompt, buildTonePrompt } from "../shared/prompts";
import { parseRewriteResponse } from "../shared/ai-validation";
import { getSettings } from "../shared/storage";
import { humanizeText, seedForText } from "../shared/humanize";

export interface RewriteOutcome {
  rewritten: string;
  explanation: string;
}

/**
 * Natural-cadence pass over every Apply-able rewrite result. Analysis
 * operations (never applied to the document) bypass it, as does a
 * disabled setting. The seed is derived from the rewritten text so the
 * transformation is deterministic per result (docs/HUMANIZE-PLAN.md).
 */
function maybeHumanize(
  outcome: RewriteOutcome,
  settings: Awaited<ReturnType<typeof getSettings>>,
  isAnalysis: boolean,
): RewriteOutcome {
  if (!settings.enableHumanize || isAnalysis || !outcome.rewritten) {
    return outcome;
  }
  const res = humanizeText(outcome.rewritten, {
    strength: settings.humanizeStrength,
    seed: seedForText(outcome.rewritten),
    formal: settings.formality === "formal",
  });
  return { ...outcome, rewritten: res.text };
}

export async function runRewrite(
  text: string,
  operation: RewriteOperation,
  customInstruction?: string,
): Promise<RewriteOutcome> {
  const settings = await getSettings();
  if (!text.trim()) {
    throw { code: "INVALID_AI_RESPONSE", message: "no text supplied" };
  }
  if (text.length > settings.maxTextSize) {
    throw { code: "REQUEST_TOO_LARGE", message: "selection too large" };
  }
  const prompt =
    operation === "custom"
      ? buildRewritePrompt({ operation, customInstruction, humanize: settings.enableHumanize })
      : buildRewritePrompt({
          operation,
          humanize: settings.enableHumanize && !ANALYSIS_OPERATIONS.has(operation),
        });

  const resp: NativeResponse = await sendNative(
    "rewrite",
    {
      text,
      systemPrompt: prompt.system,
      model: settings.model,
      temperature: settings.temperature,
      maxTokens: settings.maxTokens,
      timeoutMs: settings.requestTimeoutMs,
    },
    settings.requestTimeoutMs + 5000,
  );
  if (!resp.ok) {
    throw {
      code: resp.errorCode ?? "NATIVE_HOST_UNAVAILABLE",
      message: resp.error ?? "native host error",
    };
  }
  const data = resp.data as { raw?: string };
  if (!data || typeof data.raw !== "string") {
    throw { code: "INVALID_AI_RESPONSE", message: "missing raw output" };
  }
  return maybeHumanize(parseRewriteResponse(data.raw), settings, ANALYSIS_OPERATIONS.has(operation));
}

export async function runToneTransform(
  text: string,
  tone: ToneMode,
): Promise<RewriteOutcome> {
  const settings = await getSettings();
  if (text.length > settings.maxTextSize) {
    throw { code: "REQUEST_TOO_LARGE", message: "selection too large" };
  }
  const prompt = buildTonePrompt({ tone, humanize: settings.enableHumanize });
  const resp: NativeResponse = await sendNative(
    "rewrite",
    {
      text,
      systemPrompt: prompt.system,
      model: settings.model,
      temperature: settings.temperature,
      maxTokens: settings.maxTokens,
      timeoutMs: settings.requestTimeoutMs,
    },
    settings.requestTimeoutMs + 5000,
  );
  if (!resp.ok) {
    throw {
      code: resp.errorCode ?? "NATIVE_HOST_UNAVAILABLE",
      message: resp.error ?? "native host error",
    };
  }
  const data = resp.data as { raw?: string };
  if (!data || typeof data.raw !== "string") {
    throw { code: "INVALID_AI_RESPONSE", message: "missing raw output" };
  }
  return maybeHumanize(parseRewriteResponse(data.raw), settings, false);
}
