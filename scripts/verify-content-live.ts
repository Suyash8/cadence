import fs from "node:fs";
import path from "node:path";
import { DsaProblemPackSchema } from "../src/infrastructure/content/schemas";

const LEETCODE_GRAPHQL_URL = "https://leetcode.com/graphql";

async function checkLeetCodeSlug(slug: string): Promise<boolean> {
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
    if (!res.ok) return false;
    const json = (await res.json()) as { data?: { question?: { titleSlug?: string } | null } };
    return json.data?.question?.titleSlug === slug;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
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
  }

  fs.writeFileSync(filePath, `${JSON.stringify(pack, null, 2)}\n`);
  console.log(`Live verification finished: verified=${verifiedCount}, unverified=${failedCount}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
