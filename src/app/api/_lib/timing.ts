// src/app/api/_lib/timing.ts
// Lightweight Server-Timing collector for hot API routes.

export interface TimingEntry {
  name: string;
  durMs: number;
}

export class ServerTiming {
  private readonly entries: TimingEntry[] = [];

  record(name: string, startMs: number): void {
    const durMs = Math.max(0, performance.now() - startMs);
    this.entries.push({ name, durMs });
  }

  start(name: string): () => void {
    const t0 = performance.now();
    return () => {
      this.record(name, t0);
    };
  }

  headerValue(): string {
    return this.entries.map((e) => `${e.name};dur=${e.durMs.toFixed(1)}`).join(", ");
  }

  apply(res: Response): Response {
    const val = this.headerValue();
    if (val) {
      res.headers.set("Server-Timing", val);
    }
    return res;
  }
}
