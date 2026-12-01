import type { ThemeSettings } from '../types';

export interface ThemePreset {
  id: string;
  name: string;
  category: string;
  hex: string;
}

export const THEME_PRESETS: ThemePreset[] = [
  { id: 'magenta', name: 'Magenta Cetak', category: 'CMYK', hex: '#db2777' },
  { id: 'cyan', name: 'Cyan Studio', category: 'CMYK', hex: '#0284c7' },
  { id: 'royal', name: 'Biru Korporat', category: 'Profesional', hex: '#2563eb' },
  { id: 'indigo', name: 'Indigo Kreatif', category: 'Modern', hex: '#4f46e5' },
  { id: 'violet', name: 'Ungu Digital', category: 'Modern', hex: '#7c3aed' },
  { id: 'emerald', name: 'Hijau Zamrud', category: 'Segar', hex: '#059669' },
  { id: 'teal', name: 'Teal Studio', category: 'Segar', hex: '#0d9488' },
  { id: 'crimson', name: 'Merah Grafika', category: 'Berani', hex: '#dc2626' },
  { id: 'amber', name: 'Oranye Energi', category: 'Hangat', hex: '#d97706' },
  { id: 'charcoal', name: 'Grafit Elegan', category: 'Monokrom', hex: '#334155' },
];

export const DEFAULT_THEME_SETTINGS: ThemeSettings = {
  primaryHex: '#db2777',
  presetId: 'magenta',
};

export function normalizeHex(input: string): string {
  const cleaned = (input || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return `#${cleaned[0]}${cleaned[0]}${cleaned[1]}${cleaned[1]}${cleaned[2]}${cleaned[2]}`.toLowerCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toLowerCase()}`;
  }
  return DEFAULT_THEME_SETTINGS.primaryHex;
}

function hexToRgb(hex: string): [number, number, number] {
  const norm = normalizeHex(hex).slice(1);
  const r = parseInt(norm.slice(0, 2), 16);
  const g = parseInt(norm.slice(2, 4), 16);
  const b = parseInt(norm.slice(4, 6), 16);
  return [r, g, b];
}

function mixRgb(
  rgb1: [number, number, number],
  rgb2: [number, number, number],
  weight: number
): [number, number, number] {
  const w = Math.min(1, Math.max(0, weight));
  return [
    Math.round(rgb1[0] * (1 - w) + rgb2[0] * w),
    Math.round(rgb1[1] * (1 - w) + rgb2[1] * w),
    Math.round(rgb1[2] * (1 - w) + rgb2[2] * w),
  ];
}

function toTriplet(rgb: [number, number, number]): string {
  return `${rgb[0]} ${rgb[1]} ${rgb[2]}`;
}

export function isColorLight(hex: string): boolean {
  const [r, g, b] = hexToRgb(hex);
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const lum = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return lum > 0.45;
}

export function generatePaletteTriplets(primaryHex: string): Record<string, string> {
  const base = hexToRgb(primaryHex);
  const white: [number, number, number] = [255, 255, 255];
  const black: [number, number, number] = [10, 12, 18];

  return {
    '50': toTriplet(mixRgb(base, white, 0.92)),
    '100': toTriplet(mixRgb(base, white, 0.84)),
    '200': toTriplet(mixRgb(base, white, 0.68)),
    '300': toTriplet(mixRgb(base, white, 0.5)),
    '400': toTriplet(mixRgb(base, white, 0.26)),
    '500': toTriplet(mixRgb(base, white, 0.1)),
    '600': toTriplet(base),
    '700': toTriplet(mixRgb(base, black, 0.16)),
    '800': toTriplet(mixRgb(base, black, 0.32)),
    '900': toTriplet(mixRgb(base, black, 0.48)),
    '950': toTriplet(mixRgb(base, black, 0.68)),
  };
}

export function applyThemeToDocument(theme?: ThemeSettings | null): void {
  if (typeof document === 'undefined') return;
  const hex = normalizeHex(theme?.primaryHex || DEFAULT_THEME_SETTINGS.primaryHex);
  const palette = generatePaletteTriplets(hex);
  const root = document.documentElement;

  Object.entries(palette).forEach(([shade, triplet]) => {
    root.style.setProperty(`--brand-${shade}`, triplet);
  });

  root.setAttribute('data-brand-light', isColorLight(hex) ? 'true' : 'false');

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', hex);
  }
}
