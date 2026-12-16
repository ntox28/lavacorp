import React, { useState, useEffect, useCallback } from 'react';
import type { BranchItem } from '../types';
import {
  ADDON_METADATA,
  ALL_ADDON_CODES,
  type AddonCode,
} from '../shared/tenantAiTypes';
import OwnerMidtransSettingsPanel from './OwnerMidtransSettingsPanel';
import TenantOnlineStorePanel from './TenantOnlineStorePanel';

interface AddonStatusEntry {
  addonCode: AddonCode;
  isActive: boolean;
  isDeveloperEnabled: boolean;
  isOwnerEnabled: boolean;
  isExpired: boolean;
  expiresAt: string | null;
  lockReason?: string;
}

interface TenantAddonsHubPanelProps {
  initialAddonCode?: AddonCode;
  branches: BranchItem[];
  storeName: string;
  storePhone?: string;
  storeAddress?: string;
  storeOpenHours?: string;
  isTenantOwner: boolean;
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
  if (Number.isNaN(d.getTime())) return iso;
  return `s.d. ${d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })}`;
};

const TenantAddonsHubPanel: React.FC<TenantAddonsHubPanelProps> = ({
  initialAddonCode = 'ai_assistant',
  branches,
  storeName,
  storePhone,
  storeAddress,
  storeOpenHours,
  isTenantOwner,
  isDemoMode,
  getAccessToken,
  supportContact,
  renderAiSettingsPanel,
}) => {
  const [selectedAddon, setSelectedAddon] = useState<AddonCode>(initialAddonCode);
  const [addonsMap, setAddonsMap] = useState<Partial<Record<AddonCode, AddonStatusEntry>>>({});
  const [isLoadingStatus, setIsLoadingStatus] = useState(false);
  const [onlineOrderToggleBusy, setOnlineOrderToggleBusy] = useState(false);
  const [onlineOrderFeedback, setOnlineOrderFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [copiedSample, setCopiedSample] = useState(false);

  useEffect(() => {
    setSelectedAddon(initialAddonCode);
  }, [initialAddonCode]);

  const loadAddonStatuses = useCallback(async () => {
    if (isDemoMode) {
      setAddonsMap({
        ai_assistant: {
          addonCode: 'ai_assistant',
          isActive: true,
          isDeveloperEnabled: true,
          isOwnerEnabled: true,
          isExpired: false,
          expiresAt: null,
        },
        online_order: {
          addonCode: 'online_order',
          isActive: true,
          isDeveloperEnabled: true,
          isOwnerEnabled: true,
          isExpired: false,
          expiresAt: null,
        },
        midtrans_gateway: {
          addonCode: 'midtrans_gateway',
          isActive: false,
          isDeveloperEnabled: false,
          isOwnerEnabled: true,
          isExpired: false,
          expiresAt: null,
        },
        online_store: {
          addonCode: 'online_store',
          isActive: false,
          isDeveloperEnabled: false,
          isOwnerEnabled: true,
          isExpired: false,
          expiresAt: null,
        },
      });
      return;
    }

    setIsLoadingStatus(true);
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch('/api/tenant/addons/status', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok && data.addons) {
        setAddonsMap(data.addons);
      }
    } catch {
      // Non-blocking fallback
    } finally {
      setIsLoadingStatus(false);
    }
  }, [getAccessToken, isDemoMode]);

  useEffect(() => {
    void loadAddonStatuses();
  }, [loadAddonStatuses]);

  const handleToggleOnlineOrderOwner = async (nextEnabled: boolean) => {
    if (!isTenantOwner || isDemoMode) return;
    setOnlineOrderToggleBusy(true);
    setOnlineOrderFeedback(null);
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch('/api/tenant/addons/online_order/owner-toggle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ isOwnerEnabled: nextEnabled }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setOnlineOrderFeedback({
          type: 'error',
          text: data?.error || 'Gagal memperbarui status Add-on Online Order.',
        });
        return;
      }
      setOnlineOrderFeedback({
        type: 'success',
        text: nextEnabled
          ? 'Add-on Online Order (Parser POS) diaktifkan untuk kasir.'
          : 'Add-on Online Order (Parser POS) dinonaktifkan sementara.',
      });
      await loadAddonStatuses();
    } catch (err: any) {
      setOnlineOrderFeedback({
        type: 'error',
        text: err?.message || 'Gagal menghubungi server.',
      });
    } finally {
      setOnlineOrderToggleBusy(false);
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
    if (isLoadingStatus && !entry) {
      return (
        <span className="text-[11px] font-medium text-gray-400">Memeriksa...</span>
      );
    }
    if (!entry || !entry.isDeveloperEnabled) {
      return (
        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md border bg-gray-100 text-gray-600 border-gray-200">
          Terkunci
        </span>
      );
    }
    if (entry.isExpired) {
      return (
        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md border bg-amber-50 text-amber-800 border-amber-200">
          Kedaluwarsa
        </span>
      );
    }
    if (!entry.isOwnerEnabled) {
      return (
        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md border bg-gray-100 text-gray-700 border-gray-200">
          Nonaktif (Owner)
        </span>
      );
    }
    return (
      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md border bg-emerald-50 text-emerald-700 border-emerald-200">
        {formatShortDate(entry.expiresAt)}
      </span>
    );
  };

  const onlineOrderStatus = addonsMap.online_order;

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
          {!isTenantOwner && (
            <span className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
              Admin Cabang · Sebagian pengaturan khusus Owner
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {ALL_ADDON_CODES.map((code) => {
            const meta = ADDON_METADATA[code];
            const isSelected = selectedAddon === code;
            return (
              <button
                key={code}
                type="button"
                onClick={() => setSelectedAddon(code)}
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

      {/* Selected Add-on Workspace */}
      {selectedAddon === 'ai_assistant' && <div>{renderAiSettingsPanel()}</div>}

      {selectedAddon === 'online_order' && (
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
                  <span className="font-mono">order.nalamedia.com/&lt;nama-toko&gt;-xxxx</span>{' '}
                  tempat pelanggan memilih produk sendiri. Output WA dari Online Store juga 100%
                  kompatibel ditempel ke parser Online Order ini.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAddon('online_store')}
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
                {onlineOrderStatus?.isDeveloperEnabled && !onlineOrderStatus.isExpired
                  ? onlineOrderStatus.isOwnerEnabled
                    ? 'Aktif dan siap digunakan di Menu Penjualan → Mode Simulasi.'
                    : 'Dinonaktifkan sementara oleh Owner.'
                  : onlineOrderStatus?.isExpired
                    ? 'Masa aktif add-on telah berakhir. Hubungi Developer untuk perpanjangan.'
                    : `Belum diaktifkan pada akun toko ini.${
                        supportContact ? ` Hubungi Developer: ${supportContact}.` : ''
                      }`}
              </p>
            </div>
            {isTenantOwner &&
              !isDemoMode &&
              onlineOrderStatus?.isDeveloperEnabled &&
              !onlineOrderStatus.isExpired && (
                <button
                  type="button"
                  disabled={onlineOrderToggleBusy}
                  onClick={() =>
                    void handleToggleOnlineOrderOwner(!onlineOrderStatus.isOwnerEnabled)
                  }
                  className={`px-4 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                    onlineOrderStatus.isOwnerEnabled
                      ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                      : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                  } disabled:opacity-50`}
                >
                  {onlineOrderToggleBusy
                    ? 'Menyimpan...'
                    : onlineOrderStatus.isOwnerEnabled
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
      )}

      {selectedAddon === 'midtrans_gateway' &&
        (isTenantOwner ? (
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
        ))}

      {selectedAddon === 'online_store' && (
        <TenantOnlineStorePanel
          branches={branches}
          storeName={storeName}
          storePhone={storePhone}
          storeAddress={storeAddress}
          storeOpenHours={storeOpenHours}
          isTenantOwner={isTenantOwner}
          isDemoMode={isDemoMode}
          getAccessToken={getAccessToken}
          supportContact={supportContact}
          onAddonStatusChanged={() => void loadAddonStatuses()}
        />
      )}
    </div>
  );
};

export default TenantAddonsHubPanel;
