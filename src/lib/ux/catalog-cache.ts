// src/lib/ux/catalog-cache.ts
//
// The catalog index is cached in localStorage so a warm boot does not refetch it. The old
// code wrote whatever it was given and swallowed every failure, which meant a payload that
// outgrew the quota silently stopped caching and every reload pulled the full body again.
//
// This module owns the size budget and reports the outcome instead of hiding it. A write that
// is skipped or refused removes the stale keys, so the next boot reads a clean miss rather
// than a half-written entry.

const VERSION_KEY = (userId: string) => `cadence-catalog-ver:${userId}`;
const JSON_KEY = (userId: string) => `cadence-catalog-json:${userId}`;

/**
 * Refuse to cache above this many characters. localStorage holds roughly 5M UTF-16 code
 * units per origin in Chrome and less in some mobile browsers, and the origin also keeps
 * saved code and notes; a catalog that has grown past this belongs in IndexedDB.
 */
export const CATALOG_CACHE_BUDGET_CHARS = 1_500_000;

export type CatalogCacheWrite =
  | { ok: true; chars: number }
  | { ok: false; reason: "too_large" | "quota" | "unavailable"; chars?: number };

export interface CatalogCacheStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): CatalogCacheStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function clearKeys(storage: CatalogCacheStorage, userId: string): void {
  try {
    storage.removeItem(VERSION_KEY(userId));
    storage.removeItem(JSON_KEY(userId));
  } catch {
    /* nothing left to do: the keys are unreachable either way */
  }
}

export function readCatalogCache<T>(
  userId: string,
  version: string,
  storage: CatalogCacheStorage | null = defaultStorage(),
): T | null {
  if (!storage) return null;
  try {
    if (storage.getItem(VERSION_KEY(userId)) !== version) return null;
    const raw = storage.getItem(JSON_KEY(userId));
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    clearKeys(storage, userId);
    return null;
  }
}

export function writeCatalogCache(
  userId: string,
  version: string,
  payload: unknown,
  storage: CatalogCacheStorage | null = defaultStorage(),
): CatalogCacheWrite {
  if (!storage) return { ok: false, reason: "unavailable" };

  let serialized: string;
  try {
    serialized = JSON.stringify(payload);
  } catch {
    return { ok: false, reason: "unavailable" };
  }

  if (serialized.length > CATALOG_CACHE_BUDGET_CHARS) {
    clearKeys(storage, userId);
    return { ok: false, reason: "too_large", chars: serialized.length };
  }

  try {
    storage.setItem(JSON_KEY(userId), serialized);
    storage.setItem(VERSION_KEY(userId), version);
    return { ok: true, chars: serialized.length };
  } catch {
    clearKeys(storage, userId);
    return { ok: false, reason: "quota", chars: serialized.length };
  }
}

export function clearCatalogCache(
  userId: string,
  storage: CatalogCacheStorage | null = defaultStorage(),
): void {
  if (!storage) return;
  clearKeys(storage, userId);
}

/** One line per boot, not one per attempt: a quiet cache is better than a console flood. */
export function reportCatalogCacheMiss(write: CatalogCacheWrite): void {
  if (write.ok) return;
  const detail =
    write.reason === "too_large"
      ? `the catalog index is ${write.chars} characters, over the ${CATALOG_CACHE_BUDGET_CHARS} budget`
      : write.reason === "quota"
        ? "localStorage refused the write"
        : "localStorage is unavailable";
  console.warn(`[cadence] catalog cache not written: ${detail}. This boot fetched it instead.`);
}
