// src/app/tokens.ts — the design system's colour values, in TypeScript
//
// tokens.css is the runtime source of truth. This module mirrors the same
// values for the contrast gate in tests/, which measures every pair the
// system actually draws: text on ground, text on card, and the label on an
// action fill. Keep the two files in step; the hexes are the same ones.
//
// Dark is the product's default theme. Its palette is warm: a brown-black
// ground rather than the neutral grey it replaced, carrying the same green as
// light so the product keeps its identity after dark.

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
  canvas: "#1E1813",
  surface: "#282119",
  elevated: "#282119",
  ink: "#F7F2E8",
  secondary: "#DED7C9",
  muted: "#B5AC9C",
  border: "#433A2F",
  accentText: "#22C55E",
  brandFill: "#22C55E",
  onAction: "#1A1410",
  confirmed: "#22C55E",
  provisional: "#FBBF24",
  weak: "#F87171",
  info: "#38BDF8",
  focus: "#38BDF8",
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
