// src/lib/utils.ts — Minimal className merge utility

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}
