import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";

export default function NotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] px-4">
      <div className="w-full max-w-[440px] rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-6 shadow-[var(--shadow-card)] space-y-4">
        <div className="type-micro text-[var(--brand-text)]">404 · UNMAPPED NODE</div>
        <h1 className="type-h1 m-0 text-[var(--text-ink)]">Dead edge in the graph</h1>
        <p className="m-0 text-[13.5px] leading-[1.55] text-[var(--text-secondary)]">
          {WORKSPACE_COPY["err.notFound"]}
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-2">
          <Link
            href="/today"
            data-cta="primary"
            className="cadence-btn-primary inline-flex h-9 items-center gap-1.5 px-3.5 text-[13px] no-underline"
          >
            Go to Today&apos;s Queue
            <ArrowRight size={14} />
          </Link>
          <Link
            href="/roadmap"
            className="cadence-btn-secondary inline-flex h-9 items-center px-3.5 text-[13px] no-underline"
          >
            Open Skill DAG
          </Link>
        </div>
      </div>
    </div>
  );
}
