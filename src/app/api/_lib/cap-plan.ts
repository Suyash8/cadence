import { PLAN_CATALOG, type PlanTier } from "@/domain/engine/entitlements";

interface Item {
  completed?: boolean;
}
interface Day {
  local_date?: string;
  items?: Item[];
}
interface Payload {
  localDate?: string;
  plan?: Day | null;
  plans?: Day[];
  carryOver?: unknown[];
}

/**
 * Trims today's queue to what the tier can still log, so nobody does the work and then meets the
 * limit. Applied to the response only: the stored plan stays whole, and upgrading shows the rest.
 */
export function capPlanPayload<T>(payload: T, tier: PlanTier, drillsToday: number): T {
  const cap = PLAN_CATALOG[tier].dailyDrillsCap;
  if (cap === null || !payload || typeof payload !== "object") return payload;
  const p = payload as Payload;
  const trim = (day: Day): Day => {
    if (day.local_date !== p.localDate || !day.items) return day;
    // By position, not by what is still open: a drill that was logged as a miss stays unfinished,
    // and counting only open drills made it drop off the list.
    return { ...day, items: day.items.filter((it, i) => it.completed || i < cap) };
  };
  return {
    ...p,
    ...(p.plan ? { plan: trim(p.plan) } : {}),
    ...(p.plans ? { plans: p.plans.map(trim) } : {}),
    ...(p.carryOver ? { carryOver: p.carryOver.slice(0, Math.max(0, cap - drillsToday)) } : {}),
  } as T;
}
