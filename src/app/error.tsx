"use client";

import { Copy, RotateCcw } from "lucide-react";
import { usePathname } from "next/navigation";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";

function describePage(pathname: string | null): string {
  if (!pathname || pathname === "/") return "Home";
  if (pathname.startsWith("/today")) return "Today's Queue";
  if (pathname.startsWith("/roadmap")) return "Skill Roadmap";
  if (pathname.startsWith("/practice")) return "Practice Hub";
  if (pathname.startsWith("/profile")) return "Readiness Profile";
  if (pathname.startsWith("/bridge")) return "AI Bridge";
  if (pathname.startsWith("/settings/billing")) return "Billing Settings";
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
      await navigator.clipboard.writeText(`${diagnosticId} (${pageLabel}): ${error.message}`);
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
        className="w-full max-w-[440px] rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-6 shadow-[var(--shadow-card)] space-y-4"
      >
        <div className="type-micro text-[var(--status-weak)]">PAGE ERROR · {pageLabel.toUpperCase()}</div>
        <h1 className="type-h2 m-0 text-[var(--text-ink)]">
          Could not render {pageLabel}
        </h1>
        <p className="m-0 text-[13.5px] leading-[1.55] text-[var(--text-secondary)]">
          {WORKSPACE_COPY["err.crashBoundary"]}
        </p>
        <div className="rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-[11.5px] text-[var(--text-muted)] truncate">
          Diagnostic ID: {diagnosticId}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <Button variant="secondary" size="md" onClick={() => void handleCopyDigest()}>
            <Copy size={14} />
            {copied ? "Copied ID" : "Copy diagnostic ID"}
          </Button>
          <Button variant="primary" size="md" onClick={reset}>
            <RotateCcw size={14} />
            Reload page
          </Button>
        </div>
      </div>
    </div>
  );
}
