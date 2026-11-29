/**
 * Tests for src/docs/signal.ts — the local AI-likeness signal meter.
 * Feature-owned by the Docs workspace: must vanish with the feature
 * (registered as an extraTest in scripts/removal-probe.cjs).
 */

import { describe, expect, it } from "vitest";
import { computeAiLikeness } from "../extension/src/docs/signal";

describe("computeAiLikeness", () => {
  it("returns a neutral report for empty or tiny text", () => {
    expect(computeAiLikeness("").index).toBe(0);
    expect(computeAiLikeness("").signals).toHaveLength(0);
    expect(computeAiLikeness("").note).toContain("Not enough text");
    expect(computeAiLikeness("Too short.").signals).toHaveLength(0);
  });

  it("scores machine-uniform text HIGHER than bursty human-like text", () => {
    const uniform = [
      "Moreover the platform delivers measurable value for teams. ",
      "Furthermore the dashboard provides actionable insights for managers. ",
      "Additionally the reporting suite supports informed decisions. ",
      "Overall the integration plays a crucial role in modern workflows. ",
      "Furthermore it is important to note that adoption remains strong. ",
      "Moreover the roadmap underscores a commitment to innovation. ",
      "Additionally the onboarding process ensures consistent results. ",
      "Furthermore the documentation reflects the ever-evolving landscape of tools. ",
    ].join("");
    const bursty = [
      "The launch went well. ",
      "Really well, actually — 400 signups in the first day, which nobody expected, least of all marketing. ",
      "What worked? Honestly: one blog post, a decent demo video, and my co-founder pestering every founder group she belongs to. ",
      "Support load tripled. ",
      "We coped. ",
      "Two engineers handled every ticket for a week straight, sleeping badly, fixing the top crash on day two. ",
      "Would I do it again? Yes. ",
      "Next time with more sleep. ",
    ].join("");
    const machineScore = computeAiLikeness(uniform).index;
    const humanScore = computeAiLikeness(bursty).index;
    expect(machineScore).toBeGreaterThan(humanScore);
    expect(machineScore).toBeGreaterThanOrEqual(60);
  });

  it("exposes per-signal readings with transparent details", () => {
    const report = computeAiLikeness(
      "Delve into the details. It is important to note that many teams rely on this. Furthermore the results hold. Additionally the metrics hold. Moreover the trend holds. Overall the data supports the conclusion.",
    );
    const ids = report.signals.map((s) => s.id);
    expect(ids).toContain("burstiness");
    expect(ids).toContain("connectives");
    expect(ids).toContain("tell-phrases");
    expect(ids).toContain("hedging");
    for (const s of report.signals) {
      expect(s.value).toBeGreaterThanOrEqual(0);
      expect(s.value).toBeLessThanOrEqual(1);
      expect(s.detail.length).toBeGreaterThan(0);
    }
  });

  it("clamps the index to 0-100", () => {
    const report = computeAiLikeness(
      "In conclusion, it is important to note that this pivotal testament plays a crucial role. In conclusion, it is important to note that this pivotal testament plays a crucial role. In conclusion, it is important to note that this pivotal testament plays a crucial role. In conclusion, it is important to note that this pivotal testament plays a crucial role.",
    );
    expect(report.index).toBeGreaterThanOrEqual(0);
    expect(report.index).toBeLessThanOrEqual(100);
    expect(report.note).toContain("not a verdict");
  });
});
