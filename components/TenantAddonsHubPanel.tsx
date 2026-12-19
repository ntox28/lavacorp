import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { BranchItem } from '../types';
import {
  ADDON_METADATA,
  ALL_ADDON_CODES,
  type AddonCode,
  type EffectiveAddonAccess,
} from '../shared/tenantAiTypes';
import OwnerMidtransSettingsPanel from './OwnerMidtransSettingsPanel';
import TenantOnlineStorePanel from './TenantOnlineStorePanel';
import { getPlatformOrderDomain } from '../shared/platformDomainConfig';
import {
  buildWorkspaceCacheKey,
  getWorkspaceSessionCache,
  invalidateWorkspaceCacheByPrefix,
  setWorkspaceSessionCache,
} from '../src/utils/workspaceSessionCache';

export interface TenantAddonsSnapshotState {
  tenantId: string;
  addons: Partial<Record<AddonCode, EffectiveAddonAccess>>;
  version: string | null;
  etag: string | null;
  fetchedAt: number;
  isDirty: boolean;
}

export const ADDONS_SNAPSHOT_FRESHNESS_MS = 60_000;

export const isAddonsSnapshotFresh = (
  snapshot: TenantAddonsSnapshotState | null | undefined,
  tenantId: string | null | undefined,
  nowMs = Date.now()
): boolean => {
  if (!snapshot || !tenantId || snapshot.tenantId !== tenantId) return false;
  if (snapshot.isDirty) return false;
  if (Object.keys(snapshot.addons || {}).length === 0) return false;
  if (nowMs - snapshot.fetchedAt >= ADDONS_SNAPSHOT_FRESHNESS_MS) return false;
  for (const entry of Object.values(snapshot.addons)) {
    if (!entry?.canAccess) continue;
    const rawExpiry = entry.effectiveExpiry || entry.expiresAt;
    if (!rawExpiry) continue;
    const expiryMs = Date.parse(rawExpiry);
    if (Number.isFinite(expiryMs) && expiryMs <= nowMs) return false;
  }
  return true;
};

interface TenantAddonsHubPanelProps {
  tenantId?: string | null;
  addonsSnapshot?: TenantAddonsSnapshotState | null;
  onAddonsSnapshotUpdated?: (next: TenantAddonsSnapshotState) => void;
  initialAddonCode?: AddonCode;
  branches: BranchItem[];
  storeName: string;
  storePhone?: string;
  storeAddress?: string;
  storeOpenHours?: string;
  tenantFallbackLogoUrl?: string;
  isTenantOwner: boolean;
  currentUserLevel?: string;
  isDemoMode: boolean;
  getAccessToken: () => Promise<string | null>;
  supportContact?: string;
  renderAiSettingsPanel: () => React.ReactNode;
}

const SAMPLE_ONLINE_ORDER_TEXT = `[ONLINE ORDER - NAMA TOKO]
Ref: #OS-2604-8821
Nama: Budi Santoso
WA: 081234567890
Pengambilan: Ambil di Workshop
Link Desain: https://drive.google.com/file/d/contoh

[ITEM]
1. Flexi 280gr
Deskripsi: Spanduk Grand Opening
Ukuran: 300 x 100 cm
Jumlah: 2 pcs
Bahan/Finishing: Mata Ayam 4 Sudut`;

const formatShortDate = (iso: string | null | undefined): string => {
  if (!iso) return 'Aktif';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Aktif';
  return `Aktif · s.d. ${d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })}`;
};

const buildDemoAddonAccess = (
  addonCode: AddonCode,
  canAccess: boolean
): EffectiveAddonAccess => ({
  addonCode,
  canAccess,
  isEnabled: canAccess,
  revokedByDeveloper: false,
  disabledByOwner: false,
  tenantActive: true,
  tenantStatus: 'active',
  tenantExpiry: null,
  startsAt: null,
  expiresAt: null,
  effectiveExpiry: null,
  lockReason: canAccess ? null : 'ADDON_DISABLED',
  lockMessage: canAccess
    ? ''
    : 'Mode Demo hanya menampilkan pratinjau struktur add-on ini.',
  deactivationReason: '',
  agreementNote: '',
});

