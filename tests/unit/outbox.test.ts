import { describe, expect, it } from "vitest";
import { enqueueRating, flushRatings } from "@/lib/ux/outbox";

function memory() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}
const entry = (id: string) => ({ submission: null, attempt: { clientEventId: id, itemId: "i" } });

describe("rating outbox", () => {
  it("keeps ratings while offline and sends each once when back", async () => {
    const store = memory();
    enqueueRating(store, "u", entry("a"));
    enqueueRating(store, "u", entry("a"));
    enqueueRating(store, "u", entry("b"));
    const offline = await flushRatings(store, "u", async () => ({ ok: false, status: 0 }));
    expect(offline).toEqual({ sent: 0, rejected: 0 });
    const online = await flushRatings(store, "u", async () => ({ ok: true, status: 200 }));
    expect(online).toEqual({ sent: 2, rejected: 0 });
    expect(await flushRatings(store, "u", async () => ({ ok: true, status: 200 }))).toEqual({
      sent: 0,
      rejected: 0,
    });
  });

  it("drops what the server refuses and never sends another account's ratings", async () => {
    const store = memory();
    enqueueRating(store, "u", entry("a"));
    expect((await flushRatings(store, "v", async () => ({ ok: true, status: 200 }))).sent).toBe(0);
    expect(await flushRatings(store, "u", async () => ({ ok: false, status: 402 }))).toEqual({
      sent: 0,
      rejected: 1,
    });
  });
});
