// Runs one learner query in its own thread, so a runaway statement can be terminated without
// blocking the request thread. One worker per submission; nothing is shared between users.
import { parentPort, workerData } from "node:worker_threads";

const MAX_ROWS = 10_000;

try {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  await db.exec(workerData.schemaSql);
  await db.exec(workerData.seedSql);
  parentPort.postMessage({ type: "ready" });
  const res = await db.query(workerData.userSql);
  if (res.rows.length > MAX_ROWS) {
    throw new Error(`The query returned more than ${MAX_ROWS} rows.`);
  }
  parentPort.postMessage({
    type: "result",
    fields: res.fields.map((f) => f.name),
    rows: res.rows,
  });
} catch (err) {
  parentPort.postMessage({ type: "error", message: String((err && err.message) || err) });
}
