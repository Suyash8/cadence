import { describe, expect, it, vi } from "vitest";
import { sqlExecutorIsAlive, type SqlExecutor } from "@/app/_components/sql-runner-utils";

class FakeWorker {
  static spawned = 0;
  static last: FakeWorker | null = null;
  listeners = new Map<string, Array<(ev: unknown) => void>>();
  posted: unknown[] = [];
  terminated = false;
  constructor(public url: string) {
    FakeWorker.spawned += 1;
    FakeWorker.last = this;
  }
  addEventListener(type: string, fn: (ev: unknown) => void) {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  removeEventListener(type: string, fn: (ev: unknown) => void) {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((f) => f !== fn),
    );
  }
  postMessage(msg: unknown) {
    this.posted.push(msg);
  }
  terminate() {
    this.terminated = true;
  }
  emit(type: string, ev: unknown) {
    for (const fn of this.listeners.get(type) ?? []) fn(ev);
  }
}

describe("a crashed in-browser runtime recovers on the next run", () => {
  it("throws away a Python worker that reported a fatal interpreter error", async () => {
    vi.resetModules();
    const g = globalThis as unknown as { Worker: unknown };
    g.Worker = FakeWorker as unknown;
    const wasm = await import("@/lib/sandbox/wasm-client");
    FakeWorker.spawned = 0;

    const first = wasm.runPythonInWasm("print(1)", 1000);
    const w1 = FakeWorker.last!;
    const sent = w1.posted[0] as { id: number };
    w1.emit("message", {
      data: { id: sent.id, type: "RUN_RESULT", ok: false, stderr: "Aborted()", fatal: true },
    });
    const res = await first;
    expect(res.ok).toBe(false);
    expect(w1.terminated).toBe(true);

    // The next run has to start from a fresh worker, not the dead one.
    const second = wasm.runPythonInWasm("print(2)", 1000);
    const w2 = FakeWorker.last!;
    expect(w2).not.toBe(w1);
    const sent2 = w2.posted[0] as { id: number };
    w2.emit("message", {
      data: { id: sent2.id, type: "RUN_RESULT", ok: true, stdout: "2", stderr: "" },
    });
    expect((await second).ok).toBe(true);
  });

  it("throws away a worker that failed to boot instead of waiting on it", async () => {
    vi.resetModules();
    const g = globalThis as unknown as { Worker: unknown };
    g.Worker = FakeWorker as unknown;
    const wasm = await import("@/lib/sandbox/wasm-client");

    const run = wasm.runPythonInWasm("print(1)", 1000);
    const w = FakeWorker.last!;
    const sent = w.posted[0] as { id: number };
    w.emit("message", { data: { id: sent.id, type: "ERROR", error: "importScripts failed" } });
    const res = await run;
    expect(res.ok).toBe(false);
    expect(w.terminated).toBe(true);
  });
});

describe("a crashed SQL executor is told apart from a bad query", () => {
  it("reports a live executor as alive", async () => {
    const db = {
      exec: async () => undefined,
      query: async () => ({ rows: [{ ok: 1 }] }),
    } as unknown as SqlExecutor;
    expect(await sqlExecutorIsAlive(db)).toBe(true);
  });

  it("reports an executor that throws on SELECT 1 as dead", async () => {
    const db = {
      exec: async () => undefined,
      query: async () => {
        throw new Error("RuntimeError: Aborted()");
      },
    } as unknown as SqlExecutor;
    expect(await sqlExecutorIsAlive(db)).toBe(false);
  });
});
