/**
 * Deterministic option order for multiple-choice questions. The content packs store the correct
 * answer first far more often than chance, so the stored order must never reach the learner.
 * order[displayIndex] === storedIndex.
 */
export function optionOrder(seed: string, length: number): number[] {
  // FNV-1a seeds a mulberry32 stream: stable across processes, no clock or global randomness.
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193) >>> 0;
  }
  const next = () => {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const order = Array.from({ length }, (_, i) => i);
  for (let i = length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}
