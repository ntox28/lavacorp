import type { TenantMidtransEnvironment } from '../../shared/tenantAiTypes';

export interface MidtransSnapPayResult {
  order_id?: string;
  transaction_id?: string;
  transaction_status?: string;
  payment_type?: string;
  gross_amount?: string;
  status_code?: string;
  status_message?: string;
}

export interface MidtransSnapCallbacks {
  onSuccess?: (result: MidtransSnapPayResult) => void;
  onPending?: (result: MidtransSnapPayResult) => void;
  onError?: (result: MidtransSnapPayResult) => void;
  onClose?: () => void;
}

interface MidtransSnapGlobal {
  pay: (snapToken: string, callbacks?: MidtransSnapCallbacks) => void;
}

declare global {
  interface Window {
    snap?: MidtransSnapGlobal;
  }
}

const SNAP_SCRIPT_ATTR = 'data-nala-midtrans-snap';
const SNAP_URL_BY_ENV: Record<TenantMidtransEnvironment, string> = {
  sandbox: 'https://app.sandbox.midtrans.com/snap/snap.js',
  production: 'https://app.midtrans.com/snap/snap.js',
};

const ALLOWED_MIDTRANS_REDIRECT_HOSTS = new Set([
  'app.sandbox.midtrans.com',
  'app.midtrans.com',
]);

let activeLoadPromise: Promise<MidtransSnapGlobal> | null = null;
let loadedKeySignature = '';

/**
 * Validates that a Midtrans redirect URL strictly points to an official Midtrans host over HTTPS.
 */
export function isSafeMidtransRedirectUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' && ALLOWED_MIDTRANS_REDIRECT_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * Dynamically loads Midtrans Snap.js for the tenant's active environment using ONLY the public clientKey.
 * Automatically reloads the script if environment or clientKey changes.
 */
export function loadMidtransSnapScript(params: {
  environment: TenantMidtransEnvironment;
  clientKey: string;
}): Promise<MidtransSnapGlobal> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Popup pembayaran hanya dapat dibuka melalui browser.'));
  }

  const cleanClientKey = String(params.clientKey || '').trim();
  if (!cleanClientKey) {
    return Promise.reject(
      new Error('Popup pembayaran belum dapat dibuka saat ini. Silakan gunakan tombol Salin Link.')
    );
  }

  const env: TenantMidtransEnvironment =
    params.environment === 'production' ? 'production' : 'sandbox';
  const signature = `${env}:${cleanClientKey}`;

  if (loadedKeySignature === signature && window.snap && typeof window.snap.pay === 'function') {
    return Promise.resolve(window.snap);
  }

  if (activeLoadPromise && loadedKeySignature === signature) {
    return activeLoadPromise;
  }

  // Remove any previously loaded Snap script with a different environment/clientKey
  const existingScripts = document.querySelectorAll(`script[${SNAP_SCRIPT_ATTR}]`);
  existingScripts.forEach((node) => node.remove());
  if (loadedKeySignature && loadedKeySignature !== signature) {
    delete window.snap;
  }

  loadedKeySignature = signature;
  activeLoadPromise = new Promise<MidtransSnapGlobal>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SNAP_URL_BY_ENV[env];
    script.async = true;
    script.setAttribute('data-client-key', cleanClientKey);
    script.setAttribute(SNAP_SCRIPT_ATTR, signature);

    const timeoutId = window.setTimeout(() => {
      activeLoadPromise = null;
      loadedKeySignature = '';
      reject(
        new Error('Halaman pembayaran membutuhkan waktu terlalu lama untuk dimuat. Silakan gunakan tombol Salin Link.')
      );
    }, 12_000);

    script.onload = () => {
      window.clearTimeout(timeoutId);
      if (window.snap && typeof window.snap.pay === 'function') {
        resolve(window.snap);
      } else {
        activeLoadPromise = null;
        loadedKeySignature = '';
        reject(
          new Error('Popup pembayaran sedang tidak dapat dibuka saat ini. Silakan gunakan tombol Salin Link.')
        );
      }
    };

    script.onerror = () => {
      window.clearTimeout(timeoutId);
      activeLoadPromise = null;
      loadedKeySignature = '';
      reject(
        new Error('Koneksi ke halaman pembayaran sedang bermasalah. Periksa koneksi internet atau gunakan tombol Salin Link.')
      );
    };

    document.head.appendChild(script);
  });

  return activeLoadPromise;
}
