"use client";

import { ArrowRight, Lock, Sparkles } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { Modal } from "@/components/ui/Modal";
import type { PlanTier } from "@/domain/engine/entitlements";

export interface UpgradeModalProps {
  open: boolean;
  onClose: () => void;
  requiredTier: Exclude<PlanTier, "starter">;
  featureTitle: string;
  message: string;
  choppedPromptPreview?: string | null;
}

export function UpgradeModal({
  open,
  onClose,
  requiredTier,
  featureTitle,
  message,
  choppedPromptPreview,
}: UpgradeModalProps) {
  const tierLabel = requiredTier === "elite" ? "Cadence Elite" : "Cadence Pro";
  const inrPrice = requiredTier === "elite" ? "₹1,199/mo · ₹2,999 / 90d UPI" : "₹599/mo · ₹1,499 / 90d UPI";
  const usdPrice = requiredTier === "elite" ? "$39/mo · $99 / 90d" : "$19/mo · $49 / 90d";

  return (
    <Modal open={open} onClose={onClose} title={featureTitle}>
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <Badge variant="bottleneck">
            <Lock size={11} className="mr-1 inline" />
            {tierLabel}
          </Badge>
          <span className="font-mono text-[11.5px] text-[var(--text-muted)]">
            {inrPrice} · {usdPrice}
          </span>
        </div>

        <p className="m-0 text-[13.5px] leading-[1.6] text-[var(--text-secondary)]">{message}</p>

        {choppedPromptPreview && (
          <div className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3 space-y-1.5">
            <div className="type-micro text-[var(--text-muted)]">
              STARTER GENERIC PROMPT PREVIEW
            </div>
            <pre className="m-0 whitespace-pre-wrap font-mono text-[11.5px] leading-[1.55] text-[var(--text-secondary)]">
              {choppedPromptPreview}
            </pre>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="cadence-btn-secondary h-9 px-3.5 text-[12.5px] cursor-pointer"
          >
            Not now
          </button>
          <Link
            href={`/pricing?plan=${requiredTier}`}
            onClick={onClose}
            data-cta="primary"
            className="cadence-btn-primary inline-flex h-9 items-center gap-1.5 px-4 text-[12.5px] no-underline"
          >
            <Sparkles size={13} />
            Unlock {tierLabel}
            <ArrowRight size={13} />
          </Link>
        </div>
      </div>
    </Modal>
  );
}
