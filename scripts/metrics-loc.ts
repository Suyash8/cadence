import fs from "node:fs";
import path from "node:path";

const SRC_ROOT = path.join(process.cwd(), "src");
const LAYERS = ["domain", "application", "infrastructure", "app"] as const;
type LayerName = (typeof LAYERS)[number];

function walkSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkSourceFiles(full));
    } else if (
      /\.(ts|tsx)$/.test(entry.name) &&
      !entry.name.endsWith(".d.ts") &&
      !entry.name.includes(".test.")
    ) {
      out.push(full);
    }
  }
  return out;
}

function countNonEmptyNonCommentLines(filePath: string): number {
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  let count = 0;
  let inBlockComment = false;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (inBlockComment) {
      if (line.includes("*/")) {
        inBlockComment = false;
      }
      continue;
    }
    if (line.startsWith("//")) continue;
    if (line.startsWith("/*")) {
      if (!line.includes("*/")) {
        inBlockComment = true;
      }
      continue;
    }
    count += 1;
  }

  return count;
}

function main(): void {
  const files = walkSourceFiles(SRC_ROOT);
  const byLayer: Record<LayerName, number> = {
    domain: 0,
    application: 0,
    infrastructure: 0,
    app: 0,
  };
  let otherLoc = 0;

  for (const file of files) {
    const rel = path.relative(SRC_ROOT, file);
    const firstSeg = rel.split(path.sep)[0];
    const loc = countNonEmptyNonCommentLines(file);
    if (firstSeg && (LAYERS as readonly string[]).includes(firstSeg)) {
      byLayer[firstSeg as LayerName] += loc;
    } else {
      otherLoc += loc;
    }
  }

  const totalLoc =
    byLayer.domain + byLayer.application + byLayer.infrastructure + byLayer.app + otherLoc;
  const nonUiLoc = byLayer.domain + byLayer.application + byLayer.infrastructure;
  const domainTotalPct = totalLoc > 0 ? (byLayer.domain / totalLoc) * 100 : 0;
  const domainNonUiPct = nonUiLoc > 0 ? (byLayer.domain / nonUiLoc) * 100 : 0;
  const targetStatus = domainTotalPct >= 35 ? "TARGET_MET" : "BELOW_35_PCT_TARGET";

  console.log("Cadence non-test source LOC (excluding blanks and comment-only lines):");
  for (const layer of LAYERS) {
    const pct = totalLoc > 0 ? (byLayer[layer] / totalLoc) * 100 : 0;
    console.log(
      `  src/${layer.padEnd(14)} ${String(byLayer[layer]).padStart(6)} LOC  (${pct.toFixed(2)}%)`,
    );
  }
  if (otherLoc > 0) {
    console.log(`  src/(other)        ${String(otherLoc).padStart(6)} LOC`);
  }
  console.log(`  TOTAL              ${String(totalLoc).padStart(6)} LOC`);
  console.log(
    `  domain / non-UI    ${domainNonUiPct.toFixed(2)}% (${byLayer.domain} / ${nonUiLoc} LOC)`,
  );
  console.log(`  domain / total     ${domainTotalPct.toFixed(2)}% [${targetStatus}]`);
}

main();
