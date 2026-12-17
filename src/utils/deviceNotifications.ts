import { type UserLevel } from '../../types';

export type DeviceNotificationEventType =
  | 'new_order'
  | 'payment_received'
  | 'order_ready'
  | 'low_stock'
  | 'bill_due';

export interface DeviceNotificationPrefs {
  browserEnabled: boolean;
  vibrateEnabled: boolean;
  events: Record<DeviceNotificationEventType, boolean>;
}

export interface DeviceNotificationScope {
  tenantId?: string | null;
  branchId?: string | null;
  userId?: string | null;
}

export interface DeviceNotificationEventMeta {
  key: DeviceNotificationEventType;
  label: string;
  description: string;
  vibrateLabel: string;
  vibratePattern: number[];
}

export const DEVICE_NOTIFICATION_EVENTS: DeviceNotificationEventMeta[] = [
  {
    key: 'new_order',
    label: 'Order Baru Masuk',
    description: 'Pemberitahuan saat nota pesanan baru masuk ke antrean produksi.',
    vibrateLabel: '2x pendek',
    vibratePattern: [120, 60, 120],
  },
  {
    key: 'payment_received',
    label: 'Pembayaran Masuk',
    description: 'Pemberitahuan saat kasir mencatat pembayaran baru atau pelunasan nota.',
    vibrateLabel: '2x cepat + 1x panjang',
    vibratePattern: [80, 50, 80, 50, 180],
  },
  {
    key: 'order_ready',
    label: 'Order Selesai / Siap Ambil',
    description: 'Pemberitahuan saat pesanan masuk tahap siap diambil pelanggan.',
    vibrateLabel: '1x sedang + 1x pendek',
    vibratePattern: [200, 80, 100],
  },
  {
    key: 'low_stock',
    label: 'Stok Bahan Menipis',
    description: 'Peringatan ketika stok inventori mencapai batas minimum.',
    vibrateLabel: '2x sedang',
    vibratePattern: [150, 80, 150],
  },
  {
    key: 'bill_due',
    label: 'Tagihan / Cicilan Jatuh Tempo',
    description: 'Pengingat tagihan pemasok atau cicilan bank mendekati / lewat jatuh tempo.',
    vibrateLabel: '3x sedang',
    vibratePattern: [150, 80, 150, 80, 150],
  },
];

export const VIBRATION_PATTERNS: Record<DeviceNotificationEventType, number[]> = {
  new_order: [120, 60, 120],
  payment_received: [80, 50, 80, 50, 180],
  order_ready: [200, 80, 100],
  low_stock: [150, 80, 150],
  bill_due: [150, 80, 150, 80, 150],
};

export const DEVICE_NOTIFICATION_PREFS_EVENT = 'nala-device-notif-prefs-changed';

export const DEFAULT_DEVICE_NOTIFICATION_PREFS: DeviceNotificationPrefs = {
  browserEnabled: false,
  vibrateEnabled: true,
  events: {
    new_order: true,
    payment_received: true,
    order_ready: true,
    low_stock: true,
    bill_due: true,
  },
};

export const buildDeviceNotificationStorageKey = (scope: DeviceNotificationScope): string => {
  const tenant = (scope.tenantId || 'default').trim() || 'default';
  const branch = (scope.branchId || 'default').trim() || 'default';
  const user = (scope.userId || 'anon').trim() || 'anon';
  return `nala_device_notif_v1:${tenant}:${branch}:${user}`;
};

export const canRoleViewBillingNotifications = (
  userLevel?: UserLevel | string | null,
  isTenantOwner?: boolean
): boolean => {
  return Boolean(isTenantOwner || userLevel === 'Admin' || userLevel === 'Kasir');
};

