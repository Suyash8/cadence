"use client";

import { Copy, RotateCcw } from "lucide-react";
import { usePathname } from "next/navigation";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";

function describePage(pathname: string | null): string {
  if (!pathname || pathname === "/") return "Home";
  if (pathname.startsWith("/today")) return "Today's queue";
  if (pathname.startsWith("/roadmap")) return "Skill graph";
  if (pathname.startsWith("/practice")) return "Practice";
  if (pathname.startsWith("/profile")) return "Readiness";
  if (pathname.startsWith("/bridge")) return "AI bridge";
  if (pathname.startsWith("/settings/billing")) return "Billing";
  if (pathname.startsWith("/settings")) return "Settings";
  if (pathname.startsWith("/onboarding")) return "Onboarding";
  if (pathname.startsWith("/pricing")) return "Pricing";
  return pathname;
}

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const pathname = usePathname();
  const [copied, setCopied] = useState(false);
  const pageLabel = describePage(pathname);
  const diagnosticId = useMemo(() => {
    if (error.digest) return error.digest;
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return `ui-${crypto.randomUUID().slice(0, 12)}`;
    }
    return `ui-${Date.now().toString(36)}`;
  }, [error.digest]);

  async function handleCopyDigest() {
    try {
      await navigator.clipboard.writeText(`${diagnosticId} (${pageLabel})`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] px-4">
      <div
        role="alert"
        className="w-full max-w-[440px] border-t-2 border-[var(--brand-fill)] pt-5 space-y-3"
      >
        <div className="type-micro text-[var(--brand-text)]">ERR · Something broke</div>
        <h1 className="type-h2 m-0 text-[var(--text-ink)]">
          {pageLabel} did not load
        </h1>
        <p className="m-0 text-[13px] leading-[1.55] text-[var(--text-secondary)]">
          {WORKSPACE_COPY["err.crashBoundary"]}
        </p>
        <div className="field px-3 py-2 font-mono-tabular text-[11.5px] text-[var(--text-muted)] truncate">
          Reference: {diagnosticId}
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button variant="primary" size="md" onClick={reset}>
            <RotateCcw size={13} />
            Reload
          </Button>
          <Button variant="secondary" size="md" onClick={() => void handleCopyDigest()}>
            <Copy size={13} />
            {copied ? "Copied" : "Copy reference"}
          </Button>
        </div>
      </div>
    </div>
  );
}
