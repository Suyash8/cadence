import fs from "node:fs";
import path from "node:path";
import { DsaProblemPackSchema } from "../src/infrastructure/content/schemas";

const LEETCODE_GRAPHQL_URL = "https://leetcode.com/graphql";
const REQUEST_DELAY_MS = 350;
const MAX_RETRIES = 3;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function checkLeetCodeSlug(slug: string): Promise<boolean> {
  for (let attempt = 0; attempt < MAX_RETRIES; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(LEETCODE_GRAPHQL_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "user-agent": "CadenceContentVerifier/1.0",
        },
        body: JSON.stringify({
          query:
            "query questionTitle($titleSlug: String!) { question(titleSlug: $titleSlug) { titleSlug title } }",
          variables: { titleSlug: slug },
        }),
        signal: controller.signal,
      });
      if (res.status === 429 || res.status >= 500) {
        clearTimeout(timeout);
        if (attempt + 1 < MAX_RETRIES) {
          await sleep(1000 * Math.pow(2, attempt));
          continue;
        }
        return false;
      }
      if (!res.ok) return false;
      const json = (await res.json()) as { data?: { question?: { titleSlug?: string } | null } };
      return json.data?.question?.titleSlug === slug;
    } catch {
      if (attempt + 1 < MAX_RETRIES) {
        await sleep(1000 * Math.pow(2, attempt));
        continue;
      }
      return false;
    } finally {
      clearTimeout(timeout);
    }
  }
  return false;
}

async function main(): Promise<void> {
  const filePath = path.join(process.cwd(), "content", "packs", "dsa-problems.json");
  const pack = DsaProblemPackSchema.parse(JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown);

  let verifiedCount = 0;
  let failedCount = 0;
  const nowIso = new Date().toISOString();

  for (const item of pack.items) {
    if (item.verified_at !== null) continue;
    const ok = await checkLeetCodeSlug(item.slug);
    if (ok) {
      item.verified_at = nowIso;
      verifiedCount += 1;
    } else {
      failedCount += 1;
      console.warn(`UNVERIFIED SLUG: ${item.id} (${item.slug})`);
    }
    await sleep(REQUEST_DELAY_MS);
  }

  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(pack, null, 2)}\n`);
  fs.renameSync(tmpPath, filePath);
  console.log(`Live verification finished: verified=${verifiedCount}, unverified=${failedCount}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