export const getAllowedDeviceNotificationEvents = (params: {
  userLevel?: UserLevel | string | null;
  isTenantOwner?: boolean;
  menuPermissions: string[];
}): DeviceNotificationEventType[] => {
  const { userLevel, isTenantOwner, menuPermissions } = params;
  const canViewBilling = canRoleViewBillingNotifications(userLevel, isTenantOwner);
  const hasMenu = (menuKey: string): boolean =>
    menuPermissions.includes(menuKey) || menuPermissions.some((p) => p.startsWith(`${menuKey}/`));

  const allowed: DeviceNotificationEventType[] = [];

  if (hasMenu('production') || hasMenu('sales')) {
    allowed.push('new_order');
  }
  if (canViewBilling && hasMenu('receivables')) {
    allowed.push('payment_received');
  }
  if (hasMenu('production') || hasMenu('sales') || hasMenu('receivables')) {
    allowed.push('order_ready');
  }
  if (hasMenu('inventory')) {
    allowed.push('low_stock');
  }
  if (canViewBilling && hasMenu('expenses')) {
    allowed.push('bill_due');
  }

  return allowed;
};

export const loadDeviceNotificationPrefs = (
  scope: DeviceNotificationScope
): DeviceNotificationPrefs => {
  if (typeof window === 'undefined') return { ...DEFAULT_DEVICE_NOTIFICATION_PREFS };
  try {
    const raw = window.localStorage.getItem(buildDeviceNotificationStorageKey(scope));
    if (!raw) {
      return {
        ...DEFAULT_DEVICE_NOTIFICATION_PREFS,
        events: { ...DEFAULT_DEVICE_NOTIFICATION_PREFS.events },
      };
    }
    const parsed = JSON.parse(raw);
    return {
      browserEnabled: Boolean(parsed?.browserEnabled),
      vibrateEnabled:
        typeof parsed?.vibrateEnabled === 'boolean'
          ? parsed.vibrateEnabled
          : DEFAULT_DEVICE_NOTIFICATION_PREFS.vibrateEnabled,
      events: {
        new_order: parsed?.events?.new_order !== false,
        payment_received: parsed?.events?.payment_received !== false,
        order_ready: parsed?.events?.order_ready !== false,
        low_stock: parsed?.events?.low_stock !== false,
        bill_due: parsed?.events?.bill_due !== false,
      },
    };
  } catch {
    return {
      ...DEFAULT_DEVICE_NOTIFICATION_PREFS,
      events: { ...DEFAULT_DEVICE_NOTIFICATION_PREFS.events },
    };
  }
};

export const saveDeviceNotificationPrefs = (
  scope: DeviceNotificationScope,
  prefs: DeviceNotificationPrefs
): void => {
  if (typeof window === 'undefined') return;
  try {
    const key = buildDeviceNotificationStorageKey(scope);
    window.localStorage.setItem(key, JSON.stringify(prefs));
    window.dispatchEvent(new CustomEvent(DEVICE_NOTIFICATION_PREFS_EVENT, { detail: { key } }));
  } catch {
    // Abaikan kuota storage penuh / private mode
  }
};

export type BrowserNotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

export const getBrowserNotificationPermission = (): BrowserNotificationPermissionState => {
  if (typeof window === 'undefined' || typeof window.Notification === 'undefined') {
    return 'unsupported';
  }
  const perm = window.Notification.permission;
  if (perm === 'granted' || perm === 'denied' || perm === 'default') return perm;
  return 'unsupported';
};

export const requestBrowserNotificationPermission = async (): Promise<BrowserNotificationPermissionState> => {
  if (typeof window === 'undefined' || typeof window.Notification === 'undefined') {
    return 'unsupported';
  }
  try {
    const res = await window.Notification.requestPermission();
    if (res === 'granted' || res === 'denied' || res === 'default') return res;
    return 'default';
  } catch {
    return getBrowserNotificationPermission();
  }
};

export const isVibrationSupported = (): boolean => {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
};

