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
  masteryBefore,
  masteryAfter,
  reinforcedCount,
  nextReviewIso,
  onPullBonus,
  pulling,
}: {
  open: boolean;
  onClose: () => void;
  masteryBefore: number;
  masteryAfter: number;
  reinforcedCount: number;
  nextReviewIso: string | null;
  onPullBonus: () => void;
  pulling: boolean;
}) {
  const delta = Number((masteryAfter - masteryBefore).toFixed(1));
  const nextReviewDisplay = nextReviewIso
    ? new Date(nextReviewIso).toLocaleString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "Nothing due yet";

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
            className="cadence-btn-secondary inline-flex h-9 items-center px-3.5 text-caption no-underline"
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
          <div className="rounded-sm border border-line bg-sunk p-3.5">
            <div className="type-micro text-ink-muted">Mastery</div>
            <div className="mt-1.5 font-mono text-h3 font-bold tabular-nums text-ink">
              {masteryBefore.toFixed(1)}% → {masteryAfter.toFixed(1)}%
            </div>
            <div className="mt-0.5 font-mono text-micro font-semibold tabular-nums text-action-text">
              {delta >= 0 ? `+${delta.toFixed(1)}%` : `${delta.toFixed(1)}%`} today
            </div>
          </div>

          <div className="rounded-sm border border-line bg-sunk p-3.5">
            <div className="type-micro text-ink-muted">Drills</div>
            <div className="mt-1.5 flex items-center gap-1.5 font-mono text-h3 font-bold tabular-nums text-ink">
              <CheckCircle2 size={16} className="text-action-text" />
              <span>{reinforcedCount} today</span>
            </div>
            <div className="mt-0.5 text-micro text-ink-muted">
              Saved to your review schedule
            </div>
          </div>

          <div className="rounded-sm border border-line bg-sunk p-3.5">
            <div className="type-micro text-ink-muted">Next review</div>
            <div className="mt-1.5 font-mono text-body font-bold tabular-nums text-ink">
              {nextReviewDisplay}
            </div>
            <div className="mt-0.5 text-micro text-ink-muted">
              Scheduled from your earliest due card
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
