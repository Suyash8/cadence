export interface ThemeTokens {
  canvas: string;
  surface: string;
  ink: string;
  muted: string;
  border: string;
  accentText: string;
  brandFill: string;
  confirmed: string;
  provisional: string;
  weak: string;
}

export const LIGHT_TOKENS: ThemeTokens = {
  canvas: "#FFFFFF",
  surface: "#F7F7F8",
  ink: "#0A0A0B",
  muted: "#62626A",
  border: "#E5E5E8",
  accentText: "#C2410C",
  brandFill: "#C2410C",
  confirmed: "#15803D",
  provisional: "#B45309",
  weak: "#B91C1C",
};

export const DARK_TOKENS: ThemeTokens = {
  canvas: "#09090B",
  surface: "#0E0E11",
  ink: "#FAFAFA",
  muted: "#8E8E98",
  border: "#222226",
  accentText: "#F06428",
  brandFill: "#C2410C",
  confirmed: "#4ADE80",
  provisional: "#FBBF24",
  weak: "#F87171",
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
