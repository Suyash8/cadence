import type { Clock, ContentItemMeta, EvidenceTier } from "../types";
import { INVENTORY_CONSTANTS } from "./constants";

export interface InventoryGap {
  subskill_id: string;
  unseen_count: number;
  status: "LOW_INVENTORY" | "MATERIAL_EXHAUSTED";
  tier_counts: Partial<Record<EvidenceTier, number>>;
  detected_at: number;
}

/**
 * Counts unseen items for subskills scheduled in the next 7 days (§4.7).
 * Unscheduled subskills never trigger inventory gaps.
 */
export function detectInventoryGaps(
  scheduledSubskillsNext7Days: readonly string[],
  items: readonly ContentItemMeta[],
  seenItemIds: readonly string[],
  clock: Clock,
): InventoryGap[] {
  const nowMs = clock.nowMs();
  const seenSet = new Set(seenItemIds);
  const scheduledUnique = Array.from(new Set(scheduledSubskillsNext7Days));
  const gaps: InventoryGap[] = [];

  for (const subskillId of scheduledUnique) {
    const unseenItems = items.filter((item) => {
      if (seenSet.has(item.id) || !item.subskills.includes(subskillId)) {
        return false;
      }
      if (item.tier_availability && item.tier_availability.length > 0) {
        return item.tier_availability.includes("T1") || item.tier_availability.includes("T2");
      }
      return true;
    });
    const tierCounts: Partial<Record<EvidenceTier, number>> = {};
    for (const item of unseenItems) {
      for (const tier of item.tier_availability ?? []) {
        tierCounts[tier] = (tierCounts[tier] ?? 0) + 1;
      }
    }

    if (unseenItems.length === 0) {
      gaps.push({
        subskill_id: subskillId,
        unseen_count: 0,
        status: "MATERIAL_EXHAUSTED",
        tier_counts: tierCounts,
        detected_at: nowMs,
      });
    } else if (unseenItems.length < INVENTORY_CONSTANTS.LOW_INVENTORY_THRESHOLD) {
      gaps.push({
        subskill_id: subskillId,
        unseen_count: unseenItems.length,
        status: "LOW_INVENTORY",
        tier_counts: tierCounts,
        detected_at: nowMs,
      });
    }
  }

  return gaps;
}
