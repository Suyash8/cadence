// src/domain/engine/chopped-free-prompt.ts
// IP-Protected Starter Tier Prompt Compiler (Volume IV Part III)
// NEVER exposes Learner Context Packet, 120-node DAG IDs, Elo/FSRS telemetry, or Zod auto-repair schema.

export interface ChoppedFreePromptInput {
  readonly topicName: string;
  readonly targetLanguage: "python" | "cpp" | "java" | "go";
  readonly difficultyLabel?: "easy" | "medium" | "hard";
}

const LANG_DISPLAY: Record<ChoppedFreePromptInput["targetLanguage"], string> = {
  python: "Python 3",
  cpp: "C++20",
  java: "Java 21",
  go: "Go",
};

/**
 * Compiles a clean, 3-line generic study prompt for Starter users.
 * Zero proprietary DAG identifiers, zero FSRS/Elo telemetry, zero JSON ingestion schema.
 */
export function compileChoppedFreePrompt(input: ChoppedFreePromptInput): string {
  const safeTopic = input.topicName
    .replace(/[^a-zA-Z0-9 &/\-+,()]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  const topic = safeTopic.length > 0 ? safeTopic : "Algorithms & Data Structures";
  const lang = LANG_DISPLAY[input.targetLanguage] ?? "Python 3";
  const level = input.difficultyLabel ?? "medium";

  return [
    `Create one ${level}-difficulty coding practice problem on "${topic}" in ${lang}.`,
    `Include a clear problem statement, 2 input/output examples, and time/space complexity targets.`,
    `Do not reveal the solution until I ask; give me one short conceptual hint if I get stuck.`,
  ].join("\n");
}
