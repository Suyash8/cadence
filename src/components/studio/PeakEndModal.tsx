// src/components/studio/PeakEndModal.tsx — Law 09 Peak-End Session Complete Summary
"use client";

import { ArrowRight, CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";

export function PeakEndModal({
  open,
  onClose,
  oddsBefore,
  oddsAfter,
  reinforcedCount,
  onPullBonus,
  pulling,
}: {
  open: boolean;
  onClose: () => void;
  oddsBefore: number;
  oddsAfter: number;
  reinforcedCount: number;
  onPullBonus: () => void;
  pulling: boolean;
}) {
  const delta = Number((oddsAfter - oddsBefore).toFixed(1));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={WORKSPACE_COPY["peakend.title"]}
      description={WORKSPACE_COPY["peakend.sub"]}
      size="wide"
      footer={
        <>
          <Link
            href="/roadmap"
            onClick={onClose}
            className="cadence-btn-secondary inline-flex h-9 items-center px-3.5 text-[13px] no-underline"
          >
            {WORKSPACE_COPY["peakend.cta2"]}
          </Link>
          <Button variant="primary" size="md" loading={pulling} onClick={onPullBonus}>
            {WORKSPACE_COPY["peakend.cta1"]}
            <ArrowRight size={14} />
          </Button>
        </>
      }
    >
      <div className="space-y-3 pt-1">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5">
            <div className="type-micro text-[var(--text-muted)]">PASS ODDS DELTA</div>
            <div className="mt-1.5 font-mono text-[18px] font-bold tabular-nums text-[var(--text-ink)]">
              {oddsBefore.toFixed(1)}% → {oddsAfter.toFixed(1)}%
            </div>
            <div className="mt-0.5 font-mono text-[11.5px] font-semibold tabular-nums text-[var(--status-confirmed)]">
              {delta >= 0 ? `+${delta.toFixed(1)}%` : `${delta.toFixed(1)}%`} today
            </div>
          </div>

          <div className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5">
            <div className="type-micro text-[var(--text-muted)]">IMPLICIT CREDIT</div>
            <div className="mt-1.5 flex items-center gap-1.5 font-mono text-[18px] font-bold tabular-nums text-[var(--text-ink)]">
              <CheckCircle2 size={16} className="text-[var(--status-confirmed)]" />
              <span>{reinforcedCount} prereqs</span>
            </div>
            <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
              Reinforced via DAG
            </div>
          </div>

          <div className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5">
            <div className="type-micro text-[var(--text-muted)]">NEXT OPTIMAL REVIEW</div>
            <div className="mt-1.5 font-mono text-[16px] font-bold tabular-nums text-[var(--text-ink)]">
              Tomorrow 09:00
            </div>
            <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
              Memory curve flat until then
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
