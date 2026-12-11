import React, { useEffect, useMemo, useState } from 'react';
import { type UserLevel } from '../types';
import {
  DEVICE_NOTIFICATION_EVENTS,
  DEVICE_NOTIFICATION_PREFS_EVENT,
  type DeviceNotificationEventType,
  type DeviceNotificationPrefs,
  type DeviceNotificationScope,
  dispatchDeviceNotification,
  getAllowedDeviceNotificationEvents,
  getBrowserNotificationPermission,
  isAppBadgeSupported,
  isVibrationSupported,
  loadDeviceNotificationPrefs,
  requestBrowserNotificationPermission,
  saveDeviceNotificationPrefs,
  vibrateForEvent,
} from '../src/utils/deviceNotifications';
import {
  ensureWebPushSubscribed,
  getCurrentBrowserPushSubscription,
  isWebPushSupported,
  sendServerTestWebPush,
  syncExistingWebPushSubscription,
  unsubscribeWebPush,
} from '../src/utils/webPushClient';

interface DeviceNotificationPanelProps {
  scope: DeviceNotificationScope;
  userLevel?: UserLevel | string | null;
  isTenantOwner?: boolean;
  menuPermissions: string[];
  variant?: 'card' | 'compact';
  isDemoMode?: boolean;
}

