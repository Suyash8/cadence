import type { CadenceDb } from "../db/client";
import { createPostgresRepositories } from "./postgres-repositories";
import type { PerUserRepositories } from "./types";

export const PER_USER_REPOSITORY_KEYS: ReadonlyArray<keyof PerUserRepositories> = [
  "telemetry",
  "skills",
  "items",
  "plans",
  "snapshot",
  "decisions",
  "bridge",
  "userContent",
  "timer",
  "userData",
] as const;

export function createPerUserRepositories(db: CadenceDb): PerUserRepositories {
  return createPostgresRepositories(db);
}
