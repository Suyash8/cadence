// src/app/api/execute/route.ts — Remote Code Execution Proxy (Piston v2)
// Supports Python, C++, Java, Go via self-hosted Piston v2 (PISTON_URL).
// Starter returns HTTP 402 (use browser WASM Python/SQL); Pro = 50/day, Elite = 250/day.
import { NextResponse } from "next/server";
import { z } from "zod";
import { canAccessFeature } from "@/domain/engine/entitlements";
import {
  getUserEntitlement,
  refundRemoteRun,
  tryConsumeRemoteRun,
} from "@/infrastructure/billing/entitlement-service";
import { authedJsonResponse, jsonResponse, parseJsonBody, requireAuth } from "../_lib/http";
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
  python: { language: "python", version: process.env.PISTON_PYTHON_VERSION ?? "3.10.0", filename: "main.py" },
  cpp: { language: "c++", version: process.env.PISTON_CPP_VERSION ?? "10.2.0", filename: "main.cpp" },
  java: { language: "java", version: process.env.PISTON_JAVA_VERSION ?? "15.0.2", filename: "Main.java" },
  go: { language: "go", version: process.env.PISTON_GO_VERSION ?? "1.16.2", filename: "main.go" },
};

export function getConfiguredPistonUrl(): string {
  return (process.env.PISTON_URL ?? process.env.PISTON_API_URL ?? "").trim();
}

export async function checkPistonAvailability(
  pistonBase: string = getConfiguredPistonUrl(),
  timeoutMs = 2000,
): Promise<{ configured: boolean; reachable: boolean; availableLanguages: Array<"python" | "cpp" | "java" | "go"> }> {
  if (!pistonBase) {
    return { configured: false, reachable: false, availableLanguages: ["python"] };
  }
  try {
    const res = await fetch(`${pistonBase.replace(/\/$/, "")}/api/v2/runtimes`, {
      method: "GET",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      return { configured: true, reachable: false, availableLanguages: ["python"] };
    }
    const runtimes = (await res.json()) as Array<{ language?: string; aliases?: string[] }>;
    const names = new Set<string>();
    for (const r of Array.isArray(runtimes) ? runtimes : []) {
      if (r.language) names.add(r.language.toLowerCase());
      for (const a of r.aliases ?? []) names.add(a.toLowerCase());
    }
    const langs: Array<"python" | "cpp" | "java" | "go"> = ["python"];
    if (names.has("c++") || names.has("cpp") || names.has("gcc") || names.has("g++")) langs.push("cpp");
    if (names.has("java")) langs.push("java");
    if (names.has("go") || names.has("golang")) langs.push("go");
    return { configured: true, reachable: true, availableLanguages: langs };
  } catch {
    return { configured: true, reachable: false, availableLanguages: ["python"] };
  }
}

export async function GET(): Promise<Response> {
  const status = await checkPistonAvailability();
  return jsonResponse(status);
}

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

  const pistonBase = getConfiguredPistonUrl();
  if (!pistonBase) {
    return NextResponse.json(
      {
        code: "SANDBOX_NOT_CONFIGURED",
        error: "Code execution is not configured on this instance.",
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
          error: "Code execution is not configured on this instance.",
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
        error: "Code execution is not configured on this instance.",
        usedToday: Math.max(0, quota.usedAfter - 1),
        limitToday: entitlement.remoteRunsLimit,
      },
      { status: 503 },
    );
  }
}
