import { describe, expect, it } from "vitest";
import {
  CATALOG_CACHE_BUDGET_CHARS,
  clearCatalogCache,
  readCatalogCache,
  writeCatalogCache,
  type CatalogCacheStorage,
} from "../../src/lib/ux/catalog-cache";

function memoryStorage(limit = Infinity): CatalogCacheStorage & { dump(): Record<string, string> } {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      let total = v.length;
      for (const [key, value] of data) if (key !== k) total += value.length;
      if (total > limit) {
        const err = new Error("QuotaExceededError");
        err.name = "QuotaExceededError";
        throw err;
      }
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
    dump: () => Object.fromEntries(data),
  };
}

describe("catalog cache", () => {
  it("round-trips a payload under the budget", () => {
    const storage = memoryStorage();
    const write = writeCatalogCache("u1", "v1", { items: [1, 2, 3] }, storage);
    expect(write.ok).toBe(true);
    expect(readCatalogCache<{ items: number[] }>("u1", "v1", storage)).toEqual({
      items: [1, 2, 3],
    });
  });

  it("misses when the catalog version moved", () => {
    const storage = memoryStorage();
    writeCatalogCache("u1", "v1", { items: [1] }, storage);
    expect(readCatalogCache("u1", "v2", storage)).toBeNull();
  });

  it("refuses a payload over the budget and clears the stale entry", () => {
    const storage = memoryStorage();
    writeCatalogCache("u1", "v1", { items: ["old"] }, storage);
    const huge = { blob: "x".repeat(CATALOG_CACHE_BUDGET_CHARS + 1) };
    const write = writeCatalogCache("u1", "v2", huge, storage);
    expect(write.ok).toBe(false);
    if (write.ok) throw new Error("unreachable");
    expect(write.reason).toBe("too_large");
    // The old entry is gone, so the next boot reads a clean miss instead of a half-write.
    expect(storage.dump()).toEqual({});
  });

  it("reports a quota failure and leaves no version key behind", () => {
    const storage = memoryStorage(50);
    const write = writeCatalogCache("u1", "v1", { blob: "x".repeat(200) }, storage);
    expect(write.ok).toBe(false);
    if (write.ok) throw new Error("unreachable");
    expect(write.reason).toBe("quota");
    expect(storage.dump()).toEqual({});
  });

  it("clears both keys on request", () => {
    const storage = memoryStorage();
    writeCatalogCache("u1", "v1", { items: [] }, storage);
    clearCatalogCache("u1", storage);
    expect(storage.dump()).toEqual({});
  });

  it("treats unparseable JSON as a miss and drops it", () => {
    const storage = memoryStorage();
    storage.setItem("cadence-catalog-ver:u1", "v1");
    storage.setItem("cadence-catalog-json:u1", "{not json");
    expect(readCatalogCache("u1", "v1", storage)).toBeNull();
    expect(storage.dump()).toEqual({});
  });
});
