// src/app/api/execute/route.ts — Remote C++ / Java / Go Execution Proxy (Piston v2)
// Starter returns HTTP 402 (use browser WASM Python/SQL); Pro = 50/day, Elite = 250/day.
import { NextResponse } from "next/server";
import { z } from "zod";
import { canAccessFeature } from "@/domain/engine/entitlements";
import {
  getUserEntitlement,
  refundRemoteRun,
  tryConsumeRemoteRun,
} from "@/infrastructure/billing/entitlement-service";
import { authedJsonResponse, parseJsonBody, requireAuth } from "../_lib/http";
import { resolveAppContext } from "../_lib/runtime";

const ExecuteBodySchema = z
  .object({
    language: z.enum(["cpp", "java", "go"]),
    code: z.string().min(1).max(32_768),
    stdin: z.string().max(16_384).default(""),
  })
  .strict();

const PISTON_RUNTIMES: Record<"cpp" | "java" | "go", { language: string; version: string; filename: string }> = {
  cpp: { language: "c++", version: process.env.PISTON_CPP_VERSION ?? "10.2.0", filename: "main.cpp" },
  java: { language: "java", version: process.env.PISTON_JAVA_VERSION ?? "15.0.2", filename: "Main.java" },
  go: { language: "go", version: process.env.PISTON_GO_VERSION ?? "1.16.2", filename: "main.go" },
};

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(req, ExecuteBodySchema);
  if (!parsed.ok) return parsed.response;

  const entitlement = await getUserEntitlement(ctx.db.orm, auth.session.userId);
  if (!canAccessFeature(entitlement.tier, "remote_code_sandbox")) {
    return NextResponse.json(
      {
        code: "ENTITLEMENT_REQUIRED",
        requiredTier: "pro",
        feature: "remote_code_sandbox",
        message:
          "Remote C++, Java, and Go execution is included in Cadence Pro (50/day) and Elite (250/day). Starter includes browser WASM Python & SQL.",
        upgradeUrl: "/pricing",
      },
      { status: 402 },
    );
  }

  const quota = await tryConsumeRemoteRun(
    ctx.db.orm,
    auth.session.userId,
    entitlement.remoteRunsLimit,
  );
  if (!quota.allowed) {
    return NextResponse.json(
      {
        code: "DAILY_SANDBOX_LIMIT",
        requiredTier: "elite",
        message: `Daily remote sandbox limit reached (${entitlement.remoteRunsLimit}/${entitlement.remoteRunsLimit}).`,
        upgradeUrl: "/pricing",
      },
      { status: 402 },
    );
  }

  const runtime = PISTON_RUNTIMES[parsed.data.language];
  const pistonBase = process.env.PISTON_URL ?? process.env.PISTON_API_URL ?? "http://piston:2000";

  try {
    const res = await fetch(`${pistonBase.replace(/\/$/, "")}/api/v2/execute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        language: runtime.language,
        version: runtime.version,
        files: [{ name: runtime.filename, content: parsed.data.code }],
        stdin: parsed.data.stdin ?? "",
        run_timeout: 2000,
        compile_timeout: 5000,
        run_memory_limit: 268_435_456,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      await refundRemoteRun(ctx.db.orm, auth.session.userId);
      return NextResponse.json(
        { error: "Remote sandbox runner unavailable.", status: res.status },
        { status: 502 },
      );
    }

    const out = (await res.json()) as {
      compile?: { stdout?: string; stderr?: string; code?: number };
      run?: { stdout?: string; stderr?: string; code?: number; signal?: string | null };
    };

    const compileErr = out.compile?.stderr ?? "";
    const runOut = out.run?.stdout ?? "";
    const runErr = out.run?.stderr ?? "";
    const ok = (out.compile?.code ?? 0) === 0 && (out.run?.code ?? 0) === 0;

    return authedJsonResponse(auth, {
      ok,
      stdout: runOut,
      stderr: compileErr || runErr,
      signal: out.run?.signal ?? null,
      usedToday: quota.usedAfter,
      limitToday: entitlement.remoteRunsLimit,
    });
  } catch {
    await refundRemoteRun(ctx.db.orm, auth.session.userId);
    return NextResponse.json(
      {
        error: "Remote sandbox host unreachable. Ensure PISTON_URL is running.",
        usedToday: Math.max(0, quota.usedAfter - 1),
        limitToday: entitlement.remoteRunsLimit,
      },
      { status: 503 },
    );
  }
}
