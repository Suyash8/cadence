// src/app/api/execute/route.ts — Remote Code Execution Proxy (Piston v2)
// Supports Python, C++, Java, Go via self-hosted Piston v2 (PISTON_URL).
// Starter returns HTTP 402 (use browser WASM Python/SQL); Pro = 50/day, Elite = 250/day.
import { buildApiRateLimitKey } from "@/infrastructure/auth/rate-limiter";
import { NextResponse } from "next/server";
import { z } from "zod";
import { canAccessFeature } from "@/domain/engine/entitlements";
import {
  getUserEntitlement,
  refundRemoteRun,
  tryConsumeRemoteRun,
} from "@/infrastructure/billing/entitlement-service";
import {
  executePythonScriptInWasm,
  probeJudgeBackend,
  resolveJudgeBackend,
} from "@/infrastructure/sandbox/server-judge";
import { authedJsonResponse, parseJsonBody, enforceApiRateLimit, requireAuth } from "../_lib/http";
import { resolveAppContext } from "../_lib/runtime";

const ExecuteBodySchema = z
  .object({
    language: z.enum(["python", "cpp", "java", "go"]),
    code: z.string().min(1).max(32_768),
    stdin: z.string().max(16_384).default(""),
  })
  .strict();

const PISTON_RUNTIMES: Record<
  "python" | "cpp" | "java" | "go",
  { language: string; version: string; filename: string }
> = {
  python: {
    language: "python",
    version: process.env.PISTON_PYTHON_VERSION ?? "3.10.0",
    filename: "main.py",
  },
  cpp: {
    language: "c++",
    version: process.env.PISTON_CPP_VERSION ?? "10.2.0",
    filename: "main.cpp",
  },
  java: {
    language: "java",
    version: process.env.PISTON_JAVA_VERSION ?? "15.0.2",
    filename: "Main.java",
  },
  go: { language: "go", version: process.env.PISTON_GO_VERSION ?? "1.16.2", filename: "main.go" },
};

export function getConfiguredPistonUrl(): string {
  const { backend, url } = resolveJudgeBackend();
  return backend === "disabled" ? "" : url;
}

let cachedProbe: {
  value: Awaited<ReturnType<typeof probeJudgeBackend>>;
  expiresAt: number;
} | null = null;

export async function checkPistonAvailability(_pistonBase?: string, timeoutMs = 2000) {
  const now = Date.now();
  if (cachedProbe && cachedProbe.expiresAt > now) {
    return cachedProbe.value;
  }
  const value = await probeJudgeBackend(process.env, timeoutMs);
  cachedProbe = { value, expiresAt: now + 30_000 };
  return value;
}

export async function GET(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: false });
  if (!auth.ok) return auth.response;

  const status = await checkPistonAvailability();
  return authedJsonResponse(auth, status);
}

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

  const limited = await enforceApiRateLimit(
    ctx,
    buildApiRateLimitKey("execute", auth.session.userId),
    30,
  );
  if (limited) return limited;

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
          "C++, Java and Go run on our servers. Pro includes 50 runs a day, Elite 250. Starter includes Python and SQL in the browser.",
        upgradeUrl: "/pricing",
      },
      { status: 402 },
    );
  }

  const { backend } = resolveJudgeBackend();
  const pistonBase = getConfiguredPistonUrl();

  // The in-process WebAssembly backend has no toolchain, so it can only take Python. Saying so is
  // better than letting the request fall through to a Piston host that is not there.
  if (backend === "wasm" && parsed.data.language !== "python") {
    return NextResponse.json(
      {
        code: "SANDBOX_LANGUAGE_UNSUPPORTED",
        error: `${parsed.data.language === "cpp" ? "C++" : parsed.data.language === "java" ? "Java" : "Go"} needs a Piston host. This deployment runs Python and SQL in WebAssembly.`,
        languages: ["python"],
      },
      { status: 503 },
    );
  }

  if (backend !== "wasm" && !pistonBase) {
    return NextResponse.json(
      {
        code: "SANDBOX_NOT_CONFIGURED",
        error: "Code execution is not set up on this deployment.",
      },
      { status: 503 },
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

  if (backend === "wasm") {
    const run = await executePythonScriptInWasm({
      code: parsed.data.code,
      stdin: parsed.data.stdin ?? "",
      timeoutMs: 2000,
    });
    return authedJsonResponse(auth, {
      ok: run.ok,
      stdout: run.stdout,
      stderr: run.stderr,
      signal: run.signal,
      usedToday: quota.usedAfter,
      limitToday: entitlement.remoteRunsLimit,
    });
  }

  const runtime = PISTON_RUNTIMES[parsed.data.language];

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
        {
          code: "SANDBOX_UNAVAILABLE",
          error: "Code execution is not set up on this deployment.",
          status: res.status,
        },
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
        code: "SANDBOX_UNREACHABLE",
        error: "Code execution is not set up on this deployment.",
        usedToday: Math.max(0, quota.usedAfter - 1),
        limitToday: entitlement.remoteRunsLimit,
      },
      { status: 503 },
    );
  }
}
