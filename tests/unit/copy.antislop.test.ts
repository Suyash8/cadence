// tests/unit/copy.antislop.test.ts — Editorial Voice & Anti-Slop Gate
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";

const BANNED_DICTIONARY_PATTERNS = [
  /supercharge/i,
  /you've got this/i,
  /unlock your full potential/i,
  /oops!/i,
  /awesome job/i,
  /great job/i,
  /crushed it/i,
  /\bPROVISIONAL\b/,
  /\bexecution_verified\b/,
  /\bbkt_p_known\b/,
];

const BANNED_SOURCE_PATTERNS = [
  /\bsupercharge\b/i,
  /\bseamless\b/i,
  /\bempower\b/i,
  /\bnext level\b/i,
  /\bworld class\b/i,
  /\bcutting edge\b/i,
  /\bgame chang/i,
  /\bcomprehensive\b/i,
  /\bholistic\b/i,
  /\bdelve\b/i,
  /\bfoster\b/i,
  /\becosystem\b/i,
  /\brevolutionis/i,
  /EXECUTIVE TELEMETRY/,
  /Dead edge in the graph/,
  /Zero-loss guarantee/i,
  /Cadence Labs Adaptive Engine/,
  /\b1-Click\b/,
];

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walkTsFiles(full));
    } else if (full.endsWith(".ts") || full.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
}

describe("Cadence Editorial Voice & Anti-Slop Gate", () => {
  it("dictionary contains zero banned AI-slop phrases, zero raw internal enums, and zero exclamation marks", () => {
    for (const [key, value] of Object.entries(WORKSPACE_COPY)) {
      for (const rx of BANNED_DICTIONARY_PATTERNS) {
        expect(value, `Violation in copy key "${key}"`).not.toMatch(rx);
      }
      expect(value, `Exclamation mark banned in workspace key "${key}"`).not.toContain("!");
    }
  });

  it("src/app and src/components contain zero banned hype/slop or removed legacy phrases", () => {
    const root = process.cwd();
    const files = [
      ...walkTsFiles(path.join(root, "src", "app")),
      ...walkTsFiles(path.join(root, "src", "components")),
    ];
    const violations: string[] = [];
    for (const file of files) {
      const text = stripComments(readFileSync(file, "utf8"));
      for (const rx of BANNED_SOURCE_PATTERNS) {
        const match = text.match(rx);
        if (match) {
          violations.push(`${path.relative(root, file)}: matched ${rx} ("${match[0]}")`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
