import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { DevicePlatformType, LinkedDeviceSession, Profile } from '../types';
import {
  ArrowPathIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
  LockClosedIcon,
  PencilIcon,
  ShieldCheckIcon,
  XMarkIcon,
} from './Icons';
import {
  fetchLinkedDevices,
  renameLinkedDevice,
  revokeLinkedDevice,
  revokeOtherLinkedDevices,
} from '../src/utils/linkedDevicesClient';
import { getStoredDeviceSession } from '../src/utils/authStorageAdapter';

interface LinkedDevicesPanelProps {
  getAccessToken: () => Promise<string | null>;
  currentUser: Profile | null;
  isTenantOwner: boolean;
  isDemoMode: boolean;
  onForceLocalLogout?: () => void;
}

function getPlatformMeta(platformType: DevicePlatformType): {
  badge: string;
  badgeClass: string;
  iconKind: 'android' | 'pwa' | 'browser';
} {
  switch (platformType) {
    case 'android_twa':
      return {
        badge: 'Android TWA',
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        iconKind: 'android',
      };
    case 'pwa_standalone':
      return {
        badge: 'PWA Terinstal',
        badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
        iconKind: 'pwa',
      };
    case 'web_browser':
    default:
      return {
        badge: 'Browser Web',
        badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
        iconKind: 'browser',
      };
  }
}

const PlatformGlyph: React.FC<{ kind: 'android' | 'pwa' | 'browser'; isCurrent?: boolean }> = ({
  kind,
  isCurrent,
}) => {
  const wrapClass = isCurrent
    ? 'bg-pink-100 text-pink-700 border-pink-200'
    : 'bg-gray-100 text-gray-600 border-gray-200';

  if (kind === 'android' || kind === 'pwa') {
    return (
      <div className={`w-10 h-10 rounded-xl border flex items-center justify-center flex-shrink-0 ${wrapClass}`}>
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M10.5 1.5H8.25A2.25 2.25 0 0 0 6 3.75v16.5a2.25 2.25 0 0 0 2.25 2.25h7.5A2.25 2.25 0 0 0 18 20.25V3.75a2.25 2.25 0 0 0-2.25-2.25H13.5m-3 0V3h3V1.5m-3 0h3m-3 18.75h3"
          />
        </svg>
      </div>
    );
  }

  return (
    <div className={`w-10 h-10 rounded-xl border flex items-center justify-center flex-shrink-0 ${wrapClass}`}>
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M9 17.25v1.007a3 3 0 0 1-.879 2.122L7.5 21h9l-.621-.621A3 3 0 0 1 15 18.257V17.25m6-12V15a2.25 2.25 0 0 1-2.25 2.25H5.25A2.25 2.25 0 0 1 3 15V5.25m18 0A2.25 2.25 0 0 0 18.75 3H5.25A2.25 2.25 0 0 0 3 5.25m18 0V12a2.25 2.25 0 0 1-2.25 2.25H5.25A2.25 2.25 0 0 1 3 12V5.25"
        />
      </svg>
    </div>
  );
};