const DeviceNotificationPanel: React.FC<DeviceNotificationPanelProps> = ({
  scope,
  userLevel,
  isTenantOwner,
  menuPermissions,
  variant = 'card',
  isDemoMode = false,
}) => {
  const [prefs, setPrefs] = useState<DeviceNotificationPrefs>(() =>
    loadDeviceNotificationPrefs(scope)
  );
  const [permission, setPermission] = useState(() => getBrowserNotificationPermission());
  const [feedback, setFeedback] = useState<{ type: 'success' | 'info' | 'error'; text: string } | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const [hasWebPushSub, setHasWebPushSub] = useState(false);

  const allowedEvents = useMemo(
    () =>
      getAllowedDeviceNotificationEvents({
        userLevel,
        isTenantOwner,
        menuPermissions,
      }),
    [userLevel, isTenantOwner, menuPermissions]
  );

  const visibleEventMeta = useMemo(
    () => DEVICE_NOTIFICATION_EVENTS.filter((item) => allowedEvents.includes(item.key)),
    [allowedEvents]
  );

  const vibrateSupported = isVibrationSupported();
  const badgeSupported = isAppBadgeSupported();

  useEffect(() => {
    setPrefs(loadDeviceNotificationPrefs(scope));
    setPermission(getBrowserNotificationPermission());
  }, [scope.tenantId, scope.branchId, scope.userId]);

  useEffect(() => {
    const syncPrefs = () => {
      setPrefs(loadDeviceNotificationPrefs(scope));
      setPermission(getBrowserNotificationPermission());
    };
    window.addEventListener(DEVICE_NOTIFICATION_PREFS_EVENT, syncPrefs);
    return () => window.removeEventListener(DEVICE_NOTIFICATION_PREFS_EVENT, syncPrefs);
  }, [scope.tenantId, scope.branchId, scope.userId]);

  useEffect(() => {
    let active = true;
    if (isDemoMode || !isWebPushSupported()) {
      setHasWebPushSub(false);
      return;
    }
    void getCurrentBrowserPushSubscription().then((sub) => {
      if (active) setHasWebPushSub(Boolean(sub));
    });
    return () => {
      active = false;
    };
  }, [isDemoMode, scope.tenantId, scope.branchId, scope.userId, permission]);

  const updatePrefs = (next: DeviceNotificationPrefs) => {
    setPrefs(next);
    saveDeviceNotificationPrefs(scope, next);
  };

  const handleRequestPermission = async () => {
    setFeedback(null);
    const result = await requestBrowserNotificationPermission();
    setPermission(result);
    if (result === 'granted') {
      const nextPrefs = { ...prefs, browserEnabled: true };
      updatePrefs(nextPrefs);
      if (!isDemoMode && isWebPushSupported()) {
        const pushRes = await ensureWebPushSubscribed({
          branchId: scope.branchId,
          eventPrefs: nextPrefs.events,
          isDemoMode,
        });
        if (pushRes.ok) {
          setHasWebPushSub(true);
          setFeedback({
            type: 'success',
            text: 'Izin notifikasi & Web Push aktif. Notifikasi akan tetap masuk walau aplikasi ditutup.',
          });
          return;
        }
        if (pushRes.status === 'not_configured' || pushRes.status === 'schema_not_ready') {
          setFeedback({
            type: 'info',
            text: 'Izin notifikasi browser aktif (Web Push saat aplikasi ditutup menunggu konfigurasi server).',
          });
          return;
        }
      }
      setFeedback({
        type: 'success',
        text: 'Izin notifikasi browser aktif untuk perangkat ini.',
      });
    } else if (result === 'denied') {
      updatePrefs({ ...prefs, browserEnabled: false });
      void unsubscribeWebPush({ branchId: scope.branchId, isDemoMode });
      setHasWebPushSub(false);
      setFeedback({
        type: 'error',
        text: 'Izin notifikasi ditolak browser. Aktifkan ulang lewat ikon gembok / pengaturan situs browser.',
      });
    } else if (result === 'unsupported') {
      setFeedback({
        type: 'info',
        text: 'Browser ini belum mendukung Notification API. Lencana in-app tetap aktif.',
      });
    }
  };

  const handleToggleBrowser = async (checked: boolean) => {
    setFeedback(null);
    if (checked) {
      const currentPerm = getBrowserNotificationPermission();
      setPermission(currentPerm);
      if (currentPerm === 'unsupported') {
        setFeedback({
          type: 'info',
          text: 'Browser ini belum mendukung notifikasi sistem.',
        });
        return;
      }
      if (currentPerm !== 'granted') {
        const requested = await requestBrowserNotificationPermission();
        setPermission(requested);
        if (requested !== 'granted') {
          setFeedback({
            type: 'error',
            text: 'Izin notifikasi belum diberikan di browser perangkat ini.',
          });
          return;
        }
      }
    }
    const nextPrefs = { ...prefs, browserEnabled: checked };
    updatePrefs(nextPrefs);

    if (isDemoMode || !isWebPushSupported()) return;

    if (checked) {
      const pushRes = await ensureWebPushSubscribed({
        branchId: scope.branchId,
        eventPrefs: nextPrefs.events,
        isDemoMode,
      });
      if (pushRes.ok) {
        setHasWebPushSub(true);
        setFeedback({
          type: 'success',
          text: 'Notifikasi perangkat & Web Push aktif untuk cabang ini.',
        });
      } else if (pushRes.status === 'not_configured' || pushRes.status === 'schema_not_ready') {
        setHasWebPushSub(false);
        setFeedback({
          type: 'info',
          text: 'Notifikasi saat aplikasi terbuka aktif. Web Push saat aplikasi ditutup menunggu aktivasi server.',
        });
      }
    } else {
      await unsubscribeWebPush({ branchId: scope.branchId, isDemoMode });
      setHasWebPushSub(false);
    }
  };

  const handleToggleVibrate = (checked: boolean) => {
    setFeedback(null);
    updatePrefs({ ...prefs, vibrateEnabled: checked });
    if (checked && vibrateSupported) {
      vibrateForEvent('new_order');
    }
  };

  const handleToggleEvent = (eventKey: DeviceNotificationEventType, checked: boolean) => {
    const nextPrefs: DeviceNotificationPrefs = {
      ...prefs,
      events: {
        ...prefs.events,
        [eventKey]: checked,
      },
    };
    updatePrefs(nextPrefs);

    if (
      !isDemoMode &&
      nextPrefs.browserEnabled &&
      permission === 'granted' &&
      (eventKey === 'new_order' || eventKey === 'payment_received' || eventKey === 'order_ready')
    ) {
      void syncExistingWebPushSubscription({
        branchId: scope.branchId,
        eventPrefs: nextPrefs.events,
        isDemoMode,
      });
    }
  };

  const handleSendTest = async () => {
    const sampleEvent: DeviceNotificationEventType = allowedEvents[0] || 'new_order';
    const meta = DEVICE_NOTIFICATION_EVENTS.find((e) => e.key === sampleEvent);
    setIsTesting(true);
    setFeedback(null);
    try {
      const res = await dispatchDeviceNotification({
        eventType: sampleEvent,
        title: `Tes Notifikasi · ${meta?.label || 'Aplikasi'}`,
        body: 'Notifikasi perangkat aktif & pola getar berjalan sesuai izin peran Anda.',
        tag: `nala-test-${Date.now()}`,
        prefs,
        allowedEvents,
        forceTest: true,
      });

      let webPushSent = false;
      if (!isDemoMode && prefs.browserEnabled && permission === 'granted' && isWebPushSupported()) {
        let sub = await getCurrentBrowserPushSubscription();
        if (!sub) {
          const ensureRes = await ensureWebPushSubscribed({
            branchId: scope.branchId,
            eventPrefs: prefs.events,
            isDemoMode,
          });
          if (ensureRes.ok) {
            sub = await getCurrentBrowserPushSubscription();
            setHasWebPushSub(Boolean(sub));
          }
        }
        if (sub) {
          const pushTest = await sendServerTestWebPush({
            branchId: scope.branchId,
            isDemoMode,
          });
          if (pushTest.ok) {
            webPushSent = true;
            setHasWebPushSub(true);
          }
        }
      }

      if (webPushSent) {
        setFeedback({
          type: 'success',
          text: res.vibrated
            ? 'Notifikasi tes, pola getar & Web Push server berhasil dikirim.'
            : 'Notifikasi tes & Web Push server berhasil dikirim.',
        });
      } else if (res.notified && res.vibrated) {
        setFeedback({ type: 'success', text: 'Notifikasi tes & pola getar berhasil dikirim.' });
      } else if (res.notified) {
        setFeedback({
          type: 'success',
          text: vibrateSupported
            ? 'Notifikasi tes berhasil dikirim.'
            : 'Notifikasi tes terkirim (perangkat/browser ini tidak mendukung getar).',
        });
      } else if (res.vibrated) {
        setFeedback({
          type: 'info',
          text:
            permission === 'granted'
              ? 'Getar tes aktif. Aktifkan toggle notifikasi browser untuk pop-up sistem.'
              : 'Getar tes aktif. Klik "Minta Izin" agar notifikasi sistem juga tampil.',
        });
      } else if (permission !== 'granted') {
        setFeedback({
          type: 'info',
          text: 'Klik "Minta Izin" terlebih dahulu agar notifikasi sistem bisa tampil di perangkat ini.',
        });
      } else {
        setFeedback({
          type: 'info',
          text: 'Browser membatasi notifikasi/getar saat ini; notifikasi in-app tetap aktif.',
        });
      }
    } finally {
      setIsTesting(false);
    }
  };

  const permissionBadge =
    permission === 'granted'
      ? { label: 'Diizinkan', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
      : permission === 'denied'
        ? { label: 'Diblokir', className: 'bg-rose-50 text-rose-700 border-rose-200' }
        : permission === 'unsupported'
          ? { label: 'Tidak Didukung', className: 'bg-gray-100 text-gray-600 border-gray-200' }
          : { label: 'Belum Diminta', className: 'bg-amber-50 text-amber-700 border-amber-200' };

  if (variant === 'compact') {
    return (
      <div className="p-3 bg-gray-50/90 border-t border-gray-200 space-y-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="font-bold text-gray-800 leading-tight">Notifikasi &amp; Getar Perangkat</p>
            <p className="text-[11px] text-gray-500 leading-tight mt-0.5">
              {!isDemoMode && hasWebPushSub
                ? 'Web Push aktif · tetap masuk saat aplikasi ditutup'
                : 'Khusus HP ini · disaring sesuai peran Anda'}
            </p>
          </div>
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border whitespace-nowrap ${permissionBadge.className}`}
          >
            {permissionBadge.label}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {permission !== 'granted' && permission !== 'unsupported' && (
            <button
              type="button"
              onClick={() => void handleRequestPermission()}
              className="px-2.5 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-[11px] font-semibold"
            >
              Minta Izin
            </button>
          )}
          <button
            type="button"
            disabled={isTesting || allowedEvents.length === 0}
            onClick={() => void handleSendTest()}
            className="px-2.5 py-1.5 rounded-lg bg-white border border-gray-300 text-gray-700 hover:bg-gray-100 text-[11px] font-semibold disabled:opacity-50"
          >
            {isTesting ? 'Menguji...' : 'Tes Notif & Getar'}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <label className="flex items-center justify-between gap-2 bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 cursor-pointer">
            <span className="font-medium text-gray-700 truncate">Notif Browser</span>
            <input
              type="checkbox"
              checked={prefs.browserEnabled && permission === 'granted'}
              onChange={(e) => void handleToggleBrowser(e.target.checked)}
              className="h-4 w-4 accent-pink-600 rounded"
            />
          </label>
          <label className="flex items-center justify-between gap-2 bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 cursor-pointer">
            <span className="font-medium text-gray-700 truncate">Getar HP</span>
            <input
              type="checkbox"
              checked={prefs.vibrateEnabled}
              onChange={(e) => handleToggleVibrate(e.target.checked)}
              disabled={!vibrateSupported}
              className="h-4 w-4 accent-pink-600 rounded disabled:opacity-40"
            />
          </label>
        </div>

        {visibleEventMeta.length > 0 && (
          <div className="space-y-1">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">
              Jenis Kejadian Aktif
            </p>
            <div className="space-y-1">
              {visibleEventMeta.map((ev) => (
                <label
                  key={ev.key}
                  className="flex items-center justify-between gap-2 bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 cursor-pointer"
                >
                  <span className="text-[11px] font-medium text-gray-700 truncate">{ev.label}</span>
                  <input
                    type="checkbox"
                    checked={prefs.events[ev.key]}
                    onChange={(e) => handleToggleEvent(ev.key, e.target.checked)}
                    className="h-4 w-4 accent-pink-600 rounded flex-shrink-0"
                  />
                </label>
              ))}
            </div>
          </div>
        )}

        {feedback && (
          <p
            className={`text-[11px] leading-snug rounded-md px-2 py-1 border ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : feedback.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-700'
                  : 'bg-sky-50 border-sky-200 text-sky-800'
            }`}
          >
            {feedback.text}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-gray-100">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base sm:text-lg font-bold text-gray-800">
              Notifikasi Perangkat, Lencana &amp; Getar (PWA)
            </h3>
            <span
              className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border whitespace-nowrap ${permissionBadge.className}`}
            >
              Izin Browser: {permissionBadge.label}
            </span>
          </div>
          <p className="text-xs text-gray-500 mt-1">
            Tersimpan khusus di perangkat &amp; akun ini (tanpa mengubah pengaturan cabang lain). Aktif saat aplikasi terbuka atau berjalan di latar belakang browser.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {permission !== 'granted' && permission !== 'unsupported' && (
            <button
              type="button"
              onClick={() => void handleRequestPermission()}
              className="px-3 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              Minta Izin Notifikasi
            </button>
          )}
          <button
            type="button"
            disabled={isTesting || allowedEvents.length === 0}
            onClick={() => void handleSendTest()}
            className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50"
          >
            {isTesting ? 'Mengirim Tes...' : 'Tes Notifikasi & Getar'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label className="flex items-center justify-between gap-3 p-3.5 border rounded-lg cursor-pointer hover:bg-gray-50/70">
          <div className="min-w-0">
            <p className="font-semibold text-sm text-gray-800">Notifikasi Sistem Browser</p>
            <p className="text-xs text-gray-500 mt-0.5">
              Munculkan notifikasi pop-up saat kejadian baru masuk ketika aplikasi aktif atau di latar belakang.
            </p>
          </div>
          <input
            type="checkbox"
            checked={prefs.browserEnabled && permission === 'granted'}
            onChange={(e) => void handleToggleBrowser(e.target.checked)}
            className="h-5 w-5 accent-pink-600 rounded flex-shrink-0"
          />
        </label>

        <label className="flex items-center justify-between gap-3 p-3.5 border rounded-lg cursor-pointer hover:bg-gray-50/70">
          <div className="min-w-0">
            <p className="font-semibold text-sm text-gray-800">Pola Getar per Kejadian</p>
            <p className="text-xs text-gray-500 mt-0.5">
              {vibrateSupported
                ? 'Bedakan pola getar HP untuk order baru, pembayaran masuk, dan peringatan.'
                : 'Perangkat/browser ini tidak mendukung getar (Vibration API); otomatis dilewati dengan aman.'}
            </p>
          </div>
          <input
            type="checkbox"
            checked={prefs.vibrateEnabled}
            onChange={(e) => handleToggleVibrate(e.target.checked)}
            disabled={!vibrateSupported}
            className="h-5 w-5 accent-pink-600 rounded flex-shrink-0 disabled:opacity-40"
          />
        </label>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold uppercase tracking-wide text-gray-600">
            Kejadian yang Diaktifkan (Sesuai Hak Akses Peran)
          </h4>
          <span className="text-[11px] text-gray-500">
            Lencana ikon aplikasi: {badgeSupported ? 'Didukung perangkat ini' : 'Otomatis pakai counter in-app'}
          </span>
        </div>

        {visibleEventMeta.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {visibleEventMeta.map((ev) => (
              <div
                key={ev.key}
                className="flex items-center justify-between gap-3 p-3 border border-gray-200 rounded-lg bg-gray-50/50"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="font-semibold text-xs sm:text-sm text-gray-800">{ev.label}</p>
                    {vibrateSupported && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-white border border-gray-200 text-gray-500">
                        Getar: {ev.vibrateLabel}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-gray-500 mt-0.5 leading-snug">{ev.description}</p>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.events[ev.key]}
                  onChange={(e) => handleToggleEvent(ev.key, e.target.checked)}
                  className="h-4 w-4 accent-pink-600 rounded flex-shrink-0 cursor-pointer"
                  aria-label={`Aktifkan notifikasi ${ev.label}`}
                />
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-gray-500 py-2">
            Tidak ada jenis notifikasi kejadian yang aktif untuk izin peran saat ini.
          </p>
        )}
      </div>

      {feedback && (
        <div
          className={`rounded-lg border px-3 py-2 text-xs font-medium ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : feedback.type === 'error'
                ? 'border-rose-200 bg-rose-50 text-rose-700'
                : 'border-sky-200 bg-sky-50 text-sky-800'
          }`}
        >
          {feedback.text}
        </div>
      )}
    </div>
  );
};

export default DeviceNotificationPanel;
