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

  // Run Next directly: killing an `npx` wrapper leaves the server running and the script hanging.
  const nextBin = path.join("node_modules", "next", "dist", "bin", "next");
  const server = spawn(
    process.execPath,
    [nextBin, "start", "-H", "127.0.0.1", "-p", String(port)],
    {
      env: {
        ...process.env,
        NODE_ENV: "production",
        DATABASE_URL: `pglite://${tmpDir}`,
        APP_URL: baseUrl,
        COOKIE_SECURE: "false",
        ALLOW_SIGNUP: "true",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  let serverLogs = "";
  server.stdout.on("data", (d) => {
    serverLogs += String(d);
  });
  server.stderr.on("data", (d) => {
    serverLogs += String(d);
  });

  try {
    await waitForHealth(baseUrl);

    // 1. Verify all 9 SSR pages render HTTP 200 without banned gradients/glassmorphism
    for (const route of [
      "/login",
      "/signup",
      "/onboarding",
      "/learn",
      "/today",
      "/roadmap",
      "/profile",
      "/practice",
      "/bridge",
      "/settings",
    ]) {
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

    // Verify pre-onboarding fast path returns 200 with plan: null & reason: "onboarding_incomplete"
    const preBootRes = await fetch(`${baseUrl}/api/bootstrap`, {
      headers: { cookie: cookiePair },
    });
    assert(
      preBootRes.status === 200,
      `Pre-onboarding /api/bootstrap returned ${preBootRes.status}`,
    );
    const preBootJson = (await preBootRes.json()) as { plan: unknown; reason?: string };
    assert(
      preBootJson.plan === null && preBootJson.reason === "onboarding_incomplete",
      "Expected pre-onboarding /api/bootstrap to return plan:null and reason:onboarding_incomplete",
    );

    const preTodayRes = await fetch(`${baseUrl}/api/plan/today`, {
      headers: { cookie: cookiePair },
    });
    assert(
      preTodayRes.status === 200,
      `Pre-onboarding /api/plan/today returned ${preTodayRes.status}`,
    );
    const preTodayJson = (await preTodayRes.json()) as { plan: unknown; reason?: string };
    assert(
      preTodayJson.plan === null && preTodayJson.reason === "onboarding_incomplete",
      "Expected pre-onboarding /api/plan/today to return plan:null and reason:onboarding_incomplete",
    );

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

    // Submit a SQL drill or Core CS card via server-side judge (works even when JUDGE_BACKEND=disabled)
    const submitItemId =
      completeJson.plan.items.find(
        (it) => it.item_id.startsWith("sql.") || it.item_id.startsWith("cs."),
      )?.item_id ?? "sql.sf.active_users";
    const submitRes = await fetch(`${baseUrl}/api/judge/submit`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        itemId: submitItemId,
        language: submitItemId.startsWith("sql.") ? "sql" : "core_cs",
        code: submitItemId.startsWith("sql.") ? "SELECT 1;" : "self-check",
        selfReportedPassed: true,
        timerSessionId: "e2e-timer-1",
      }),
    });
    assert(submitRes.status === 200, `POST /api/judge/submit returned ${submitRes.status}`);

    const attRes = await fetch(`${baseUrl}/api/attempts`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        clientEventId: "e2e-att-1",
        itemId: submitItemId,
        elapsedMinutes: 8,
      }),
    });
    assert(attRes.status === 200, `POST /api/attempts returned ${attRes.status}`);

    const profRes = await fetch(`${baseUrl}/api/profile?loopProfileId=systems-backend-loop`, {
      headers: { cookie: cookiePair },
    });
    assert(profRes.status === 200, `GET /api/profile returned ${profRes.status}`);
    const profJson = (await profRes.json()) as {
      skills: unknown[];
      decisions: unknown[];
      evidenceStatus: string;
    };
    assert(
      profJson.skills.length === 140,
      `Expected exactly 140 skills, got ${profJson.skills.length}`,
    );
    assert(profJson.decisions.length >= 1, "Expected logged engine decisions");
    assert(
      profJson.evidenceStatus === "insufficient_signal" || profJson.evidenceStatus === "calibrated",
      "Expected valid evidenceStatus",
    );

    // 3.8: Assert every one of the 140 DAG nodes has at least one item, SQL drill, or Core CS card
    const catRes = await fetch(`${baseUrl}/api/catalog`, {
      headers: { cookie: cookiePair },
    });
    assert(catRes.status === 200, `GET /api/catalog returned ${catRes.status}`);
    const catJson = (await catRes.json()) as {
      dagNodes: Array<{ id: string }>;
      items: Array<{ subskills: string[] }>;
      sqlDrills: Array<{ subskills: string[] }>;
      coreCsCards: Array<{ subskill_id: string }>;
    };
    assert(
      catJson.dagNodes.length === 140,
      `Expected 140 DAG nodes, got ${catJson.dagNodes.length}`,
    );
    const covered = new Set<string>();
    for (const it of catJson.items) for (const s of it.subskills) covered.add(s);
    for (const d of catJson.sqlDrills) for (const s of d.subskills) covered.add(s);
    for (const c of catJson.coreCsCards) covered.add(c.subskill_id);
    const uncovered = catJson.dagNodes.filter((n) => !covered.has(n.id)).map((n) => n.id);
    assert(
      uncovered.length === 0,
      `Empty DAG nodes without content: ${uncovered.slice(0, 5).join(", ")}`,
    );

    // 3. Practice Lab, Bridge Hub & Settings HTTP checks
    const pracRes = await fetch(`${baseUrl}/api/practice`, {
      headers: { cookie: cookiePair },
    });
    assert(pracRes.status === 200, `GET /api/practice returned ${pracRes.status}`);
    const pracJson = (await pracRes.json()) as {
      mistakes: unknown[];
      dueRecallItems: unknown[];
      reviewedCards: unknown[];
      stats: { totalAttempts: number };
    };
    assert(Array.isArray(pracJson.mistakes), "Expected mistakes array");
    assert(Array.isArray(pracJson.dueRecallItems), "Expected dueRecallItems array");
    assert(pracJson.reviewedCards.length >= 1, "Expected >= 1 reviewed card in /api/practice");
    assert(pracJson.stats.totalAttempts >= 1, "Expected >= 1 logged attempt in stats");

    const bridgeGetRes = await fetch(`${baseUrl}/api/bridge`, {
      headers: { cookie: cookiePair },
    });
    assert(bridgeGetRes.status === 200, `GET /api/bridge returned ${bridgeGetRes.status}`);

    const compileRes = await fetch(`${baseUrl}/api/bridge/compile`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ topicQuery: "segment trees" }),
    });
    assert(compileRes.status === 200, `POST /api/bridge/compile returned ${compileRes.status}`);
    const compiledJson = (await compileRes.json()) as {
      request: { prompt_id: string };
      prompt: string;
    };
    assert(
      typeof compiledJson.prompt === "string" && compiledJson.prompt.length > 20,
      "Compiled prompt missing or empty",
    );

    const bundlePayloadJson = JSON.stringify({
      prompt_id: compiledJson.request.prompt_id,
      nodes: [
        {
          id: "user.seg_tree",
          name: "Segment Trees",
          domain: "dsa",
          category: "Trees",
          prerequisites: ["tr.traversals"],
          aliases: ["segment tree", "segtree"],
        },
      ],
      edges: [],
      items: [
        {
          id: "user.seg_tree_1",
          domain: "dsa",
          title: "Range Sum Query Mutable",
          url: "https://leetcode.com/problems/range-sum-query-mutable/",
          subskills: ["user.seg_tree"],
          archetype: "point_update_range_query",
          difficulty_elo: 1650,
          par_minutes: 30,
          tags: ["segment-tree"],
        },
      ],
      cards: [],
      plan_hints: [],
    });

    const dryRunRes = await fetch(`${baseUrl}/api/bridge/import`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ mode: "dry_run", payloadJson: bundlePayloadJson }),
    });
    assert(
      dryRunRes.status === 200,
      `POST /api/bridge/import dry_run returned ${dryRunRes.status}`,
    );

    const commitRes = await fetch(`${baseUrl}/api/bridge/import`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        mode: "commit",
        payloadJson: bundlePayloadJson,
        clientEventId: "e2e-bridge-commit-1",
      }),
    });
    assert(commitRes.status === 200, `POST /api/bridge/import commit returned ${commitRes.status}`);

    const flagRes = await fetch(`${baseUrl}/api/content/flag`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ itemId: firstItemId, reason: "E2E smoke check flag" }),
    });
    assert(flagRes.status === 200, `POST /api/content/flag returned ${flagRes.status}`);

    const settingsGetRes = await fetch(`${baseUrl}/api/settings`, {
      headers: { cookie: cookiePair },
    });
    assert(settingsGetRes.status === 200, `GET /api/settings returned ${settingsGetRes.status}`);

    const settingsPatchRes = await fetch(`${baseUrl}/api/settings`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({
        track_id: "systems-backend",
        loop_profile_id: "systems-backend-loop",
      }),
    });
    assert(
      settingsPatchRes.status === 200,
      `PATCH /api/settings returned ${settingsPatchRes.status}`,
    );

    console.log(
      `OK: E2E smoke passed on ${baseUrl} (9 SSR pages 200, diagnostic->plan->timer->attempt->profile->practice->bridge->settings verified).`,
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
