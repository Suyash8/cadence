"use client";

import { ArrowRight, Lock, Sparkles } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { Modal } from "@/components/ui/Modal";
import type { PlanTier } from "@/domain/engine/entitlements";
import { formatTierDualSummary } from "@/lib/ux/pricingDisplay";
import { Button } from "@/components/ui/Button";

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
  const inrPrice = formatTierDualSummary(requiredTier, "INR");
  const usdPrice = formatTierDualSummary(requiredTier, "USD");

  return (
    <Modal open={open} onClose={onClose} title={featureTitle}>
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <Badge variant="bottleneck">
            <Lock size={11} className="mr-1 inline" />
            {tierLabel}
          </Badge>
          <span className="font-mono text-micro text-ink-muted">
            {inrPrice} · {usdPrice}
          </span>
        </div>

        <p className="m-0 text-body leading-normal text-ink-soft">{message}</p>

        {choppedPromptPreview && (
          <div className="field p-3 space-y-1.5">
            <div className="type-micro">
              STARTER GENERIC PROMPT PREVIEW
            </div>
            <pre className="m-0 whitespace-pre-wrap font-mono text-micro leading-normal text-ink-soft">
              {choppedPromptPreview}
            </pre>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Not now
          </Button>
          <Button asChild variant="primary" size="sm">
            <Link href={`/pricing?plan=${requiredTier}`} onClick={onClose}>
              <Sparkles size={14} />
              Unlock {tierLabel}
              <ArrowRight size={14} />
            </Link>
          </Button>
        </div>
      </div>
    </Modal>
  );
}
