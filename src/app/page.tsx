import { ArrowRight } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { CadenceMark } from "./_components/CadenceMark";
import {
  LandingEditorialShowcase,
  LandingInteractivePreview,
} from "./_components/LandingInteractive";
import { ThemeToggle } from "./_components/ThemeToggle";

export default async function HomePage() {
  const cookieStore = await cookies();
  const hasSession = Boolean(
    cookieStore.get("__Host-cadence_session")?.value ?? cookieStore.get("cadence_session")?.value,
  );

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      {/* Top Navigation */}
      <header className="border-b border-hairline sticky top-0 z-20 bg-canvas">
        <div className="max-w-5xl mx-auto px-5 md:px-8 h-14 flex items-center justify-between gap-4">
          <Link
            href="/"
            className="flex items-center gap-2 no-underline font-semibold text-sm tracking-tight text-ink"
          >
            <CadenceMark size={16} />
            <span>Cadence</span>
          </Link>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            {hasSession ? (
              <Link
                href="/today"
                className="cadence-btn-primary px-3.5 py-1.5 text-xs no-underline inline-flex items-center gap-1.5"
              >
                Open Workspace
                <ArrowRight size={13} />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="text-xs font-medium text-muted hover:text-ink no-underline px-2.5 py-1.5 transition-colors"
                >
                  Sign in
                </Link>
                <Link
                  href="/signup"
                  className="cadence-btn-primary px-3.5 py-1.5 text-xs no-underline inline-flex items-center gap-1.5"
                >
                  Start free
                  <ArrowRight size={13} />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1">
        {/* Hero */}
        <section className="max-w-5xl mx-auto px-5 md:px-8 py-14 md:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-6 space-y-6">
            <h1 className="text-4xl md:text-[50px] font-semibold tracking-[-0.03em] leading-[1.05] m-0 text-ink">
              Know exactly what will cost you the offer.
            </h1>
            <p className="text-base leading-relaxed text-muted m-0 max-w-md">
              Cadence maps 72 skills across Algorithms, SQL, and Core CS, adapts your daily queue
              after every solve, and shows what moves your interview pass odds most.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href={hasSession ? "/today" : "/signup"}
                className="cadence-btn-primary px-5 py-2.5 text-sm no-underline inline-flex items-center gap-2"
              >
                {hasSession ? "Open workspace" : "Start free diagnostic"}
                <ArrowRight size={15} />
              </Link>
              {!hasSession && (
                <Link
                  href="/login"
                  className="cadence-btn-secondary px-4 py-2.5 text-sm no-underline"
                >
                  Sign in
                </Link>
              )}
            </div>
            <p className="text-xs text-muted m-0">
              Self-hostable · No self-rating forms · Bring your own AI
            </p>
          </div>

          <div className="lg:col-span-6">
            <LandingInteractivePreview />
          </div>
        </section>

        {/* Alternating Editorial Showcase */}
        <section className="border-t border-hairline py-16 md:py-24">
          <div className="max-w-5xl mx-auto px-5 md:px-8">
            <LandingEditorialShowcase />
          </div>
        </section>
      </main>

      <footer className="border-t border-hairline py-8">
        <div className="max-w-5xl mx-auto px-5 md:px-8 flex flex-wrap items-center justify-between gap-4 text-xs text-muted">
          <span className="inline-flex items-center gap-2 text-ink font-medium">
            <CadenceMark size={13} />
            Cadence
          </span>
          <span>Adaptive technical interview preparation</span>
        </div>
      </footer>
    </div>
  );
}