const TenantAddonsHubPanel: React.FC<TenantAddonsHubPanelProps> = ({
  tenantId,
  addonsSnapshot = null,
  onAddonsSnapshotUpdated,
  initialAddonCode = 'ai_assistant',
  branches,
  storeName,
  storePhone,
  storeAddress,
  storeOpenHours,
  tenantFallbackLogoUrl,
  isTenantOwner,
  currentUserLevel,
  isDemoMode,
  getAccessToken,
  supportContact,
  renderAiSettingsPanel,
}) => {
  const addonsCacheKey = useMemo(
    () => buildWorkspaceCacheKey(tenantId, 'global', 'addons:status', 'default'),
    [tenantId]
  );

  const readCachedSnapshot = useCallback((): TenantAddonsSnapshotState | null => {
    if (isDemoMode || !tenantId) return null;
    if (addonsSnapshot && addonsSnapshot.tenantId === tenantId) {
      return addonsSnapshot;
    }
    const cached = getWorkspaceSessionCache<
      TenantAddonsSnapshotState | Partial<Record<AddonCode, EffectiveAddonAccess>>
    >(addonsCacheKey);
    if (!cached) return null;
    if ('addons' in cached && typeof (cached as TenantAddonsSnapshotState).fetchedAt === 'number') {
      return cached as TenantAddonsSnapshotState;
    }
    return {
      tenantId,
      addons: cached as Partial<Record<AddonCode, EffectiveAddonAccess>>,
      version: null,
      etag: null,
      fetchedAt: 0,
      isDirty: true,
    };
  }, [addonsCacheKey, addonsSnapshot, isDemoMode, tenantId]);

  const initialSnapshot = readCachedSnapshot();

  const [selectedAddon, setSelectedAddon] = useState<AddonCode>(initialAddonCode);
  const [visitedAddons, setVisitedAddons] = useState<AddonCode[]>(() => [initialAddonCode]);
  const [addonsMap, setAddonsMap] = useState<Partial<Record<AddonCode, EffectiveAddonAccess>>>(
    () => initialSnapshot?.addons ?? {}
  );
  const [isInitialLoading, setIsInitialLoading] = useState(
    () => !isDemoMode && Object.keys(initialSnapshot?.addons ?? {}).length === 0
  );
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [onlineOrderToggleBusy, setOnlineOrderToggleBusy] = useState(false);
  const [onlineOrderFeedback, setOnlineOrderFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [copiedSample, setCopiedSample] = useState(false);
  const snapshotRef = useRef<TenantAddonsSnapshotState | null>(initialSnapshot);
  const loadedKeyRef = useRef<string | null>(null);
  const toggleSeqRef = useRef(0);

  const commitSnapshot = useCallback(
    (next: TenantAddonsSnapshotState) => {
      snapshotRef.current = next;
      setAddonsMap(next.addons);
      setIsInitialLoading(false);
      setWorkspaceSessionCache(addonsCacheKey, next);
      onAddonsSnapshotUpdated?.(next);
    },
    [addonsCacheKey, onAddonsSnapshotUpdated]
  );

  // Sinkronkan bila snapshot dari App.tsx berubah (mis. dari Supabase Realtime tenant_addons)
  useEffect(() => {
    if (isDemoMode || !tenantId || !addonsSnapshot || addonsSnapshot.tenantId !== tenantId) return;
    snapshotRef.current = addonsSnapshot;
    setAddonsMap(addonsSnapshot.addons);
    if (Object.keys(addonsSnapshot.addons).length > 0) {
      setIsInitialLoading(false);
    }
  }, [addonsSnapshot, isDemoMode, tenantId]);

  const handleSelectAddon = useCallback((code: AddonCode) => {
    setSelectedAddon(code);
    setVisitedAddons((prev) => (prev.includes(code) ? prev : [...prev, code]));
  }, []);

  useEffect(() => {
    handleSelectAddon(initialAddonCode);
  }, [handleSelectAddon, initialAddonCode]);

  const loadAddonStatuses = useCallback(
    async (opts?: { fresh?: boolean; manual?: boolean }) => {
      if (isDemoMode) {
        setStatusError(null);
        setIsInitialLoading(false);
        setAddonsMap({
          ai_assistant: buildDemoAddonAccess('ai_assistant', true),
          online_order: buildDemoAddonAccess('online_order', true),
          midtrans_gateway: buildDemoAddonAccess('midtrans_gateway', false),
          online_store: buildDemoAddonAccess('online_store', false),
        });
        return;
      }

      const forceFresh = Boolean(opts?.fresh);
      const isManual = Boolean(opts?.manual);
      const currentSnapshot = snapshotRef.current;

      if (!forceFresh && !isManual && isAddonsSnapshotFresh(currentSnapshot, tenantId)) {
        setIsInitialLoading(false);
        return;
      }

      if (isManual) {
        setIsManualRefreshing(true);
      } else if (!currentSnapshot || Object.keys(currentSnapshot.addons).length === 0) {
        setIsInitialLoading(true);
      }
      setStatusError(null);
      try {
        const token = await getAccessToken();
        if (!token) {
          setStatusError('Sesi login tidak ditemukan. Muat ulang halaman.');
          return;
        }
        const endpoint = forceFresh
          ? '/api/tenant/addons/status?fresh=1'
          : '/api/tenant/addons/status';
        const headers: Record<string, string> = {
          Authorization: `Bearer ${token}`,
        };
        if (!forceFresh && currentSnapshot?.etag) {
          headers['If-None-Match'] = currentSnapshot.etag;
        }

        const res = await fetch(endpoint, {
          headers,
          cache: 'no-store',
        });

        if (res.status === 304 && currentSnapshot && tenantId) {
          const refreshed: TenantAddonsSnapshotState = {
            ...currentSnapshot,
            etag: res.headers.get('ETag') || currentSnapshot.etag,
            fetchedAt: Date.now(),
            isDirty: false,
          };
          commitSnapshot(refreshed);
          return;
        }

        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok || !data.addons) {
          setStatusError(data?.error || 'Gagal memuat status add-on dari server.');
          return;
        }
        const nextAddons = data.addons as Partial<Record<AddonCode, EffectiveAddonAccess>>;
        const nextSnapshot: TenantAddonsSnapshotState = {
          tenantId: tenantId || 'no-tenant',
          addons: nextAddons,
          version: typeof data.version === 'string' ? data.version : null,
          etag: res.headers.get('ETag') || (typeof data.etag === 'string' ? data.etag : null),
          fetchedAt: Date.now(),
          isDirty: false,
        };
        commitSnapshot(nextSnapshot);
      } catch (err: unknown) {
        setStatusError(
          err instanceof Error ? err.message : 'Koneksi bermasalah saat memeriksa status add-on.'
        );
      } finally {
        setIsInitialLoading(false);
        setIsManualRefreshing(false);
      }
    },
    [commitSnapshot, getAccessToken, isDemoMode, tenantId]
  );

  useEffect(() => {
    const loadIdentity = `${isDemoMode ? 'demo' : 'live'}::${addonsCacheKey}`;
    if (loadedKeyRef.current === loadIdentity) return;
    loadedKeyRef.current = loadIdentity;
    const hydrated = readCachedSnapshot();
    if (hydrated) {
      snapshotRef.current = hydrated;
      setAddonsMap(hydrated.addons);
      setIsInitialLoading(false);
      if (isAddonsSnapshotFresh(hydrated, tenantId)) {
        return;
      }
    }
    void loadAddonStatuses({ fresh: false, manual: false });
  }, [addonsCacheKey, isDemoMode, loadAddonStatuses, readCachedSnapshot, tenantId]);

  const handleToggleOnlineOrderOwner = async (nextEnabled: boolean) => {
    if (!isTenantOwner || isDemoMode || onlineOrderToggleBusy) return;
    const currentEntry = addonsMap.online_order;
    if (!currentEntry || (!currentEntry.canAccess && currentEntry.lockReason !== 'DISABLED_BY_OWNER')) {
      return;
    }

    const seq = ++toggleSeqRef.current;
    const previousSnapshot: TenantAddonsSnapshotState = snapshotRef.current
      ? {
          ...snapshotRef.current,
          addons: { ...snapshotRef.current.addons },
        }
      : {
          tenantId: tenantId || 'no-tenant',
          addons: { ...addonsMap },
          version: null,
          etag: null,
          fetchedAt: Date.now(),
          isDirty: false,
        };

    // Optimistic UI update seketika (<16ms)
    const optimisticEntry: EffectiveAddonAccess = {
      ...currentEntry,
      disabledByOwner: !nextEnabled,
      canAccess: nextEnabled,
      lockReason: nextEnabled ? null : 'DISABLED_BY_OWNER',
      lockMessage: nextEnabled
        ? ''
        : 'Add-on Online Order dinonaktifkan sementara oleh Owner.',
    };
    const optimisticSnapshot: TenantAddonsSnapshotState = {
      ...previousSnapshot,
      addons: {
        ...previousSnapshot.addons,
        online_order: optimisticEntry,
      },
      fetchedAt: Date.now(),
      isDirty: false,
    };
    commitSnapshot(optimisticSnapshot);

    setOnlineOrderToggleBusy(true);
    setOnlineOrderFeedback(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        if (seq === toggleSeqRef.current) {
          commitSnapshot(previousSnapshot);
        }
        setOnlineOrderFeedback({
          type: 'error',
          text: 'Sesi login tidak ditemukan. Perubahan saklar dibatalkan.',
        });
        return;
      }
      const res = await fetch('/api/tenant/addons/online_order/owner-toggle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      const data = await res.json().catch(() => ({}));
      if (seq !== toggleSeqRef.current) return;

      if (!res.ok || !data?.ok) {
        // Rollback ke status otoritatif terbaru dari server (jika tersedia) atau snapshot sebelumnya
        if (data?.addons && typeof data.addons === 'object') {
          commitSnapshot({
            tenantId: tenantId || 'no-tenant',
            addons: data.addons as Partial<Record<AddonCode, EffectiveAddonAccess>>,
            version: typeof data.version === 'string' ? data.version : previousSnapshot.version,
            etag: res.headers.get('ETag') || (typeof data.etag === 'string' ? data.etag : previousSnapshot.etag),
            fetchedAt: Date.now(),
            isDirty: false,
          });
        } else {
          commitSnapshot(previousSnapshot);
        }
        setOnlineOrderFeedback({
          type: 'error',
          text:
            data?.error ||
            'Gagal memperbarui status Add-on Online Order. Status dikembalikan ke kondisi semula.',
        });
        return;
      }

      // Commit langsung dari respons otoritatif server (tanpa double-fetch)
      if (data.addons && typeof data.addons === 'object') {
        commitSnapshot({
          tenantId: tenantId || 'no-tenant',
          addons: data.addons as Partial<Record<AddonCode, EffectiveAddonAccess>>,
          version: typeof data.version === 'string' ? data.version : null,
          etag: res.headers.get('ETag') || (typeof data.etag === 'string' ? data.etag : null),
          fetchedAt: Date.now(),
          isDirty: false,
        });
      } else {
        invalidateWorkspaceCacheByPrefix(
          buildWorkspaceCacheKey(tenantId, 'global', 'addons:status', '')
        );
        await loadAddonStatuses({ fresh: true, manual: false });
      }
      setOnlineOrderFeedback({
        type: 'success',
        text: nextEnabled
          ? 'Add-on Online Order (Parser POS) diaktifkan untuk kasir.'
          : 'Add-on Online Order (Parser POS) dinonaktifkan sementara.',
      });
    } catch (err: unknown) {
      if (seq === toggleSeqRef.current) {
        commitSnapshot(previousSnapshot);
      }
      setOnlineOrderFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? `${err.message} Status dikembalikan ke kondisi semula.`
            : 'Gagal menghubungi server. Status dikembalikan ke kondisi semula.',
      });
    } finally {
      if (seq === toggleSeqRef.current) {
        setOnlineOrderToggleBusy(false);
      }
    }
  };

  const handleCopySample = async () => {
    try {
      await navigator.clipboard.writeText(SAMPLE_ONLINE_ORDER_TEXT);
      setCopiedSample(true);
      window.setTimeout(() => setCopiedSample(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const renderStatusBadge = (code: AddonCode) => {
    const entry = addonsMap[code];
    if (isInitialLoading && !entry) {
      return (
        <span className="text-[11px] font-medium text-gray-400">Memeriksa...</span>
      );
    }
    if (!entry) {
      return (
        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md border bg-gray-100 text-gray-600 border-gray-200">
          Terkunci
        </span>
      );
    }
    if (entry.canAccess) {
      return (
        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md border bg-emerald-50 text-emerald-700 border-emerald-200">
          {formatShortDate(entry.effectiveExpiry || entry.expiresAt)}
        </span>
      );
    }
    if (entry.lockReason === 'DISABLED_BY_OWNER') {
      return (
        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md border bg-gray-100 text-gray-700 border-gray-200">
          Nonaktif (Owner)
        </span>
      );
    }
    if (
      entry.lockReason === 'ADDON_EXPIRED' ||
      entry.lockReason === 'TENANT_EXPIRED' ||
      entry.lockReason === 'TENANT_PAST_DUE'
    ) {
      return (
        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md border bg-amber-50 text-amber-800 border-amber-200">
          Kedaluwarsa
        </span>
      );
    }
    if (entry.lockReason === 'REVOKED_BY_DEVELOPER') {
      return (
        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md border bg-rose-50 text-rose-700 border-rose-200">
          Dicabut
        </span>
      );
    }
    if (entry.lockReason === 'ADDON_NOT_STARTED') {
      return (
        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md border bg-blue-50 text-blue-700 border-blue-200">
          Terjadwal
        </span>
      );
    }
    if (entry.lockReason === 'GLOBAL_KILL_SWITCH' || entry.lockReason === 'TENANT_SUSPENDED') {
      return (
        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md border bg-amber-50 text-amber-800 border-amber-200">
          Ditangguhkan
        </span>
      );
    }
    return (
      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md border bg-gray-100 text-gray-600 border-gray-200">
        Terkunci
      </span>
    );
  };

  const onlineOrderStatus = addonsMap.online_order;
  const canOwnerToggleOnlineOrder = Boolean(
    isTenantOwner &&
      !isDemoMode &&
      onlineOrderStatus &&
      (onlineOrderStatus.canAccess || onlineOrderStatus.lockReason === 'DISABLED_BY_OWNER')
  );

  return (
    <div className="space-y-6">
      {/* Hub Header & 4-Addon Selector Grid */}
      <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-gray-900">Hub Pengaturan Add-on</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Kelola seluruh add-on toko di satu tempat: AI Assistant, Online Order (Parser POS),
              Midtrans Payment Gateway, dan Online Store (Etalase Publik).
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {!isTenantOwner && (
              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                Admin Cabang · Sebagian pengaturan khusus Owner
              </span>
            )}
            {!isDemoMode && (
              <button
                type="button"
                disabled={isManualRefreshing}
                onClick={() => void loadAddonStatuses({ fresh: true, manual: true })}
                className="px-2.5 py-1 rounded-lg border border-gray-200 bg-white text-[11px] font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                {isManualRefreshing ? 'Menyegarkan...' : 'Segarkan Status'}
              </button>
            )}
          </div>
        </div>

        {statusError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {statusError}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {ALL_ADDON_CODES.map((code) => {
            const meta = ADDON_METADATA[code];
            const isSelected = selectedAddon === code;
            return (
              <button
                key={code}
                type="button"
                onClick={() => handleSelectAddon(code)}
                className={`text-left rounded-xl border p-3.5 transition-all flex flex-col justify-between gap-2.5 ${
                  isSelected
                    ? 'border-indigo-600 bg-indigo-50/60 ring-2 ring-indigo-600/20'
                    : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50/60'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-bold text-gray-900 leading-snug">
                      {meta.shortLabel}
                    </span>
                    {renderStatusBadge(code)}
                  </div>
                  <p className="text-[11px] font-medium text-indigo-700/90 leading-snug">
                    {meta.roleTag}
                  </p>
                </div>
                <p className="text-[11px] text-gray-500 leading-relaxed line-clamp-2">
                  {meta.description}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Add-on Workspace (kept mounted after first visit to avoid reloading on tab switch) */}
      {visitedAddons.includes('ai_assistant') && (
        <div className={selectedAddon === 'ai_assistant' ? '' : 'hidden'}>
          {renderAiSettingsPanel()}
        </div>
      )}

      {visitedAddons.includes('online_order') && (
        <div className={selectedAddon === 'online_order' ? '' : 'hidden'}>
          <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-100 pb-4">
              <div>
                <h3 className="text-lg font-bold text-gray-900">
                  Online Order — Parser Teks di Menu Penjualan
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Alat bantu <strong>internal kasir</strong> untuk menempel (paste) teks pesanan dari
                  WhatsApp/chat agar otomatis mengisi form Order POS beserta ukuran, bahan, dan
                  finishing.
                </p>
              </div>
              <div>{renderStatusBadge('online_order')}</div>
            </div>

            {/* Clarity callout differentiating Online Order vs Online Store */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3.5">
                <p className="text-xs font-bold text-indigo-900">
                  Online Order (Modul Ini — Internal Kasir)
                </p>
                <p className="text-xs text-indigo-800/90 mt-1 leading-relaxed">
                  Berjalan di <strong>Menu Penjualan → Mode Simulasi → Pesanan Online</strong>. Kasir
                  menempel teks terstruktur dari WhatsApp/pelanggan lalu klik parse untuk mengisi
                  item order lebih cepat.
                </p>
              </div>
              <div className="rounded-lg border border-gray-200 bg-gray-50 p-3.5 flex flex-col justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-gray-900">
                    Berbeda dengan Online Store (Etalase Publik)
                  </p>
                  <p className="text-xs text-gray-600 mt-1 leading-relaxed">
                    Online Store adalah website katalog publik di{' '}
                    <span className="font-mono">{getPlatformOrderDomain()}/&lt;nama-toko&gt;-xxxx</span>{' '}
                    tempat pelanggan memilih produk sendiri. Output WA dari Online Store juga 100%
                    kompatibel ditempel ke parser Online Order ini.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleSelectAddon('online_store')}
                  className="self-start text-xs font-semibold text-indigo-700 hover:underline"
                >
                  Buka pengaturan Online Store →
                </button>
              </div>
            </div>

            {onlineOrderFeedback && (
              <div
                className={`rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
                  onlineOrderFeedback.type === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-red-200 bg-red-50 text-red-700'
                }`}
              >
                {onlineOrderFeedback.text}
              </div>
            )}

            {/* Owner self-toggle */}
            <div className="rounded-xl border border-gray-200 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-gray-900">
                  Status Add-on Online Order
                </p>
                <p className="text-xs text-gray-500 mt-0.5">
                  {onlineOrderStatus?.canAccess
                    ? 'Aktif dan siap digunakan di Menu Penjualan → Mode Simulasi.'
                    : onlineOrderStatus?.lockMessage
                      ? onlineOrderStatus.lockMessage
                      : `Belum diaktifkan pada akun toko ini.${
                          supportContact ? ` Hubungi Developer: ${supportContact}.` : ''
                        }`}
                </p>
              </div>
              {canOwnerToggleOnlineOrder && onlineOrderStatus && (
                <button
                  type="button"
                  disabled={onlineOrderToggleBusy}
                  onClick={() =>
                    void handleToggleOnlineOrderOwner(onlineOrderStatus.disabledByOwner)
                  }
                  className={`px-4 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                    !onlineOrderStatus.disabledByOwner
                      ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                      : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                  } disabled:opacity-50`}
                >
                  {onlineOrderToggleBusy
                    ? 'Menyimpan...'
                    : !onlineOrderStatus.disabledByOwner
                      ? 'Aktif (Nonaktifkan Sementara)'
                      : 'Aktifkan Kembali'}
                </button>
              )}
            </div>

            {/* Sample Format */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-gray-800">
                  Contoh Format Teks yang Didukung Parser Online Order
                </p>
                <button
                  type="button"
                  onClick={() => void handleCopySample()}
                  className="text-xs font-semibold text-indigo-700 hover:underline"
                >
                  {copiedSample ? 'Contoh Tersalin!' : 'Salin Contoh Format'}
                </button>
              </div>
              <pre className="rounded-lg bg-gray-900 text-gray-100 p-3.5 text-[11px] font-mono overflow-x-auto leading-relaxed">
                {SAMPLE_ONLINE_ORDER_TEXT}
              </pre>
            </div>
          </div>
        </div>
      )}

      {visitedAddons.includes('midtrans_gateway') && (
        <div className={selectedAddon === 'midtrans_gateway' ? '' : 'hidden'}>
          {isTenantOwner ? (
            <OwnerMidtransSettingsPanel
              getAccessToken={getAccessToken}
              isDemoMode={isDemoMode}
              supportContact={supportContact}
            />
          ) : (
            <div className="bg-white border border-amber-200 rounded-xl p-6 space-y-2">
              <h3 className="text-base font-bold text-gray-900">
                Integrasi Midtrans Payment Gateway (Khusus Owner)
              </h3>
              <p className="text-xs text-gray-600 leading-relaxed">
                Pengaturan kredensial Midtrans (Server Key, Client Key, dan mode Sandbox/Production)
                hanya dapat diakses oleh <strong>Owner Toko</strong> demi keamanan transaksi pembayaran.
              </p>
            </div>
          )}
        </div>
      )}

      {visitedAddons.includes('online_store') && (
        <div className={selectedAddon === 'online_store' ? '' : 'hidden'}>
          <TenantOnlineStorePanel
            tenantId={tenantId}
            addonAccessSnapshot={addonsMap.online_store || null}
            addonsSnapshot={snapshotRef.current}
            onAddonsSnapshotUpdated={commitSnapshot}
            branches={branches}
            storeName={storeName}
            storePhone={storePhone}
            storeAddress={storeAddress}
            storeOpenHours={storeOpenHours}
            tenantFallbackLogoUrl={tenantFallbackLogoUrl}
            isTenantOwner={isTenantOwner}
            currentUserLevel={currentUserLevel}
            isDemoMode={isDemoMode}
            getAccessToken={getAccessToken}
            supportContact={supportContact}
            onAddonStatusChanged={() => void loadAddonStatuses({ fresh: true, manual: false })}
          />
        </div>
      )}
    </div>
  );
};

export default TenantAddonsHubPanel;
