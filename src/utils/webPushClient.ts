import { supabase as prodSupabase, isSupabaseConfigured } from '../../supabaseClient';
import { type DeviceNotificationPrefs } from './deviceNotifications';

export type OperationalPushEventType = 'new_order' | 'payment_received' | 'order_ready';

export interface WebPushServerConfig {
  configured: boolean;
  publicKey: string | null;
  schemaNotReady?: boolean;
}

export interface WebPushActionResult {
  ok: boolean;
  status:
    | 'subscribed'
    | 'synced'
    | 'unsubscribed'
    | 'not_configured'
    | 'schema_not_ready'
    | 'unsupported'
    | 'permission_denied'
    | 'no_session'
    | 'not_subscribed'
    | 'sent'
    | 'error';
  message?: string;
}

const DEFAULT_FETCH_TIMEOUT_MS = 6000;

export function isWebPushSupported(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return (
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function getAuthAccessToken(): Promise<string | null> {
  if (!isSupabaseConfigured || !prodSupabase) return null;
  try {
    const { data } = await prodSupabase.auth.getSession();
    return data?.session?.access_token || null;
  } catch {
    return null;
  }
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = DEFAULT_FETCH_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timer);
  }
}

function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Browser';
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'Android PWA/Browser';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS Safari/PWA';
  if (/Mac OS X/i.test(ua)) return 'macOS Browser';
  if (/Windows/i.test(ua)) return 'Windows Browser';
  if (/Linux/i.test(ua)) return 'Linux Browser';
  return 'Web Browser';
}

function extractPushEventPrefs(
  events?: Partial<DeviceNotificationPrefs['events']> | null
): Record<OperationalPushEventType, boolean> {
  return {
    new_order: events?.new_order !== false,
    payment_received: events?.payment_received !== false,
    order_ready: events?.order_ready !== false,
  };
}

async function getActiveServiceWorkerRegistration(
  timeoutMs = 5000
): Promise<ServiceWorkerRegistration | null> {
  if (!isWebPushSupported()) return null;
  try {
    const existing = await navigator.serviceWorker.getRegistration();
    if (existing) {
      return existing;
    }
    const readyPromise = navigator.serviceWorker.ready;
    const timeoutPromise = new Promise<null>((resolve) => {
      window.setTimeout(() => resolve(null), timeoutMs);
    });
    return await Promise.race([readyPromise, timeoutPromise]);
  } catch {
    return null;
  }
}

