// src/lib/ux/telemetryTranslator.ts — Human-Readable Skill Status Translator
// Zero components may render raw engine enums or invented decay countdowns.

export type HumanSkillStatus =
  | { kind: "mastered"; label: string; detail: string; token: "--status-confirmed" }
  | { kind: "fading"; label: string; detail: string; token: "--status-provisional" }
  | { kind: "bottleneck"; label: string; detail: string; token: "--brand-fill" }
  | { kind: "weak"; label: string; detail: string; token: "--status-weak" }
  | { kind: "uncalibrated"; label: string; detail: string; token: "--text-muted" };

export interface RawSkillTelemetry {
  pKnown: number; // 0.0 - 1.0 BKT probability
  stabilityDays: number; // FSRS stability S
  hoursUntilBelow80: number; // Predicted retrievability window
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
  const stabilityDays = Math.max(0, safeFinite(raw.stabilityDays, 0));
  const hoursUntilBelow80 = Math.max(0, safeFinite(raw.hoursUntilBelow80, 0));
  const marginalOddsGainPct = Math.max(0, safeFinite(raw.marginalOddsGainPct, 0));

  const hasEvidence = raw.hasEvidence ?? attempts > 0;
  if (!hasEvidence) {
    return {
      kind: "uncalibrated",
      label: "Not started",
      detail: "No attempts yet.",
      token: "--text-muted",
    };
  }

  if (raw.isTopBottleneck) {
    return {
      kind: "bottleneck",
      label: "Biggest gap",
      detail: `+${marginalOddsGainPct.toFixed(1)}% pass odds if you master it`,
      token: "--brand-fill",
    };
  }

  if (pKnown >= 0.8 && hoursUntilBelow80 > 24) {
    const pct = Math.round(pKnown * 100);
    return {
      kind: "mastered",
      label: "Mastered",
      detail:
        stabilityDays > 0
          ? `${pct}% recall, holding for ${Math.max(1, Math.round(stabilityDays))} days`
          : `${pct}% recall`,
      token: "--status-confirmed",
    };
  }

  if (pKnown >= 0.55) {
    return {
      kind: "fading",
      label: "Due for review",
      detail: "Schedule a short review to keep it fresh.",
      token: "--status-provisional",
    };
  }

  return {
    kind: "weak",
    label: "Weak",
    detail: `+${marginalOddsGainPct.toFixed(1)}% pass odds once it holds`,
    token: "--status-weak",
  };
}
