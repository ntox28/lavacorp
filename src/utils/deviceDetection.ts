import type { DevicePlatformType } from '../../types';
import { TWA_PACKAGE_CACHE_KEY } from './authStorageAdapter';

export interface DetectedDeviceProfile {
  platformType: DevicePlatformType;
  browserName: string;
  osName: string;
  appPackage: string | null;
  defaultLabel: string;
  userAgent: string;
}

const KNOWN_TWA_PACKAGE = 'com.nalamedia.app.twa';

function extractAndroidPackageFromReferrer(referrer: string): string | null {
  if (!referrer || !referrer.startsWith('android-app://')) return null;
  const raw = referrer.slice('android-app://'.length).split('/')[0]?.trim() || '';
  if (!raw || !/^[a-zA-Z0-9._-]+$/.test(raw)) return null;
  return raw;
}

/**
 * Tangkap sinyal `document.referrer` (`android-app://com.nalamedia.app.twa`) pada awal load aplikasi
 * sebelum navigasi SPA (`/ -> /login`) menghilangkan referrer asli dari Android TWA.
 */
export function captureInitialPlatformSignals(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  try {
    const pkg = extractAndroidPackageFromReferrer(document.referrer || '');
    if (pkg) {
      window.sessionStorage.setItem(TWA_PACKAGE_CACHE_KEY, pkg);
      return;
    }

    // Juga dukung query param opsional ?utm_source=twa atau ?source=twa bila suatu saat dikonfigurasi di TWA
    const params = new URLSearchParams(window.location.search);
    const source = (params.get('source') || params.get('utm_source') || '').toLowerCase();
    if (source === 'twa' || source === 'android_twa') {
      window.sessionStorage.setItem(TWA_PACKAGE_CACHE_KEY, KNOWN_TWA_PACKAGE);
    }
  } catch {
    // Ignore storage/referrer access errors
  }
}

function getCachedTwaPackage(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const cached = window.sessionStorage.getItem(TWA_PACKAGE_CACHE_KEY);
    if (cached) return cached;
  } catch {
    // Ignore
  }
  if (typeof document !== 'undefined') {
    const pkg = extractAndroidPackageFromReferrer(document.referrer || '');
    if (pkg) return pkg;
  }
  return null;
}

function isStandaloneDisplayMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (typeof window.matchMedia === 'function') {
      if (window.matchMedia('(display-mode: standalone)').matches) return true;
      if (window.matchMedia('(display-mode: fullscreen)').matches) return true;
    }
    const nav = window.navigator as Navigator & { standalone?: boolean };
    if (nav.standalone === true) return true;
  } catch {
    // Ignore
  }
  return false;
}

function detectOsName(ua: string): string {
  const lower = ua.toLowerCase();
  if (/android/.test(lower)) return 'Android';
  if (/iphone|ipad|ipod/.test(lower)) return 'iOS';
  // iPadOS desktop mode reports Macintosh + touch points
  if (
    typeof navigator !== 'undefined' &&
    /macintosh/.test(lower) &&
    typeof navigator.maxTouchPoints === 'number' &&
    navigator.maxTouchPoints > 1
  ) {
    return 'iPadOS';
  }
  if (/windows nt/.test(lower)) return 'Windows';
  if (/mac os x|macintosh/.test(lower)) return 'macOS';
  if (/cros/.test(lower)) return 'ChromeOS';
  if (/linux/.test(lower)) return 'Linux';
  return 'Perangkat Lain';
}

function detectBrowserName(ua: string): string {
  if (/EdgA?\/|Edge\//i.test(ua)) return 'Microsoft Edge';
  if (/OPR\/|Opera/i.test(ua)) return 'Opera';
  if (/SamsungBrowser\//i.test(ua)) return 'Samsung Internet';
  if (/Firefox\/|FxiOS\//i.test(ua)) return 'Firefox';
  if (/CriOS\//i.test(ua)) return 'Chrome';
  if (/Chrome\//i.test(ua) && !/Chromium\//i.test(ua)) return 'Chrome';
  if (/Chromium\//i.test(ua)) return 'Chromium';
  if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) return 'Safari';
  return 'Browser';
}

export function detectCurrentDeviceProfile(): DetectedDeviceProfile {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const osName = detectOsName(ua);
  const browserName = detectBrowserName(ua);
  const twaPackage = getCachedTwaPackage();
  const standalone = isStandaloneDisplayMode();

  let platformType: DevicePlatformType = 'web_browser';
  let appPackage: string | null = null;
  let defaultLabel = `${browserName} · ${osName}`;

  if (twaPackage) {
    platformType = 'android_twa';
    appPackage = twaPackage;
    defaultLabel =
      twaPackage === KNOWN_TWA_PACKAGE
        ? 'Aplikasi Android (NalaMedia)'
        : `Aplikasi Android (${twaPackage})`;
  } else if (standalone) {
    platformType = 'pwa_standalone';
    defaultLabel = `PWA Terinstal · ${osName}`;
  } else {
    platformType = 'web_browser';
    defaultLabel = `${browserName} · ${osName}`;
  }

  return {
    platformType,
    browserName,
    osName,
    appPackage,
    defaultLabel,
    userAgent: ua.slice(0, 480),
  };
}
