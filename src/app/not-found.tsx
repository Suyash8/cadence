import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";
import { Button } from "@/components/ui/Button";

export default function NotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-ground px-4">
      <div className="w-full max-w-110 border-t-2 border-ink pt-5 space-y-3">
        <div className="type-micro">404</div>
        <h1 className="type-h2 m-0 text-ink">This page does not exist.</h1>
        <p className="m-0 text-caption leading-normal text-ink-soft">
          {WORKSPACE_COPY["err.notFound"]}
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-2">
          <Button asChild variant="primary" size="sm">
            <Link href="/today">
              Open today&apos;s queue
              <ArrowRight size={14} />
            </Link>
          </Button>
          <Button asChild variant="secondary" size="sm">
            <Link href="/roadmap">Open the skill graph</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
