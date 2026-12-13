/// <reference lib="webworker" />

import { clientsClaim } from 'workbox-core';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkOnly } from 'workbox-strategies';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { ExpirationPlugin } from 'workbox-expiration';

declare let self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

self.skipWaiting();
clientsClaim();

// Precache static app-shell assets injected by vite-plugin-pwa
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// Pastikan API backend & Supabase tidak pernah di-cache oleh Service Worker
// demi menjaga isolasi data multi-cabang & pergantian akun.
registerRoute(
  ({ url }) => url.pathname.startsWith('/api/'),
  new NetworkOnly()
);

registerRoute(
  /^https:\/\/.*\.supabase\.(co|in)\/.*/i,
  new NetworkOnly()
);

// Cache Google Fonts dengan batas masa simpan
registerRoute(
  /^https:\/\/fonts\.googleapis\.com\/.*/i,
  new CacheFirst({
    cacheName: 'google-fonts-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200],
      }),
    ],
  })
);

registerRoute(
  /^https:\/\/fonts\.gstatic\.com\/.*/i,
  new CacheFirst({
    cacheName: 'gstatic-fonts-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200],
      }),
    ],
  })
);

// App-shell SPA navigation fallback (kecuali /api/*, /manifest.json, /.well-known/*, dan /cek-order*)
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), {
    denylist: [/^\/api\//, /^\/manifest\.json$/, /^\/\.well-known(\/|$)/, /^\/cek-order(\/|$)/],
  })
);

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
  }
});

interface IncomingPushPayload {
  title?: string;
  body?: string;
  tag?: string;
  url?: string;
  vibrate?: number[];
  badgeCount?: number;
  silentIfVisible?: boolean;
  forceShow?: boolean;
}

function sanitizeSafeRelativeUrl(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '/';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return '/';
  return trimmed;
}

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let payload: IncomingPushPayload = {};
      try {
        if (event.data) {
          payload = event.data.json() as IncomingPushPayload;
        }
      } catch {
        try {
          const text = event.data?.text();
          if (text) {
            payload = { body: text };
          }
        } catch {
          payload = {};
        }
      }

      const title =
        typeof payload.title === 'string' && payload.title.trim()
          ? payload.title.trim().slice(0, 120)
          : 'Notifikasi Aplikasi';
      const body =
        typeof payload.body === 'string' && payload.body.trim()
          ? payload.body.trim().slice(0, 240)
          : 'Ada pembaruan operasional baru pada cabang aktif.';
      const tag =
        typeof payload.tag === 'string' && payload.tag.trim()
          ? payload.tag.trim().slice(0, 120)
          : 'nala-push-general';
      const safeUrl = sanitizeSafeRelativeUrl(payload.url);

      // Cegah notifikasi ganda ketika jendela aplikasi sedang aktif dilihat (D1-A menangani foreground)
      if (payload.silentIfVisible !== false && !payload.forceShow) {
        const windowClients = await self.clients.matchAll({
          type: 'window',
          includeUncontrolled: true,
        });
        const hasVisibleClient = windowClients.some(
          (client) => client.visibilityState === 'visible'
        );
        if (hasVisibleClient) {
          return;
        }
      }

      const notifOptions: NotificationOptions & { vibrate?: number[] } = {
        body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-badge-monochrome-96x96.png',
        tag,
        data: { url: safeUrl },
        vibrate:
          Array.isArray(payload.vibrate) && payload.vibrate.length > 0
            ? payload.vibrate
            : [120, 60, 120],
      };

      await self.registration.showNotification(title, notifOptions);

      // Perbarui badge ikon aplikasi bila didukung perangkat
      try {
        const navWithBadge = self.navigator as Navigator & {
          setAppBadge?: (count?: number) => Promise<void>;
        };
        if (typeof navWithBadge?.setAppBadge === 'function') {
          const count =
            typeof payload.badgeCount === 'number' && payload.badgeCount > 0
              ? Math.min(Math.round(payload.badgeCount), 999)
              : undefined;
          await navWithBadge.setAppBadge(count);
        }
      } catch {
        // Abaikan jika OS tidak mendukung App Badging di SW
      }
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl =
    event.notification.data && typeof event.notification.data === 'object'
      ? (event.notification.data as { url?: string }).url
      : '/';
  const targetUrl = sanitizeSafeRelativeUrl(rawUrl);

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of windowClients) {
        if ('focus' in client) {
          try {
            await client.focus();
            return;
          } catch {
            // Lanjutkan cek client lain atau buka jendela baru
          }
        }
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })()
  );
});
