"use client";

import { Copy, RotateCcw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const digest = error.digest ?? "local-render-boundary";

  async function handleCopyDigest() {
    try {
      await navigator.clipboard.writeText(`${digest}: ${error.message}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] px-4">
      <div
        role="alert"
        className="w-full max-w-[440px] rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-6 shadow-[var(--shadow-card)] space-y-4"
      >
        <div className="type-micro text-[var(--status-weak)]">CRASH BOUNDARY · ZERO LOSS</div>
        <h1 className="type-h2 m-0 text-[var(--text-ink)]">Panel rendering interrupted</h1>
        <p className="m-0 text-[13.5px] leading-[1.55] text-[var(--text-secondary)]">
          {WORKSPACE_COPY["err.crashBoundary"]}
        </p>
        <div className="rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-[11.5px] text-[var(--text-muted)] truncate">
          Diagnostic ID: {digest}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <Button variant="secondary" size="md" onClick={() => void handleCopyDigest()}>
            <Copy size={14} />
            {copied ? "Copied ID" : "Copy diagnostic ID"}
          </Button>
          <Button variant="primary" size="md" onClick={reset}>
            <RotateCcw size={14} />
            Reload panel
          </Button>
        </div>
      </div>
    </div>
  );
}