function formatRelativeTime(iso?: string | null): string {
  if (!iso) return '-';
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return '-';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Baru saja';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} menit lalu`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = Math.floor(hours / 24);
  return `${days} hari lalu`;
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return '-';
  const dt = new Date(iso);
  if (!Number.isFinite(dt.getTime())) return '-';
  return dt.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getRevokeReasonLabel(reason?: string | null): string {
  switch (reason) {
    case 'manual_logout':
      return 'Keluar manual';
    case 'remote_revoke':
      return 'Diputuskan jarak jauh';
    case 'revoke_others':
      return 'Logout semua perangkat lain';
    case 'password_changed':
      return 'Password diubah';
    case 'password_reset':
      return 'Password direset';
    case 'expired':
      return 'Kedaluwarsa';
    default:
      return 'Sesi berakhir';
  }
}

const LinkedDevicesPanel: React.FC<LinkedDevicesPanelProps> = ({
  getAccessToken,
  currentUser,
  isTenantOwner,
  isDemoMode,
  onForceLocalLogout,
}) => {
  const [devices, setDevices] = useState<LinkedDeviceSession[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [schemaNotReady, setSchemaNotReady] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState('');
  const [isSavingLabel, setIsSavingLabel] = useState(false);

  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const [confirmRevokeOthers, setConfirmRevokeOthers] = useState(false);
  const [isRevokingOthers, setIsRevokingOthers] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const loadDevices = useCallback(async () => {
    if (isDemoMode) return;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        setErrorMsg('Sesi login belum tersedia. Coba muat ulang halaman.');
        return;
      }
      const res = await fetchLinkedDevices(token);
      if (!res.ok) {
        setErrorMsg(res.error || 'Gagal memuat daftar perangkat tertaut.');
        return;
      }
      setSchemaNotReady(Boolean(res.schemaNotReady));
      setDevices(res.devices);
    } finally {
      setIsLoading(false);
    }
  }, [getAccessToken, isDemoMode]);

  useEffect(() => {
    if (!isDemoMode) {
      void loadDevices();
    }
  }, [isDemoMode, loadDevices]);

  const { currentDevice, otherActiveDevices, inactiveDevices } = useMemo(() => {
    const localStored = getStoredDeviceSession();
    const active = devices.filter((d) => d.isActive);
    const inactive = devices.filter((d) => !d.isActive);

    const current =
      active.find((d) => d.isCurrent || (localStored?.sessionId && d.id === localStored.sessionId)) ||
      null;
    const others = active.filter((d) => !current || d.id !== current.id);

    return {
      currentDevice: current,
      otherActiveDevices: others,
      inactiveDevices: inactive,
    };
  }, [devices]);

  const isPrivilegedRole = isTenantOwner || currentUser?.level === 'Admin';

  const startEditLabel = (device: LinkedDeviceSession) => {
    setFeedback(null);
    setConfirmRevokeId(null);
    setEditingId(device.id);
    setEditingLabel(device.deviceLabel || '');
  };

  const cancelEditLabel = () => {
    setEditingId(null);
    setEditingLabel('');
  };

  const handleSaveLabel = async (sessionId: string) => {
    setFeedback(null);
    setIsSavingLabel(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        setFeedback({ type: 'error', text: 'Sesi tidak tersedia. Muat ulang halaman lalu coba lagi.' });
        return;
      }
      const res = await renameLinkedDevice(token, sessionId, editingLabel.trim());
      if (!res.ok) {
        setFeedback({ type: 'error', text: res.error || 'Gagal menyimpan nama perangkat.' });
        return;
      }
      setDevices((prev) =>
        prev.map((d) => (d.id === sessionId ? { ...d, deviceLabel: res.deviceLabel ?? null } : d))
      );
      setEditingId(null);
      setEditingLabel('');
      setFeedback({ type: 'success', text: 'Nama perangkat berhasil diperbarui.' });
    } finally {
      setIsSavingLabel(false);
    }
  };

  const handleConfirmRevokeSingle = async (device: LinkedDeviceSession) => {
    setFeedback(null);
    setRevokingId(device.id);
    try {
      const token = await getAccessToken();
      if (!token) {
        setFeedback({ type: 'error', text: 'Sesi tidak tersedia.' });
        return;
      }
      const res = await revokeLinkedDevice(token, device.id);
      if (!res.ok) {
        setFeedback({ type: 'error', text: res.error || 'Gagal memutuskan perangkat.' });
        return;
      }
      setConfirmRevokeId(null);
      if (device.isCurrent && onForceLocalLogout) {
        onForceLocalLogout();
        return;
      }
      setFeedback({
        type: 'success',
        text: 'Perangkat berhasil diputuskan. Akses di perangkat tersebut akan otomatis keluar.',
      });
      await loadDevices();
    } finally {
      setRevokingId(null);
    }
  };

  const handleConfirmRevokeOthers = async () => {
    setFeedback(null);
    setIsRevokingOthers(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        setFeedback({ type: 'error', text: 'Sesi tidak tersedia.' });
        return;
      }
      const res = await revokeOtherLinkedDevices(token);
      if (!res.ok) {
        setFeedback({ type: 'error', text: res.error || 'Gagal mengeluarkan semua perangkat lain.' });
        return;
      }
      setConfirmRevokeOthers(false);
      setFeedback({
        type: 'success',
        text:
          (res.revokedCount || 0) > 0
            ? `${res.revokedCount} perangkat lain berhasil diputuskan.`
            : 'Semua sesi perangkat lain sudah dibersihkan.',
      });
      await loadDevices();
    } finally {
      setIsRevokingOthers(false);
    }
  };

  if (isDemoMode) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 space-y-2">
        <div className="flex items-center gap-2 text-amber-900 font-semibold text-sm">
          <LockClosedIcon className="h-5 w-5 text-amber-600 flex-shrink-0" />
          <span>Perangkat Tertaut Dinonaktifkan di Mode Demo</span>
        </div>
        <p className="text-xs text-amber-800 leading-relaxed">
          Mode Uji Cepat Demo berjalan terisolasi penuh di browser lokal Anda selama 1 jam dan tidak mencatat sesi perangkat ke server. Gunakan akun toko produksi untuk mengelola perangkat tertaut.
        </p>
      </div>
    );
  }

  const renderDeviceCard = (device: LinkedDeviceSession, isCurrentCard: boolean) => {
    const platform = getPlatformMeta(device.platformType);
    const displayTitle =
      device.deviceLabel?.trim() ||
      (device.platformType === 'android_twa'
        ? 'Aplikasi Android (NalaMedia)'
        : `${device.browserName || 'Browser'} · ${device.osName || 'Perangkat'}`);
    const isEditing = editingId === device.id;
    const isConfirmingRevoke = confirmRevokeId === device.id;
    const isRevokingThis = revokingId === device.id;

    return (
      <div
        key={device.id}
        className={`rounded-xl border p-4 transition-colors ${
          isCurrentCard
            ? 'bg-pink-50/40 border-pink-200'
            : 'bg-white border-gray-200 hover:border-gray-300'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <PlatformGlyph kind={platform.iconKind} isCurrent={isCurrentCard} />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h4 className="text-sm font-bold text-gray-900 truncate">{displayTitle}</h4>
                {isCurrentCard && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-pink-600 text-white">
                    Perangkat ini
                  </span>
                )}
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-medium ${platform.badgeClass}`}
                >
                  {platform.badge}
                </span>
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-medium ${
                    device.rememberDevice
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-amber-50 text-amber-700 border-amber-200'
                  }`}
                >
                  {device.rememberDevice ? 'Ingat perangkat' : 'Sesi sementara'}
                </span>
              </div>

              <p className="text-xs text-gray-600">
                {[
                  device.browserName,
                  device.osName,
                  device.branchName ? `Cabang: ${device.branchName}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>

              <p className="text-[11px] text-gray-500">
                Aktif terakhir: <span className="font-medium text-gray-700">{formatRelativeTime(device.lastActiveAt)}</span>{' '}
                ({formatDateTime(device.lastActiveAt)}) · Berlaku s/d{' '}
                <span className="font-medium text-gray-700">{formatDateTime(device.expiresAt)}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0 self-end sm:self-start">
            {!isEditing && (
              <button
                type="button"
                onClick={() => startEditLabel(device)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-xs font-medium text-gray-700"
                title="Ubah label perangkat (mis. HP Kasir, PC Desain)"
              >
                <PencilIcon className="h-3.5 w-3.5" />
                <span>Nama</span>
              </button>
            )}
            {!isCurrentCard && !isConfirmingRevoke && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setConfirmRevokeId(device.id);
                }}
                disabled={isRevokingThis}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-red-700 disabled:opacity-50"
              >
                <span>Putuskan</span>
              </button>
            )}
          </div>
        </div>

        {isEditing && (
          <div className="mt-3 pt-3 border-t border-gray-200/80 flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              maxLength={60}
              value={editingLabel}
              onChange={(e) => setEditingLabel(e.target.value)}
              placeholder="Contoh: HP Kasir, PC Desain 1, Tablet Produksi"
              className="flex-1 px-3 py-1.5 text-xs sm:text-sm border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-pink-500"
            />
            <div className="flex items-center gap-2 justify-end">
              <button
                type="button"
                onClick={cancelEditLabel}
                disabled={isSavingLabel}
                className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-xs font-medium text-gray-600"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleSaveLabel(device.id)}
                disabled={isSavingLabel}
                className="px-3 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                {isSavingLabel ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </div>
        )}

        {isConfirmingRevoke && (
          <div className="mt-3 pt-3 border-t border-red-200/80 bg-red-50/70 -mx-4 -mb-4 px-4 py-3 rounded-b-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <p className="text-xs text-red-900">
              Putuskan akses <strong>{displayTitle}</strong>? Perangkat ini harus login ulang untuk masuk lagi.
            </p>
            <div className="flex items-center gap-2 justify-end flex-shrink-0">
              <button
                type="button"
                onClick={() => setConfirmRevokeId(null)}
                disabled={isRevokingThis}
                className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-xs font-medium text-gray-700"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmRevokeSingle(device)}
                disabled={isRevokingThis}
                className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                {isRevokingThis ? 'Memutuskan...' : 'Ya, Putuskan'}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header & Ringkasan Kebijakan */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-gray-200">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheckIcon className="h-5 w-5 text-pink-600 flex-shrink-0" />
            <h3 className="text-base sm:text-lg font-bold text-gray-900">Perangkat Tertaut</h3>
          </div>
          <p className="text-xs text-gray-500 mt-0.5">
            Pantau perangkat yang masuk ke akun Anda ({isPrivilegedRole ? 'Ingat perangkat maks 7 hari' : 'Ingat perangkat maks 30 hari'} · sesi sementara 12 jam).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadDevices()}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-xs font-semibold text-gray-700 disabled:opacity-50"
          >
            <ArrowPathIcon className={`h-4 w-4 ${isLoading ? 'animate-spin text-pink-600' : ''}`} />
            <span>Muat Ulang</span>
          </button>

          {!schemaNotReady && otherActiveDevices.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setConfirmRevokeId(null);
                setConfirmRevokeOthers(true);
              }}
              disabled={isRevokingOthers}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-50"
            >
              <span>Logout Semua Perangkat Lain ({otherActiveDevices.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* Inline Konfirmasi Logout Semua Perangkat Lain */}
      {confirmRevokeOthers && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-red-900">
              Keluar dari {otherActiveDevices.length} perangkat lain sekaligus?
            </p>
            <p className="text-xs text-red-800">
              Hanya perangkat ini yang tetap masuk. Semua sesi di HP/browser lain akan langsung dicabut.
            </p>
          </div>
          <div className="flex items-center gap-2 justify-end flex-shrink-0">
            <button
              type="button"
              onClick={() => setConfirmRevokeOthers(false)}
              disabled={isRevokingOthers}
              className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-xs font-medium text-gray-700"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmRevokeOthers()}
              disabled={isRevokingOthers}
              className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-50"
            >
              {isRevokingOthers ? 'Memproses...' : 'Ya, Logout Semua Lainnya'}
            </button>
          </div>
        </div>
      )}

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`rounded-lg border px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircleIcon className="h-4 w-4 text-emerald-600 flex-shrink-0" />
            ) : (
              <ExclamationTriangleIcon className="h-4 w-4 text-red-600 flex-shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-current opacity-70 hover:opacity-100"
            aria-label="Tutup pesan"
          >
            <XMarkIcon className="h-4 w-4" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
          {errorMsg}
        </div>
      )}

      {/* Graceful Fallback jika migrasi SQL belum dijalankan */}
      {schemaNotReady ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-amber-900 font-semibold text-sm">
            <ExclamationTriangleIcon className="h-5 w-5 text-amber-600 flex-shrink-0" />
            <span>Daftar Perangkat Tertaut Menunggu Aktivasi Database</span>
          </div>
          <p className="text-xs text-amber-800 leading-relaxed">
            Opsi "Ingat perangkat ini" sudah siap dipakai di perangkat lokal, namun pencatatan daftar perangkat tertaut membutuhkan migrasi tabel <code className="font-mono bg-amber-100 px-1 rounded">user_device_sessions</code> oleh administrator database.
          </p>
        </div>
      ) : isLoading && devices.length === 0 ? (
        <div className="py-10 text-center text-sm text-gray-500">
          Memuat daftar perangkat tertaut...
        </div>
      ) : (
        <div className="space-y-5">
          {/* Perangkat Ini */}
          <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wide text-gray-500">Perangkat Saat Ini</h4>
            {currentDevice ? (
              renderDeviceCard(currentDevice, true)
            ) : (
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 text-xs text-gray-600">
                Perangkat ini belum tercatat di daftar sesi server. Klik <strong>Muat Ulang</strong> atau login ulang untuk menautkan perangkat ini.
              </div>
            )}
          </div>

          {/* Perangkat Aktif Lainnya */}
          <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wide text-gray-500">
              Perangkat Aktif Lainnya ({otherActiveDevices.length})
            </h4>
            {otherActiveDevices.length > 0 ? (
              <div className="space-y-2.5">
                {otherActiveDevices.map((device) => renderDeviceCard(device, false))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50/70 p-4 text-xs text-gray-500">
                Tidak ada perangkat lain yang sedang masuk menggunakan akun Anda.
              </div>
            )}
          </div>

          {/* Riwayat Sesi Non-Aktif (Ringkas & Opsional) */}
          {inactiveDevices.length > 0 && (
            <div className="pt-2 border-t border-gray-200">
              <button
                type="button"
                onClick={() => setShowHistory((prev) => !prev)}
                className="text-xs font-semibold text-gray-600 hover:text-gray-900"
              >
                {showHistory ? '▾ Sembunyikan' : '▸ Tampilkan'} riwayat sesi berakhir ({inactiveDevices.length})
              </button>
              {showHistory && (
                <div className="mt-2.5 space-y-2">
                  {inactiveDevices.slice(0, 10).map((device) => {
                    const platform = getPlatformMeta(device.platformType);
                    const title =
                      device.deviceLabel?.trim() ||
                      `${device.browserName || 'Browser'} · ${device.osName || 'Perangkat'}`;
                    return (
                      <div
                        key={device.id}
                        className="rounded-lg border border-gray-200 bg-gray-50/80 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-gray-800">{title}</span>{' '}
                          <span className="text-gray-500">({platform.badge})</span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-gray-500 flex-shrink-0">
                          <span className="px-2 py-0.5 rounded bg-gray-200/80 text-gray-700 font-medium">
                            {getRevokeReasonLabel(device.revokeReason)}
                          </span>
                          <span>{formatDateTime(device.revokedAt || device.lastActiveAt)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default LinkedDevicesPanel;
