import { ENGINE_VERSION } from "@/domain/engine";
import { jsonResponse } from "../_lib/http";
import { resolveAppContext } from "../_lib/runtime";

export async function GET(req: Request): Promise<Response> {
  try {
    const ctx = await resolveAppContext(req);
    await ctx.db.execSql("SELECT 1");
    return jsonResponse({
      status: "ok",
      engine_version: ENGINE_VERSION,
      timestamp: ctx.clock.nowMs(),
    });
  } catch {
    return jsonResponse({ status: "unhealthy" }, 503);
  }
}
