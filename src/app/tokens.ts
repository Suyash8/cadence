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
  confirmed: string;
  provisional: string;
  weak: string;
  info: string;
}

export const LIGHT_TOKENS: ThemeTokens = {
  canvas: "#FFFFFF",
  surface: "#FAFAFA",
  elevated: "#FFFFFF",
  ink: "#09090B",
  secondary: "#3F3F46",
  muted: "#52525B",
  border: "#E4E4E7",
  accentText: "#C2410C",
  brandFill: "#C2410C",
  confirmed: "#15803D",
  provisional: "#B45309",
  weak: "#B91C1C",
  info: "#0369A1",
};

export const DARK_TOKENS: ThemeTokens = {
  canvas: "#09090B",
  surface: "#111114",
  elevated: "#18181B",
  ink: "#FAFAFA",
  secondary: "#A1A1AA",
  muted: "#8E8E98",
  border: "#27272A",
  accentText: "#FB923C",
  brandFill: "#C2410C",
  confirmed: "#22C55E",
  provisional: "#F59E0B",
  weak: "#EF4444",
  info: "#38BDF8",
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
