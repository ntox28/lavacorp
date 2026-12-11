import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

const detectStandalone = (): boolean => {
  if (typeof window === 'undefined') return false;
  const matchStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone =
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  const androidTrustedActivity =
    typeof document !== 'undefined' &&
    document.referrer.startsWith('android-app://');
  return Boolean(matchStandalone || iosStandalone || androidTrustedActivity);
};

const detectIOS = (): boolean => {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  const isClassicIOS = /iphone|ipad|ipod/.test(ua);
  const isIPadOS =
    window.navigator.platform === 'MacIntel' &&
    typeof window.navigator.maxTouchPoints === 'number' &&
    window.navigator.maxTouchPoints > 1;
  return isClassicIOS || isIPadOS;
};

// Module-level shared store so dynamically mounted components (e.g. mobile drawer)
// still receive the beforeinstallprompt event captured earlier on page load.
let sharedDeferredPrompt: BeforeInstallPromptEvent | null = null;
let sharedIsInstalled = false;
let listenersAttached = false;
const subscribers = new Set<() => void>();

const notifySubscribers = () => {
  subscribers.forEach((listener) => listener());
};

const ensureGlobalListeners = () => {
  if (listenersAttached || typeof window === 'undefined') return;
  listenersAttached = true;
  sharedIsInstalled = detectStandalone();

  window.addEventListener('beforeinstallprompt', (event: Event) => {
    event.preventDefault();
    sharedDeferredPrompt = event as BeforeInstallPromptEvent;
    notifySubscribers();
  });

  window.addEventListener('appinstalled', () => {
    sharedDeferredPrompt = null;
    sharedIsInstalled = true;
    notifySubscribers();
  });

  if (typeof window.matchMedia === 'function') {
    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayModeChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        sharedDeferredPrompt = null;
        sharedIsInstalled = true;
        notifySubscribers();
      }
    };
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleDisplayModeChange);
    }
  }
};

// Attach immediately when module loads in browser so early beforeinstallprompt events aren't missed.
ensureGlobalListeners();

export interface UsePWAInstallResult {
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  isPrompting: boolean;
  install: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
}

export function usePWAInstall(): UsePWAInstallResult {
  const [, setVersion] = useState(0);
  const [isPrompting, setIsPrompting] = useState(false);
  const [isIOS] = useState<boolean>(() => detectIOS());

  useEffect(() => {
    ensureGlobalListeners();
    const forceUpdate = () => setVersion((v) => v + 1);
    subscribers.add(forceUpdate);
    // Sync standalone state on mount
    const currentStandalone = detectStandalone();
    if (currentStandalone !== sharedIsInstalled) {
      sharedIsInstalled = currentStandalone;
      forceUpdate();
    }
    return () => {
      subscribers.delete(forceUpdate);
    };
  }, []);

  const install = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!sharedDeferredPrompt) return 'unavailable';
    const promptEvent = sharedDeferredPrompt;
    setIsPrompting(true);
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      sharedDeferredPrompt = null;
      if (outcome === 'accepted') {
        sharedIsInstalled = true;
      }
      notifySubscribers();
      return outcome;
    } catch {
      sharedDeferredPrompt = null;
      notifySubscribers();
      return 'dismissed';
    } finally {
      setIsPrompting(false);
    }
  }, []);

  return {
    isInstallable: Boolean(sharedDeferredPrompt) && !sharedIsInstalled,
    isInstalled: sharedIsInstalled,
    isIOS,
    isPrompting,
    install,
  };
}
