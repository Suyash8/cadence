"use client";

import Link from "next/link";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main
      id="main-content"
      className="min-h-screen flex items-center justify-center px-4 py-12"
      style={{ backgroundColor: "var(--bg-canvas)", color: "var(--text-ink)" }}
    >
      <div className="cadence-card p-6 max-w-md w-full space-y-4">
        <h1 className="text-lg font-semibold m-0">Something went wrong</h1>
        <p className="text-sm m-0" style={{ color: "var(--text-muted)" }}>
          {error.message || "An unexpected error occurred while rendering this view."}
        </p>
        {error.digest && (
          <p className="text-xs font-mono-tabular m-0" style={{ color: "var(--text-muted)" }}>
            Digest: {error.digest}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={reset}
            className="px-4 py-1.5 text-xs font-semibold rounded cursor-pointer"
            style={{ backgroundColor: "var(--brand-fill)", color: "var(--brand-fill-ink)" }}
          >
            Try Again
          </button>
          <Link
            href="/today"
            className="px-4 py-1.5 text-xs font-medium rounded border no-underline"
            style={{ borderColor: "var(--border-subtle)", color: "var(--text-ink)" }}
          >
            Back to Today
          </Link>
        </div>
      </div>
    </main>
  );
}
