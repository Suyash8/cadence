import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";

export default function NotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] px-4">
      <div className="w-full max-w-[440px] border-t-2 border-[var(--text-ink)] pt-5 space-y-3">
        <div className="type-micro">404</div>
        <h1 className="type-h2 m-0 text-[var(--text-ink)]">This page does not exist.</h1>
        <p className="m-0 text-[13px] leading-[1.55] text-[var(--text-secondary)]">
          {WORKSPACE_COPY["err.notFound"]}
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-2">
          <Link
            href="/today"
            data-cta="primary"
            className="cadence-btn-primary inline-flex h-8 items-center gap-1.5 px-3 text-[12.5px] no-underline"
          >
            Open today&apos;s queue
            <ArrowRight size={13} />
          </Link>
          <Link
            href="/roadmap"
            className="cadence-btn-secondary inline-flex h-8 items-center px-3 text-[12.5px] no-underline"
          >
            Open the skill graph
          </Link>
        </div>
      </div>
    </div>
  );
}
