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
  canvas: "#FAF9F6",
  surface: "#FFFFFF",
  ink: "#141413",
  muted: "#6B6963",
  border: "#E6E4DD",
  accentText: "#B8410C",
  brandFill: "#C84B11",
  confirmed: "#166534",
  provisional: "#B45309",
  weak: "#B91C1C",
};

export const DARK_TOKENS: ThemeTokens = {
  canvas: "#0E0F11",
  surface: "#16181C",
  ink: "#ECECE8",
  muted: "#9CA3AF",
  border: "#262930",
  accentText: "#E8743B",
  brandFill: "#C84B11",
  confirmed: "#4FBF7A",
  provisional: "#E0A13A",
  weak: "#F06A6A",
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
