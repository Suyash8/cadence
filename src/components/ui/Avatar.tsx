// src/components/ui/Avatar.tsx — design system v3 Avatar primitive
//
// Pill, initials, deterministic colour from a hash of the id. The four
// meaning colours only, so an avatar never introduces a fifth.
import * as React from "react";
import { cn } from "@/lib/utils";

export type AvatarTone = "action" | "reward" | "info" | "danger";
export type AvatarSize = "sm" | "md" | "lg";

const TONES: readonly AvatarTone[] = ["action", "reward", "info", "danger"];

const SIZE_CLASS: Record<AvatarSize, string> = {
  sm: "cd-avatar--sm",
  md: "",
  lg: "cd-avatar--lg",
};

/** FNV-1a over the id: same person, same colour, every render and every device. */
export function avatarTone(id: string): AvatarTone {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i += 1) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return TONES[hash % TONES.length] ?? "action";
}

export function avatarInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return `${first}${last}`.toUpperCase() || "?";
}

export interface AvatarProps {
  /** Stable identity: the user id, not the display name. */
  id: string;
  name: string;
  src?: string | null;
  size?: AvatarSize;
  className?: string;
}

export function Avatar({ id, name, src, size = "md", className }: AvatarProps) {
  const tone = avatarTone(id);
  return (
    <span
      className={cn("cd-avatar", SIZE_CLASS[size], `cd-avatar--${tone}`, className)}
      aria-hidden={src ? undefined : true}
      title={name}
    >
      {src ? (
        <img src={src} alt={name} className="cd-avatar__img" />
      ) : (
        avatarInitials(name)
      )}
    </span>
  );
}
