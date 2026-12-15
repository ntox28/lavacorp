import React, { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_TENANT_MIDTRANS_PAYMENT_METHODS,
  TENANT_MIDTRANS_PAYMENT_METHOD_OPTIONS,
  type EffectiveAddonAccess,
  type TenantMidtransConfigPublic,
  type TenantMidtransConfigResponse,
  type TenantMidtransEnvironment,
  type TenantMidtransPaymentMethodCode,
  type TenantMidtransTestResult,
} from '../shared/tenantAiTypes';
import {
  ArrowPathIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
  EyeIcon,
  EyeSlashIcon,
  KeyIcon,
  LockClosedIcon,
  ShieldCheckIcon,
} from './Icons';

interface OwnerMidtransSettingsPanelProps {
  getAccessToken: () => Promise<string | null>;
  isDemoMode?: boolean;
  supportContact?: string;
}

const formatDateId = (iso?: string | null): string => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

const formatDateTimeId = (iso?: string | null): string => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const getAddonStatusBadge = (
  access: EffectiveAddonAccess | null
): { label: string; className: string } => {
  if (!access) {
    return { label: 'Memuat...', className: 'bg-gray-100 text-gray-600 border-gray-200' };
  }
  if (access.canAccess) {
    return { label: 'Add-on Aktif', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  }
  switch (access.lockReason) {
    case 'DISABLED_BY_OWNER':
      return { label: 'Dijeda oleh Owner', className: 'bg-slate-100 text-slate-700 border-slate-200' };
    case 'TENANT_PAST_DUE':
    case 'TENANT_SUSPENDED':
    case 'TENANT_EXPIRED':
    case 'TENANT_INACTIVE':
      return { label: 'Langganan Tidak Aktif', className: 'bg-red-50 text-red-700 border-red-200' };
    case 'ADDON_EXPIRED':
      return { label: 'Add-on Kedaluwarsa', className: 'bg-amber-50 text-amber-800 border-amber-200' };
    case 'ADDON_NOT_STARTED':
      return { label: 'Add-on Terjadwal', className: 'bg-sky-50 text-sky-700 border-sky-200' };
    case 'REVOKED_BY_DEVELOPER':
      return { label: 'Akses Dicabut', className: 'bg-rose-50 text-rose-700 border-rose-200' };
    default:
      return { label: 'Add-on Belum Aktif', className: 'bg-amber-50 text-amber-800 border-amber-200' };
  }
};

const OwnerMidtransSettingsPanel: React.FC<OwnerMidtransSettingsPanelProps> = ({
  getAccessToken,
  isDemoMode = false,
  supportContact = '',
}) => {
  const [isLoading, setIsLoading] = useState(!isDemoMode);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isToggling, setIsToggling] = useState(false);
  const [isTesting, setIsTesting] = useState(false);

  const [schemaNotReady, setSchemaNotReady] = useState(false);
  const [masterKeyConfigured, setMasterKeyConfigured] = useState(true);
  const [addonAccess, setAddonAccess] = useState<EffectiveAddonAccess | null>(null);
  const [canConfigure, setCanConfigure] = useState(false);
  const [savedConfig, setSavedConfig] = useState<TenantMidtransConfigPublic | null>(null);

  // Form state (plaintext serverKey only lives in memory until saved, then cleared)
  const [environment, setEnvironment] = useState<TenantMidtransEnvironment>('sandbox');
  const [merchantId, setMerchantId] = useState('');
  const [clientKey, setClientKey] = useState('');
  const [serverKeyInput, setServerKeyInput] = useState('');
  const [showServerKey, setShowServerKey] = useState(false);
  const [isEnabledByOwner, setIsEnabledByOwner] = useState(false);
  const [allowedPaymentMethods, setAllowedPaymentMethods] = useState<
    TenantMidtransPaymentMethodCode[]
  >([...DEFAULT_TENANT_MIDTRANS_PAYMENT_METHODS]);

  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [testFeedback, setTestFeedback] = useState<TenantMidtransTestResult | null>(null);

  const applyServerResponse = useCallback((data: TenantMidtransConfigResponse) => {
    setSchemaNotReady(Boolean(data.schemaNotReady));
    setMasterKeyConfigured(Boolean(data.masterKeyConfigured));
    setAddonAccess(data.addonAccess || null);
    setCanConfigure(Boolean(data.canConfigure));
    if (data.config) {
      setSavedConfig(data.config);
      setEnvironment(data.config.environment || 'sandbox');
      setMerchantId(data.config.merchantId || '');
      setClientKey(data.config.clientKey || '');
      setIsEnabledByOwner(Boolean(data.config.isEnabledByOwner));
      setAllowedPaymentMethods(
        Array.isArray(data.config.allowedPaymentMethods) &&
          data.config.allowedPaymentMethods.length > 0
          ? data.config.allowedPaymentMethods
          : [...DEFAULT_TENANT_MIDTRANS_PAYMENT_METHODS]
      );
    }
  }, []);

  const loadConfig = useCallback(
    async (silent = false) => {
      if (isDemoMode) {
        setIsLoading(false);
        return;
      }
      if (silent) setIsRefreshing(true);
      else setIsLoading(true);
      setErrorMsg('');
      try {
        const token = await getAccessToken();
        if (!token) throw new Error('Sesi login tidak ditemukan. Silakan masuk ulang.');

        const res = await fetch('/api/tenant/midtrans/config', {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = (await res.json().catch(() => ({}))) as TenantMidtransConfigResponse;
        if (!res.ok) {
          throw new Error(json?.error || `Gagal memuat konfigurasi Midtrans (HTTP ${res.status}).`);
        }
        applyServerResponse(json);
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Gagal memuat konfigurasi Midtrans Payment Gateway.'
        );
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [getAccessToken, isDemoMode, applyServerResponse]
  );

  useEffect(() => {
    void loadConfig(false);
  }, [loadConfig]);

  const handleTogglePaymentMethod = (code: TenantMidtransPaymentMethodCode) => {
    setAllowedPaymentMethods((prev) => {
      if (prev.includes(code)) {
        if (prev.length <= 1) return prev; // Minimal 1 metode tetap dipilih
        return prev.filter((item) => item !== code);
      }
      return [...prev, code];
    });
  };

  const handleQuickToggleOwner = async () => {
    if (!canConfigure || isToggling || schemaNotReady) return;
    setErrorMsg('');
    setSuccessMsg('');
    const nextValue = !isEnabledByOwner;

    if (nextValue && (!savedConfig?.clientKey || !savedConfig?.hasServerKey)) {
      setErrorMsg(
        'Simpan Client Key dan Server Key Midtrans terlebih dahulu sebelum mengaktifkan gateway.'
      );
      return;
    }

    setIsToggling(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch('/api/tenant/midtrans/toggle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ isEnabledByOwner: nextValue }),
      });
      const json = (await res.json().catch(() => ({}))) as TenantMidtransConfigResponse;
      if (!res.ok) {
        throw new Error(json?.error || `Gagal mengubah status Midtrans (HTTP ${res.status}).`);
      }
      applyServerResponse(json);
      setSuccessMsg(
        nextValue
          ? 'Integrasi Midtrans toko berhasil diaktifkan kembali.'
          : 'Integrasi Midtrans toko dijeda sementara. Kredensial tersimpan tetap aman.'
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengubah status Midtrans.');
    } finally {
      setIsToggling(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canConfigure || isSaving || schemaNotReady) return;

    setErrorMsg('');
    setSuccessMsg('');
    setTestFeedback(null);

    const trimmedClientKey = clientKey.trim();
    const trimmedServerKey = serverKeyInput.trim();
    if (isEnabledByOwner && (!trimmedClientKey || (!trimmedServerKey && !savedConfig?.hasServerKey))) {
      setErrorMsg('Client Key dan Server Key Midtrans wajib diisi jika status aktif dipilih.');
      return;
    }

    setIsSaving(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch('/api/tenant/midtrans/config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          environment,
          merchantId: merchantId.trim(),
          clientKey: trimmedClientKey,
          ...(trimmedServerKey ? { serverKey: trimmedServerKey } : {}),
          isEnabledByOwner,
          allowedPaymentMethods,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as TenantMidtransConfigResponse & {
        serverKeyUpdated?: boolean;
      };
      if (!res.ok) {
        throw new Error(json?.error || `Gagal menyimpan konfigurasi Midtrans (HTTP ${res.status}).`);
      }

      applyServerResponse(json);
      setServerKeyInput('');
      setShowServerKey(false);
      setSuccessMsg(
        json.serverKeyUpdated
          ? 'Konfigurasi & Server Key Midtrans berhasil dienkripsi dan disimpan. Silakan klik "Test Koneksi" untuk verifikasi.'
          : 'Konfigurasi Midtrans berhasil disimpan.'
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi Midtrans.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestConnection = async () => {
    if (!canConfigure || isTesting || schemaNotReady) return;

    setErrorMsg('');
    setSuccessMsg('');
    setTestFeedback(null);

    const trimmedServerKey = serverKeyInput.trim();
    if (!trimmedServerKey && !savedConfig?.hasServerKey) {
      setErrorMsg('Masukkan Server Key Midtrans terlebih dahulu sebelum menjalankan Test Koneksi.');
      return;
    }

    setIsTesting(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sesi login tidak ditemukan.');

      const res = await fetch('/api/tenant/midtrans/test-connection', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          environment,
          merchantId: merchantId.trim(),
          clientKey: clientKey.trim(),
          ...(trimmedServerKey ? { serverKey: trimmedServerKey } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        testResult?: TenantMidtransTestResult;
        config?: TenantMidtransConfigPublic;
      };
      if (!res.ok) {
        throw new Error(json?.error || `Gagal menguji koneksi Midtrans (HTTP ${res.status}).`);
      }
      if (json.testResult) {
        setTestFeedback(json.testResult);
      }
      if (json.config) {
        setSavedConfig(json.config);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menguji koneksi Midtrans.');
    } finally {
      setIsTesting(false);
    }
  };

  if (isDemoMode) {
    return (
      <div className="bg-white border border-gray-200 rounded-xl p-6 space-y-3">
        <div className="flex items-center gap-2.5">
          <ShieldCheckIcon className="h-6 w-6 text-pink-600 shrink-0" />
          <div>
            <h3 className="text-base font-bold text-gray-900">Integrasi Midtrans Payment Gateway</h3>
            <p className="text-xs text-gray-500">Khusus akun Owner utama pada workspace produksi.</p>
          </div>
        </div>
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          Pengaturan kredensial Midtrans Payment Gateway dinonaktifkan pada <strong>Mode Demo</strong> untuk menjaga
          isolasi data. Pada akun produksi, Owner dapat memasukkan kredensial Midtrans milik toko sendiri setelah
          Add-on diaktifkan oleh pengembang.
        </div>
      </div>
    );
  }

  const addonBadge = getAddonStatusBadge(addonAccess);
  const formLocked = !canConfigure || schemaNotReady || isSaving || isTesting;

  return (
    <div className="space-y-5">
      {/* Header Card & Entitlement Status */}
      <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheckIcon className="h-5 w-5 text-pink-600 shrink-0" />
              <h3 className="text-lg font-bold text-gray-900">Integrasi Midtrans Payment Gateway</h3>
              <span
                className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-[11px] font-semibold ${addonBadge.className}`}
              >
                {addonBadge.label}
              </span>
            </div>
            <p className="text-xs text-gray-500 mt-1">
              Hubungkan akun Midtrans milik toko Anda sendiri untuk menerima pembayaran QRIS, Virtual Account, dan
              e-wallet pelanggan. Pengaturan ini khusus <strong>Owner utama</strong> dan terpisah dari pembayaran
              langganan aplikasi.
            </p>
          </div>

          <button
            type="button"
            disabled={isLoading || isRefreshing}
            onClick={() => void loadConfig(true)}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 shrink-0"
          >
            <ArrowPathIcon className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-pink-600' : ''}`} />
            <span>Muat Ulang</span>
          </button>
        </div>

        {/* Status Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="rounded-lg border border-gray-200 bg-gray-50 px-3.5 py-2.5">
            <p className="text-gray-500">Masa Berlaku Add-on</p>
            <p className="font-bold text-gray-900 mt-0.5">
              {addonAccess?.effectiveExpiry
                ? `s.d. ${formatDateId(addonAccess.effectiveExpiry)}`
                : addonAccess?.canAccess
                  ? 'Mengikuti Masa Aktif Toko'
                  : 'Belum Aktif'}
            </p>
            <p className="text-[11px] text-gray-500 mt-0.5">
              Batas mengikuti langganan toko Anda
            </p>
          </div>

          <div className="rounded-lg border border-gray-200 bg-gray-50 px-3.5 py-2.5">
            <p className="text-gray-500">Status Koneksi Terakhir</p>
            <p
              className={`font-bold mt-0.5 ${
                savedConfig?.connectionStatus === 'connected'
                  ? 'text-emerald-700'
                  : savedConfig?.connectionStatus === 'failed'
                    ? 'text-red-600'
                    : 'text-gray-700'
              }`}
            >
              {savedConfig?.connectionStatus === 'connected'
                ? `Terhubung (${savedConfig.environment === 'production' ? 'Production' : 'Sandbox'})`
                : savedConfig?.connectionStatus === 'failed'
                  ? 'Gagal Terhubung'
                  : 'Belum Diuji'}
            </p>
            <p className="text-[11px] text-gray-500 mt-0.5">
              {savedConfig?.lastTestedAt
                ? `Diuji: ${formatDateTimeId(savedConfig.lastTestedAt)}`
                : 'Klik Test Koneksi setelah mengisi key'}
            </p>
          </div>

          <div className="rounded-lg border border-gray-200 bg-gray-50 px-3.5 py-2.5">
            <p className="text-gray-500">Status Server Key</p>
            <p className="font-bold text-gray-900 mt-0.5 font-mono truncate">
              {savedConfig?.hasServerKey
                ? savedConfig.serverKeyMasked || 'Tersimpan Terenkripsi'
                : 'Belum Diatur'}
            </p>
            <p className="text-[11px] text-gray-500 mt-0.5">
              Terenkripsi AES-256-GCM di server
            </p>
          </div>
        </div>

        {/* Migration / Master Key / Lock Notices */}
        {schemaNotReady && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 flex items-start gap-2.5 text-xs text-amber-900">
            <ExclamationTriangleIcon className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Tabel Midtrans Tenant Belum Siap</p>
              <p className="mt-0.5">
                Administrator sistem perlu menjalankan migrasi{' '}
                <span className="font-mono font-semibold">
                  supabase_stage3_22_tenant_payment_gateways_phase_b.sql
                </span>{' '}
                di Supabase SQL Editor terlebih dahulu.
              </p>
            </div>
          </div>
        )}

        {!masterKeyConfigured && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 flex items-start gap-2.5 text-xs text-amber-900">
            <KeyIcon className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Kunci Enkripsi Server Belum Dikonfigurasi</p>
              <p className="mt-0.5">
                Environment variable <span className="font-mono font-semibold">ADDON_CREDENTIALS_MASTER_KEY</span>{' '}
                belum tersedia di server. Penyimpanan Server Key Midtrans akan aktif segera setelah kunci server
                dipasang.
              </p>
            </div>
          </div>
        )}

        {!isLoading && addonAccess && !canConfigure && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 flex items-start gap-3 text-xs text-red-900">
            <LockClosedIcon className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold">Add-on Midtrans Payment Gateway Sedang Terkunci</p>
              <p>{addonAccess.lockMessage || 'Add-on Midtrans belum diaktifkan oleh pengembang.'}</p>
              {supportContact && (
                <p className="text-red-800">
                  Hubungi pengembang ({supportContact}) untuk aktivasi atau perpanjangan Add-on. Konfigurasi yang
                  sudah pernah Anda simpan tetap aman dan tidak dihapus.
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Feedback Alerts */}
      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <ExclamationTriangleIcon className="h-4 w-4 text-red-600 shrink-0" />
            <span className="break-words">{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="font-semibold text-red-700 hover:underline shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {successMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircleIcon className="h-4 w-4 text-emerald-600 shrink-0" />
            <span className="break-words">{successMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMsg('')}
            className="font-semibold text-emerald-700 hover:underline shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {testFeedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex items-start gap-2.5 ${
            testFeedback.connected
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          {testFeedback.connected ? (
            <CheckCircleIcon className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <ExclamationTriangleIcon className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
          )}
          <div>
            <p className="font-bold">
              {testFeedback.connected
                ? `Test Koneksi Berhasil (${testFeedback.environment.toUpperCase()})`
                : `Test Koneksi Gagal (${testFeedback.environment.toUpperCase()})`}
            </p>
            <p className="mt-0.5">{testFeedback.message}</p>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="bg-white border border-gray-200 rounded-xl p-8 text-center text-sm text-gray-500">
          Memuat konfigurasi Midtrans Payment Gateway...
        </div>
      ) : (
        <>
          {/* Sakelar Aktivasi Owner (Pause / Resume tanpa menghapus key) */}
          <div className="bg-white border border-gray-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-gray-900">Aktifkan Midtrans untuk Toko Ini</p>
              <p className="text-xs text-gray-500 mt-0.5">
                Anda dapat menjeda Midtrans kapan saja tanpa menghapus kredensial tersimpan maupun masa berlaku Add-on.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={isEnabledByOwner}
              disabled={!canConfigure || schemaNotReady || isToggling}
              onClick={() => void handleQuickToggleOwner()}
              className={`inline-flex items-center gap-2 min-h-[38px] px-4 py-1.5 rounded-lg border text-xs font-bold shrink-0 transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                isEnabledByOwner
                  ? 'bg-emerald-600 text-white border-emerald-700 hover:bg-emerald-700'
                  : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
              }`}
            >
              <span>
                {isToggling
                  ? 'Memproses...'
                  : isEnabledByOwner
                    ? 'Aktif (Klik untuk Jeda)'
                    : 'Nonaktif (Klik untuk Aktifkan)'}
              </span>
            </button>
          </div>

          {/* Form Kredensial & Metode Pembayaran */}
          <form onSubmit={handleSaveConfig} className="bg-white border border-gray-200 rounded-xl p-5 space-y-5">
            <div>
              <h4 className="text-sm font-bold text-gray-900">Kredensial Midtrans Toko</h4>
              <p className="text-xs text-gray-500 mt-0.5">
                Salin Merchant ID, Client Key, dan Server Key dari Midtrans Dashboard (Settings &rarr; Access Keys)
                sesuai mode Sandbox atau Production.
              </p>
            </div>

            {/* Mode Sandbox / Production */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-gray-700">Mode Environment</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(
                  [
                    {
                      value: 'sandbox',
                      title: 'Sandbox (Simulasi / Uji Coba)',
                      desc: 'Gunakan key Sandbox (SB-Mid-... atau Mid-...) untuk uji coba tanpa uang sungguhan.',
                    },
                    {
                      value: 'production',
                      title: 'Production (Live Pembayaran Asli)',
                      desc: 'Gunakan key Mid-... (tanpa SB-) setelah akun Midtrans toko terverifikasi live.',
                    },
                  ] as const
                ).map((opt) => {
                  const selected = environment === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={formLocked}
                      onClick={() => setEnvironment(opt.value)}
                      className={`p-3.5 rounded-xl border text-left transition-colors disabled:opacity-50 ${
                        selected
                          ? opt.value === 'production'
                            ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                            : 'bg-pink-50 border-pink-400 text-pink-950'
                          : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
                      }`}
                    >
                      <p className="text-xs font-bold">{opt.title}</p>
                      <p className="text-[11px] opacity-80 mt-0.5">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Merchant ID, Client Key, Server Key */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Merchant ID
                </label>
                <input
                  type="text"
                  maxLength={64}
                  disabled={formLocked}
                  value={merchantId}
                  onChange={(e) => setMerchantId(e.target.value)}
                  placeholder="Contoh: G123456789"
                  className="w-full min-h-[40px] px-3 py-2 text-sm font-mono bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 disabled:bg-gray-100"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Client Key ({environment === 'production' ? 'Mid-client-...' : 'SB-Mid-client-... / Mid-client-...'})
                </label>
                <input
                  type="text"
                  maxLength={160}
                  disabled={formLocked}
                  value={clientKey}
                  onChange={(e) => setClientKey(e.target.value)}
                  placeholder={
                    environment === 'production'
                      ? 'Mid-client-xxxxxxxx'
                      : 'SB-Mid-client-... atau Mid-client-...'
                  }
                  className="w-full min-h-[40px] px-3 py-2 text-sm font-mono bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 disabled:bg-gray-100"
                />
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-semibold text-gray-700">
                  Server Key ({environment === 'production' ? 'Mid-server-...' : 'SB-Mid-server-... / Mid-server-...'})
                </label>
                {savedConfig?.hasServerKey && (
                  <span className="text-[11px] font-mono font-semibold text-emerald-700">
                    Tersimpan: {savedConfig.serverKeyMasked}
                  </span>
                )}
              </div>
              <div className="relative">
                <input
                  type={showServerKey ? 'text' : 'password'}
                  autoComplete="new-password"
                  maxLength={180}
                  disabled={formLocked}
                  value={serverKeyInput}
                  onChange={(e) => setServerKeyInput(e.target.value)}
                  placeholder={
                    savedConfig?.hasServerKey
                      ? 'Biarkan kosong jika tidak ingin mengganti Server Key tersimpan'
                      : environment === 'production'
                        ? 'Mid-server-xxxxxxxx'
                        : 'SB-Mid-server-... atau Mid-server-...'
                  }
                  className="w-full min-h-[40px] pl-3 pr-10 py-2 text-sm font-mono bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 disabled:bg-gray-100"
                />
                <button
                  type="button"
                  disabled={formLocked}
                  onClick={() => setShowServerKey((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 p-1"
                  aria-label={showServerKey ? 'Sembunyikan Server Key' : 'Tampilkan Server Key'}
                >
                  {showServerKey ? (
                    <EyeSlashIcon className="h-4 w-4" />
                  ) : (
                    <EyeIcon className="h-4 w-4" />
                  )}
                </button>
              </div>
              <p className="text-[11px] text-gray-500 mt-1">
                Server Key tidak pernah ditampilkan kembali dalam bentuk teks biasa setelah disimpan.
              </p>
            </div>

            {/* Metode Pembayaran yang Diizinkan */}
            <div className="pt-2 border-t border-gray-100 space-y-2.5">
              <div>
                <p className="text-xs font-bold text-gray-800">Metode Pembayaran Online yang Diizinkan</p>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Pilih metode pembayaran yang akan tersedia saat pelanggan membayar tagihan order (digunakan pada Fase C).
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {TENANT_MIDTRANS_PAYMENT_METHOD_OPTIONS.map((method) => {
                  const checked = allowedPaymentMethods.includes(method.code);
                  return (
                    <label
                      key={method.code}
                      className={`flex items-start gap-2.5 p-3 rounded-lg border text-xs transition-colors ${
                        formLocked ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                      } ${
                        checked
                          ? 'bg-pink-50/60 border-pink-300 text-gray-900'
                          : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={formLocked}
                        onChange={() => handleTogglePaymentMethod(method.code)}
                        className="mt-0.5 rounded border-gray-300 text-pink-600 focus:ring-pink-500"
                      />
                      <span className="min-w-0">
                        <span className="font-semibold block">{method.label}</span>
                        <span className="text-[11px] text-gray-500 leading-snug block mt-0.5">
                          {method.description}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-gray-200">
              <p className="text-[11px] text-gray-500">
                {savedConfig?.updatedAt
                  ? `Terakhir diperbarui: ${formatDateTimeId(savedConfig.updatedAt)}${
                      savedConfig.updatedByEmail ? ` oleh ${savedConfig.updatedByEmail}` : ''
                    }`
                  : 'Belum ada konfigurasi tersimpan.'}
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={formLocked || (!serverKeyInput.trim() && !savedConfig?.hasServerKey)}
                  onClick={() => void handleTestConnection()}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <KeyIcon className="h-4 w-4 text-gray-600" />
                  <span>{isTesting ? 'Menguji Koneksi...' : 'Test Koneksi Midtrans'}</span>
                </button>

                <button
                  type="submit"
                  disabled={formLocked || !masterKeyConfigured}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-5 py-2 rounded-lg bg-pink-600 text-white text-xs font-semibold hover:bg-pink-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  <span>{isSaving ? 'Menyimpan...' : 'Simpan Konfigurasi'}</span>
                </button>
              </div>
            </div>
          </form>

          {/* Info Fase B -> Fase C */}
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-3 text-xs text-indigo-900">
            <p className="font-semibold">Tahap Integrasi Pembayaran Pelanggan</p>
            <p className="mt-0.5 text-indigo-800">
              Tahap ini fokus pada penyimpanan kredensial terenkripsi dan verifikasi koneksi Midtrans toko Anda.
              Pembuatan link bayar pada pesanan pelanggan serta pembaruan status otomatis via webhook akan diaktifkan
              pada tahap berikutnya (Fase C).
            </p>
          </div>
        </>
      )}
    </div>
  );
};

export default OwnerMidtransSettingsPanel;
