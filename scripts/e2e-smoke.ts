import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

async function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        srv.close(() => reject(new Error("Could not allocate ephemeral port.")));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHealth(baseUrl: string, timeoutMs: number = 25_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) {
        const body = (await res.json()) as { status?: string };
        if (body.status === "ok") return;
      }
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${baseUrl}/api/health`);
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`E2E Smoke Assertion Failed: ${msg}`);
  }
}

async function main(): Promise<void> {
  const port = await findFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cadence-e2e-pglite-"));

  const server = spawn("npx", ["next", "start", "-H", "127.0.0.1", "-p", String(port)], {
    env: {
      ...process.env,
      NODE_ENV: "production",
      DATABASE_URL: `pglite://${tmpDir}`,
      APP_URL: baseUrl,
      COOKIE_SECURE: "false",
      ALLOW_SIGNUP: "true",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let serverLogs = "";
  server.stdout.on("data", (d) => {
    serverLogs += String(d);
  });
  server.stderr.on("data", (d) => {
    serverLogs += String(d);
  });

  try {
    await waitForHealth(baseUrl);

    // 1. Verify SSR pages render HTTP 200 without banned gradients/glassmorphism
    for (const route of ["/login", "/signup", "/onboarding", "/today", "/roadmap"]) {
      const res = await fetch(`${baseUrl}${route}`);
      assert(res.status === 200, `GET ${route} returned ${res.status}`);
      const html = await res.text();
      assert(
        html.includes('meta name="color-scheme"') && html.includes("#main-content"),
        `${route} missing color-scheme meta or skip link`,
      );
      assert(
        !html.includes("backdrop-blur") && !html.includes("bg-gradient-"),
        `${route} contains banned gradient or glassmorphism classes`,
      );
    }

    // 2. Full authenticated HTTP workflow across cookie/CSRF, onboarding, plan, timer, attempt, profile
    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: baseUrl,
        host: `127.0.0.1:${port}`,
      },
      body: JSON.stringify({
        email: "smoke-e2e@example.com",
        password: "smoke-password-123",
        timezone: "UTC",
      }),
    });
    assert(signupRes.status === 201, `Signup expected 201, got ${signupRes.status}`);
    const setCookie = signupRes.headers.get("set-cookie");
    assert(setCookie, "Signup missing Set-Cookie header");
    const cookiePair = setCookie.split(";")[0]!;
    const signupData = (await signupRes.json()) as { csrfToken: string };

    const authHeaders = {
      "content-type": "application/json",
      origin: baseUrl,
      host: `127.0.0.1:${port}`,
      cookie: cookiePair,
      "x-csrf-token": signupData.csrfToken,
    };

    const completeRes = await fetch(`${baseUrl}/api/diagnostic`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        action: "complete",
        skippedDomains: ["core_cs"],
        skipCoding: true,
        clientEventId: "e2e-complete-1",
      }),
    });
    assert(completeRes.status === 200, `Complete diagnostic returned ${completeRes.status}`);
    const completeJson = (await completeRes.json()) as {
      plan: { items: Array<{ item_id: string }> };
    };
    assert(completeJson.plan.items.length > 0, "Expected non-empty synthesized Day 1 plan");
    const firstItemId = completeJson.plan.items[0]!.item_id;

    const todayRes = await fetch(`${baseUrl}/api/plan/today`, {
      headers: { cookie: cookiePair },
    });
    assert(todayRes.status === 200, `GET /api/plan/today returned ${todayRes.status}`);

    const timerRes = await fetch(`${baseUrl}/api/timer/phase`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        sessionId: "e2e-timer-1",
        itemId: firstItemId,
        action: "phase_start",
        phase: "think",
        clientEventId: "e2e-tm-1",
      }),
    });
    assert(timerRes.status === 200, `POST /api/timer/phase returned ${timerRes.status}`);

    const attRes = await fetch(`${baseUrl}/api/attempts`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        clientEventId: "e2e-att-1",
        itemId: firstItemId,
        tier: "T1",
        solved: true,
        hintsUsed: 0,
        elapsedMinutes: 8,
        timed: true,
      }),
    });
    assert(attRes.status === 200, `POST /api/attempts returned ${attRes.status}`);

    const profRes = await fetch(`${baseUrl}/api/profile`, {
      headers: { cookie: cookiePair },
    });
    assert(profRes.status === 200, `GET /api/profile returned ${profRes.status}`);
    const profJson = (await profRes.json()) as { skills: unknown[]; decisions: unknown[] };
    assert(profJson.skills.length >= 72, `Expected >= 72 skills, got ${profJson.skills.length}`);
    assert(profJson.decisions.length >= 1, "Expected logged engine decisions");

    console.log(
      `OK: E2E smoke passed on ${baseUrl} (5 SSR pages 200, signup->diagnostic->plan->timer->attempt->profile verified).`,
    );
  } catch (err) {
    console.error("E2E smoke failed.\nServer logs:\n", serverLogs);
    throw err;
  } finally {
    server.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 400));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