export async function getCurrentBrowserPushSubscription(): Promise<PushSubscription | null> {
  try {
    const reg = await getActiveServiceWorkerRegistration(3000);
    if (!reg || !reg.pushManager) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function fetchWebPushServerConfig(): Promise<WebPushServerConfig | null> {
  const token = await getAuthAccessToken();
  if (!token) return null;
  try {
    const res = await fetchJsonWithTimeout('/api/push/config', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return {
      configured: Boolean(data?.configured),
      publicKey: typeof data?.publicKey === 'string' && data.publicKey ? data.publicKey : null,
      schemaNotReady: Boolean(data?.schemaNotReady),
    };
  } catch {
    return null;
  }
}

async function postSubscriptionToServer(params: {
  token: string;
  subscription: PushSubscription;
  branchId?: string | null;
  eventPrefs?: Partial<DeviceNotificationPrefs['events']> | null;
}): Promise<WebPushActionResult> {
  const json = params.subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    return {
      ok: false,
      status: 'error',
      message: 'Kunci langganan push browser tidak lengkap.',
    };
  }

  try {
    const res = await fetchJsonWithTimeout('/api/push/subscribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.token}`,
      },
      body: JSON.stringify({
        branchId: params.branchId || undefined,
        subscription: {
          endpoint: json.endpoint,
          keys: {
            p256dh: json.keys.p256dh,
            auth: json.keys.auth,
          },
        },
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
        deviceLabel: getDeviceLabel(),
        eventPrefs: extractPushEventPrefs(params.eventPrefs),
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (res.status === 503 && data?.schemaNotReady) {
      return {
        ok: false,
        status: 'schema_not_ready',
        message: 'Tabel Web Push belum dimigrasi di database.',
      };
    }
    if (res.status === 503 && data?.configured === false) {
      return {
        ok: false,
        status: 'not_configured',
        message: 'Web Push server belum dikonfigurasi.',
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        status: 'error',
        message: typeof data?.error === 'string' ? data.error : 'Gagal menyimpan langganan Web Push.',
      };
    }
    return { ok: true, status: 'subscribed' };
  } catch {
    return {
      ok: false,
      status: 'error',
      message: 'Koneksi ke server Web Push sedang tidak terjangkau.',
    };
  }
}

export async function ensureWebPushSubscribed(params: {
  branchId?: string | null;
  eventPrefs?: Partial<DeviceNotificationPrefs['events']> | null;
  isDemoMode?: boolean;
}): Promise<WebPushActionResult> {
  if (params.isDemoMode) {
    return { ok: false, status: 'unsupported', message: 'Web Push nonaktif di Mode Demo.' };
  }
  if (!isWebPushSupported()) {
    return { ok: false, status: 'unsupported', message: 'Browser ini belum mendukung Web Push.' };
  }
  if (Notification.permission !== 'granted') {
    return { ok: false, status: 'permission_denied', message: 'Izin notifikasi browser belum diberikan.' };
  }

  const token = await getAuthAccessToken();
  if (!token) {
    return { ok: false, status: 'no_session' };
  }

  const config = await fetchWebPushServerConfig();
  if (!config) {
    return { ok: false, status: 'error', message: 'Gagal memeriksa konfigurasi Web Push server.' };
  }
  if (!config.configured || !config.publicKey) {
    return {
      ok: false,
      status: 'not_configured',
      message: 'Kunci VAPID Web Push belum diatur di server (notifikasi aktif saat aplikasi dibuka tetap berjalan).',
    };
  }
  if (config.schemaNotReady) {
    return {
      ok: false,
      status: 'schema_not_ready',
      message: 'Migrasi SQL Web Push belum dijalankan di Supabase.',
    };
  }

  const registration = await getActiveServiceWorkerRegistration();
  if (!registration || !registration.pushManager) {
    return {
      ok: false,
      status: 'unsupported',
      message: 'Service Worker belum aktif pada perangkat ini.',
    };
  }

  try {
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(config.publicKey),
      });
    }

    return await postSubscriptionToServer({
      token,
      subscription,
      branchId: params.branchId,
      eventPrefs: params.eventPrefs,
    });
  } catch {
    return {
      ok: false,
      status: 'error',
      message: 'Browser gagal membuat langganan Web Push.',
    };
  }
}

export async function syncExistingWebPushSubscription(params: {
  branchId?: string | null;
  eventPrefs?: Partial<DeviceNotificationPrefs['events']> | null;
  isDemoMode?: boolean;
}): Promise<WebPushActionResult> {
  if (params.isDemoMode || !isWebPushSupported() || Notification.permission !== 'granted') {
    return { ok: false, status: 'not_subscribed' };
  }
  const token = await getAuthAccessToken();
  if (!token) return { ok: false, status: 'no_session' };

  const existing = await getCurrentBrowserPushSubscription();
  if (!existing) {
    return { ok: false, status: 'not_subscribed' };
  }

  const res = await postSubscriptionToServer({
    token,
    subscription: existing,
    branchId: params.branchId,
    eventPrefs: params.eventPrefs,
  });

  return res.ok ? { ok: true, status: 'synced' } : res;
}

export async function unsubscribeWebPush(params?: {
  branchId?: string | null;
  isDemoMode?: boolean;
  timeoutMs?: number;
}): Promise<WebPushActionResult> {
  if (params?.isDemoMode || !isWebPushSupported()) {
    return { ok: true, status: 'unsubscribed' };
  }

  try {
    const existing = await getCurrentBrowserPushSubscription();
    const endpoint = existing?.endpoint || undefined;
    const token = await getAuthAccessToken();

    if (token && endpoint) {
      await fetchJsonWithTimeout(
        '/api/push/unsubscribe',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            branchId: params?.branchId || undefined,
            endpoint,
          }),
        },
        params?.timeoutMs ?? 2500
      ).catch(() => {});
    }

    if (existing) {
      await existing.unsubscribe().catch(() => {});
    }
    return { ok: true, status: 'unsubscribed' };
  } catch {
    return { ok: false, status: 'error' };
  }
}

export async function sendServerTestWebPush(params: {
  branchId?: string | null;
  isDemoMode?: boolean;
}): Promise<WebPushActionResult> {
  if (params.isDemoMode) {
    return { ok: false, status: 'unsupported', message: 'Mode Demo tidak mengirim Web Push server.' };
  }
  const token = await getAuthAccessToken();
  if (!token) return { ok: false, status: 'no_session' };

  const existing = await getCurrentBrowserPushSubscription();
  if (!existing) {
    return { ok: false, status: 'not_subscribed' };
  }

  try {
    const res = await fetchJsonWithTimeout('/api/push/test', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        branchId: params.branchId || undefined,
        endpoint: existing.endpoint,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.ok) {
      return { ok: true, status: 'sent' };
    }
    if (data?.configured === false) {
      return { ok: false, status: 'not_configured', message: data?.error };
    }
    if (data?.schemaNotReady) {
      return { ok: false, status: 'schema_not_ready', message: data?.error };
    }
    return {
      ok: false,
      status: 'error',
      message: typeof data?.error === 'string' ? data.error : 'Gagal mengirim tes Web Push.',
    };
  } catch {
    return { ok: false, status: 'error' };
  }
}

export function dispatchOperationalWebPushClient(params: {
  isDemoMode?: boolean;
  branchId?: string | null;
  eventType: OperationalPushEventType;
  orderId: string;
  customerName: string;
  paymentAmount?: number;
  dedupeKey?: string;
}): void {
  if (params.isDemoMode || !params.branchId || !params.orderId) return;

  // Fire-and-forget agar tidak pernah menghambat simpan order/bayar/produksi
  void (async () => {
    const token = await getAuthAccessToken();
    if (!token) return;
    try {
      await fetchJsonWithTimeout(
        '/api/push/dispatch',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            branchId: params.branchId,
            eventType: params.eventType,
            orderId: params.orderId,
            customerName: params.customerName,
            paymentAmount:
              params.eventType === 'payment_received' && Number.isFinite(params.paymentAmount)
                ? params.paymentAmount
                : undefined,
            dedupeKey: params.dedupeKey,
          }),
        },
        4500
      );
    } catch {
      // Abaikan diam-diam jika server push belum aktif atau jaringan offline
    }
  })();
}
