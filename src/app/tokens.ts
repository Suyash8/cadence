// src/app/tokens.ts — the design system's colour values, in TypeScript
//
// tokens.css is the runtime source of truth. This module mirrors the same
// values for the contrast gate in tests/, which measures every pair the
// system actually draws: text on ground, text on card, and the label on an
// action fill. Keep the two files in step; the hexes are the same ones.
//
// Dark is the product's default theme: a midnight blue with a bright green action.

export interface ThemeTokens {
  canvas: string;
  surface: string;
  elevated: string;
  ink: string;
  secondary: string;
  muted: string;
  border: string;
  accentText: string;
  brandFill: string;
  /** Label colour on a brand fill: white in light, warm ink in dark, as approved. */
  onAction: string;
  confirmed: string;
  provisional: string;
  weak: string;
  info: string;
  /** The focus ring. Measured against canvas and surface by the contrast gate. */
  focus: string;
}

export const LIGHT_TOKENS: ThemeTokens = {
  canvas: "#FFFDF7",
  surface: "#FFFFFF",
  elevated: "#FFFFFF",
  ink: "#1B1B1F",
  secondary: "#4A4A52",
  muted: "#6B6B72",
  border: "#E8E3D8",
  accentText: "#15803D",
  brandFill: "#22C55E",
  onAction: "#FFFFFF",
  confirmed: "#15803D",
  provisional: "#7A5200",
  weak: "#C92F2F",
  info: "#0369A1",
  focus: "#0369A1",
};

export const DARK_TOKENS: ThemeTokens = {
  canvas: "#0E1124",
  surface: "#181C36",
  elevated: "#181C36",
  ink: "#F4F5FF",
  secondary: "#D3D6F2",
  muted: "#A2A8D0",
  border: "#2D335A",
  accentText: "#4BE894",
  brandFill: "#3DDC84",
  onAction: "#07210F",
  confirmed: "#4BE894",
  provisional: "#FFC53D",
  weak: "#FF8791",
  info: "#6FD0FF",
  focus: "#5CC8FF",
};

function srgbToLinear(channel8Bit: number): number {
  const c = channel8Bit / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function hexToRelativeLuminance(hex: string): number {
  const normalized = hex.replace(/^#/, "");
  if (normalized.length !== 6) {
    throw new Error(`Invalid hex color "${hex}".`);
  }
  const r = parseInt(normalized.slice(0, 2), 16);
  const g = parseInt(normalized.slice(2, 4), 16);
  const b = parseInt(normalized.slice(4, 6), 16);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

export function contrastRatio(foregroundHex: string, backgroundHex: string): number {
  const l1 = hexToRelativeLuminance(foregroundHex);
  const l2 = hexToRelativeLuminance(backgroundHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}
