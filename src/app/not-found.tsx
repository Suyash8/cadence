import Link from "next/link";

export default function NotFound() {
  return (
    <main
      id="main-content"
      className="min-h-screen flex items-center justify-center px-4 py-12"
      style={{ backgroundColor: "var(--bg-canvas)", color: "var(--text-ink)" }}
    >
      <div className="cadence-card p-6 max-w-md w-full space-y-4">
        <p className="text-xs font-mono-tabular m-0" style={{ color: "var(--text-muted)" }}>
          404 · NOT FOUND
        </p>
        <h1 className="text-lg font-semibold m-0">Page not found</h1>
        <p className="text-sm m-0" style={{ color: "var(--text-muted)" }}>
          The page you requested does not exist or may have moved.
        </p>
        <Link
          href="/today"
          className="inline-block px-4 py-1.5 text-xs font-semibold rounded no-underline"
          style={{ backgroundColor: "var(--brand-fill)", color: "var(--brand-fill-ink)" }}
        >
          Go to Today
        </Link>
      </div>
    </main>
  );
}
