// src/lib/ux/telemetryTranslator.ts — Upgrade 1: Human-Readable Telemetry Translator
// Zero components may render raw engine enums (T4, PROVISIONAL, bkt_p_known, execution_verified).

export type HumanSkillStatus =
  | { kind: "mastered"; label: string; detail: string; token: "--status-confirmed" }
  | { kind: "fading"; label: string; detail: string; token: "--status-provisional" }
  | { kind: "bottleneck"; label: string; detail: string; token: "--brand-fill" }
  | { kind: "weak"; label: string; detail: string; token: "--status-weak" }
  | { kind: "uncalibrated"; label: string; detail: string; token: "--text-muted" };

export interface RawSkillTelemetry {
  pKnown: number; // 0.0 - 1.0 BKT probability
  stabilityDays: number; // FSRS stability S
  hoursUntilBelow80: number; // Predicted retrievability cliff
  isTopBottleneck: boolean;
  marginalOddsGainPct: number; // From 1,000-loop Monte Carlo sensitivity
  attempts: number;
  hasEvidence?: boolean; // True when probed by diagnostic or any attempt
}

function safeFinite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

export function translateSkillTelemetry(raw: RawSkillTelemetry): HumanSkillStatus {
  const attempts = Math.max(0, safeFinite(raw.attempts, 0));
  const pKnown = Math.min(1, Math.max(0, safeFinite(raw.pKnown, 0)));
  const stabilityDays = Math.max(0.5, safeFinite(raw.stabilityDays, 1));
  const hoursUntilBelow80 = Math.max(0, safeFinite(raw.hoursUntilBelow80, 0));
  const marginalOddsGainPct = Math.max(0, safeFinite(raw.marginalOddsGainPct, 0));

  const hasEvidence = raw.hasEvidence ?? attempts > 0;
  if (!hasEvidence) {
    return {
      kind: "uncalibrated",
      label: "Untouched",
      detail: "Not yet probed in diagnostic or drills.",
      token: "--text-muted",
    };
  }

  if (raw.isTopBottleneck) {
    return {
      kind: "bottleneck",
      label: "Priority Bottleneck",
      detail: `+${marginalOddsGainPct.toFixed(1)}% Loop Pass Odds if mastered`,
      token: "--brand-fill",
    };
  }

  if (pKnown >= 0.8 && hoursUntilBelow80 > 24) {
    const days = Math.max(1, Math.round(hoursUntilBelow80 / 24));
    return {
      kind: "mastered",
      label: "Mastered",
      detail: `Stable for ${days}d · ${Math.round(pKnown * 100)}% recall`,
      token: "--status-confirmed",
    };
  }

  if (pKnown >= 0.55) {
    const hrs = Math.max(1, Math.round(hoursUntilBelow80));
    return {
      kind: "fading",
      label: hrs <= 48 ? `Fading in ${hrs}h` : "Needs Refresh",
      detail: `Quick 8-min review locks stability to ${Math.max(1, Math.round(stabilityDays * 2.1))}d`,
      token: "--status-provisional",
    };
  }

  return {
    kind: "weak",
    label: "Critical Gap",
    detail: `+${marginalOddsGainPct.toFixed(1)}% Pass Odds once stabilized`,
    token: "--status-weak",
  };
}