export const isAppBadgeSupported = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & {
    setAppBadge?: (count?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  return typeof nav.setAppBadge === 'function';
};

export const vibrateForEvent = (eventType: DeviceNotificationEventType): boolean => {
  if (!isVibrationSupported()) return false;
  try {
    return Boolean(navigator.vibrate(VIBRATION_PATTERNS[eventType] || [120]));
  } catch {
    return false;
  }
};

export const syncAppBadge = async (count: number): Promise<void> => {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & {
    setAppBadge?: (count?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  try {
    if (count > 0 && typeof nav.setAppBadge === 'function') {
      await nav.setAppBadge(Math.min(count, 999));
    } else if (typeof nav.clearAppBadge === 'function') {
      await nav.clearAppBadge();
    }
  } catch {
    // Fallback aman bila launcher/OS menolak App Badging API
  }
};

export const clearAppBadge = async (): Promise<void> => {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & { clearAppBadge?: () => Promise<void> };
  try {
    if (typeof nav.clearAppBadge === 'function') {
      await nav.clearAppBadge();
    }
  } catch {
    // Abaikan jika tidak didukung
  }
};

const DEFAULT_NOTIFICATION_ICON_URL = '/pwa-192x192.png';
const DEFAULT_NOTIFICATION_BADGE_URL = '/pwa-badge-monochrome-96x96.png';

let runtimeNotificationIconUrl = DEFAULT_NOTIFICATION_ICON_URL;
let runtimeNotificationBadgeUrl = DEFAULT_NOTIFICATION_BADGE_URL;

const isSafeRuntimeNotifUrl = (url?: string): boolean => {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  return /^https?:\/\//i.test(trimmed);
};

export const setRuntimeDeviceNotificationBranding = (config: {
  iconUrl?: string | null;
  badgeUrl?: string | null;
}): void => {
  runtimeNotificationIconUrl = isSafeRuntimeNotifUrl(config.iconUrl || undefined)
    ? String(config.iconUrl).trim()
    : DEFAULT_NOTIFICATION_ICON_URL;
  runtimeNotificationBadgeUrl = isSafeRuntimeNotifUrl(config.badgeUrl || undefined)
    ? String(config.badgeUrl).trim()
    : DEFAULT_NOTIFICATION_BADGE_URL;
};

export const dispatchDeviceNotification = async (params: {
  eventType: DeviceNotificationEventType;
  title: string;
  body: string;
  tag?: string;
  prefs: DeviceNotificationPrefs;
  allowedEvents: DeviceNotificationEventType[];
  forceTest?: boolean;
}): Promise<{ notified: boolean; vibrated: boolean; reason?: string }> => {
  const { eventType, title, body, tag, prefs, allowedEvents, forceTest = false } = params;

  // Penjagaan ketat hak akses peran: jangan pernah kirim notifikasi di luar izin peran aktif
  if (!allowedEvents.includes(eventType)) {
    return { notified: false, vibrated: false, reason: 'role_not_allowed' };
  }

  if (!forceTest && !prefs.events[eventType]) {
    return { notified: false, vibrated: false, reason: 'event_disabled' };
  }

  let vibrated = false;
  if (prefs.vibrateEnabled || forceTest) {
    vibrated = vibrateForEvent(eventType);
  }

  let notified = false;
  let reason: string | undefined;

  if (prefs.browserEnabled || forceTest) {
    const perm = getBrowserNotificationPermission();
    if (perm !== 'granted') {
      reason = perm === 'unsupported' ? 'unsupported' : `permission_${perm}`;
    } else {
      const options: NotificationOptions & { vibrate?: number[] } = {
        body,
        icon: runtimeNotificationIconUrl || DEFAULT_NOTIFICATION_ICON_URL,
        badge: runtimeNotificationBadgeUrl || DEFAULT_NOTIFICATION_BADGE_URL,
        tag: tag || `nala-${eventType}`,
        vibrate: prefs.vibrateEnabled ? VIBRATION_PATTERNS[eventType] : undefined,
      };

      try {
        if ('serviceWorker' in navigator && navigator.serviceWorker?.ready) {
          const registration = await Promise.race([
            navigator.serviceWorker.ready,
            new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1500)),
          ]);
          if (registration && typeof registration.showNotification === 'function') {
            await registration.showNotification(title, options);
            notified = true;
          }
        }
        if (!notified && typeof window.Notification === 'function') {
          new window.Notification(title, options);
          notified = true;
        }
      } catch {
        try {
          if (typeof window.Notification === 'function') {
            new window.Notification(title, options);
            notified = true;
          }
        } catch {
          reason = 'dispatch_failed';
        }
      }
    }
  }

  return { notified, vibrated, reason };
};
