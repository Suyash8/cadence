import path from "node:path";
import { Worker } from "node:worker_threads";

const BOOT_TIMEOUT_MS = 20_000;
export const SQL_QUERY_TIMEOUT_MS = 5_000;

export type SqlWorkerResult =
  | { status: "ok"; fields: string[]; rows: Record<string, unknown>[] }
  | { status: "error"; message: string }
  | { status: "timeout" }
  | { status: "unavailable"; message: string };

export function runSqlInWorker(params: {
  schemaSql: string;
  seedSql: string;
  userSql: string;
  timeoutMs?: number;
}): Promise<SqlWorkerResult> {
  const script = path.join(process.cwd(), "src/infrastructure/sandbox/sql-judge-worker.mjs");
  // Reached through an alias so the bundler does not rewrite it into a static asset import.
  const WorkerConstructor: typeof Worker = Worker;
  const worker = new WorkerConstructor(script, {
    env: {},
    workerData: { schemaSql: params.schemaSql, seedSql: params.seedSql, userSql: params.userSql },
  });
  return new Promise((resolve) => {
    let ready = false;
    let settled = false;
    const finish = (result: SqlWorkerResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      resolve(result);
    };
    let timer = setTimeout(
      () => finish({ status: "unavailable", message: "The SQL runtime did not start." }),
      BOOT_TIMEOUT_MS,
    );
    worker.on("message", (msg) => {
      if (msg.type === "ready") {
        ready = true;
        clearTimeout(timer);
        timer = setTimeout(
          () => finish({ status: "timeout" }),
          params.timeoutMs ?? SQL_QUERY_TIMEOUT_MS,
        );
      } else if (msg.type === "result") {
        finish({ status: "ok", fields: msg.fields, rows: msg.rows });
      } else {
        finish(
          ready
            ? { status: "error", message: msg.message }
            : { status: "unavailable", message: msg.message },
        );
      }
    });
    worker.on("error", (err: Error) => finish({ status: "unavailable", message: err.message }));
    worker.on("exit", () => finish({ status: "unavailable", message: "The SQL runtime exited." }));
  });
}
