export default function Loading() {
  return (
    <main
      id="main-content"
      className="min-h-screen flex items-center justify-center px-4 py-12"
      style={{ backgroundColor: "var(--bg-canvas)", color: "var(--text-muted)" }}
    >
      <div className="cadence-card px-5 py-4 text-xs font-mono-tabular" role="status">
        Loading Cadence workspace...
      </div>
    </main>
  );
}
