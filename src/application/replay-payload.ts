/**
 * Plan events keep the catalog the planner saw so a replay can rebuild the day. The planner never
 * reads links or titles, and they made up a large share of every stored event.
 */
export function forReplay<T extends { url?: unknown; title?: unknown }>(
  items: readonly T[],
): Array<Omit<T, "url" | "title">> {
  return items.map((item) => {
    const slim = { ...item };
    delete slim.url;
    delete slim.title;
    return slim;
  });
}
