import React, { useState, useEffect, useRef, useMemo } from 'react';
import { type BranchItem, type RecordActivityLogInput, type TenantInfo } from '../types';
import {
  ArrowUpTrayIcon,
  ArrowDownTrayIcon,
  ArrowPathIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
  ShieldCheckIcon,
  TableCellsIcon,
  TrashIcon,
} from './Icons';
import {
  computeBranchNotaPrefix,
  parseAndValidateBackupFile,
  executeBatchedBackupImport,
  exportTenantBackupToExcel,
  type ParsedBackupWorkbook,
  type TenantImportStatusResponse,
  type ImportExecutionProgress,
  type ExportBackupProgress,
  type RowIssue,
} from './backupImportUtils';

interface BackupImportPanelProps {
  tenantInfo: TenantInfo | null;
  storeName: string;
  activeBranch?: BranchItem | null;
  getAccessToken: () => Promise<string | null>;
  onImportCompleted: () => Promise<void> | void;
  onRecordActivityLog?: (input: RecordActivityLogInput) => void;
  isDemoMode?: boolean;
}

const LAYER_LABELS: Record<number, string> = {
  1: 'Master Data',
  2: 'SDM & Gaji',
  3: 'Orders & Piutang',
  4: 'Keuangan & Stok',
  5: 'Pengaturan',
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatElapsed(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${s}d` : `${s} detik`;
}

function downloadLogText(filename: string, issues: RowIssue[], headerLines: string[]) {
  const lines = [
    ...headerLines,
    '',
    '====================================================================',
    `TOTAL CATATAN: ${issues.length}`,
    '====================================================================',
    ...issues.map(
      (item, idx) =>
        `${idx + 1}. [${item.severity === 'error' ? 'KENDALA' : 'INFO'}] ${item.sheetName} | Baris ${item.rowNumber} -> ${item.message}`
    ),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const BackupImportPanel: React.FC<BackupImportPanelProps> = ({
  tenantInfo,
  storeName,
  activeBranch = null,
  getAccessToken,
  onImportCompleted,
  onRecordActivityLog,
  isDemoMode = false,
}) => {
  const [statusData, setStatusData] = useState<TenantImportStatusResponse | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusError, setStatusError] = useState<string>('');

  // Export Backup state
  const [exportProgress, setExportProgress] = useState<ExportBackupProgress | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);

  // Import / Restore state
  const [isParsing, setIsParsing] = useState(false);
  const [parseProgress, setParseProgress] = useState<{ label: string; percent: number }>({
    label: '',
    percent: 0,
  });
  const [parseError, setParseError] = useState<string>('');
  const [parsed, setParsed] = useState<ParsedBackupWorkbook | null>(null);

  const [cleanReplace, setCleanReplace] = useState(false);
  const [confirmReady, setConfirmReady] = useState(false);
  const [showLegacyProfiles, setShowLegacyProfiles] = useState(false);
  const [layerFilter, setLayerFilter] = useState<number | 'all'>('all');

  const [execution, setExecution] = useState<ImportExecutionProgress | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [refreshingApp, setRefreshingApp] = useState(false);

  // Standalone Full Reset state (in-frame)
  const [showResetForm, setShowResetForm] = useState(false);
  const [resetConfirmInput, setResetConfirmInput] = useState('');
  const [isResettingStore, setIsResettingStore] = useState(false);
  const [resetFeedback, setResetFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const importAbortRef = useRef<AbortController | null>(null);

  const isExporting =
    exportProgress?.phase === 'exporting' || exportProgress?.phase === 'building';
  const isImporting =
    execution?.phase === 'resetting' || execution?.phase === 'importing';
  const isBusy = isExporting || isImporting || isParsing || isResettingStore;

  const activeStoreTitle = (storeName || statusData?.tenantName || tenantInfo?.name || 'Toko Anda').trim();
  const targetBranchId = activeBranch?.id || statusData?.targetBranchId || statusData?.defaultBranchId || null;
  const activeBranchTitle = (
    activeBranch?.name ||
    statusData?.targetBranchName ||
    statusData?.defaultBranchName ||
    'Cabang Pusat'
  ).trim();
  const resetConfirmTarget = activeBranch ? activeBranchTitle : activeStoreTitle;
  const isResetConfirmMatch =
    resetConfirmInput.trim() === resetConfirmTarget && resetConfirmTarget.length > 0;
  const targetBranchFallbackPrefix = useMemo(() => {
    if (activeBranch) {
      return computeBranchNotaPrefix({
        isDefault: activeBranch.isDefault,
        code: activeBranch.code,
      });
    }
    if (statusData) {
      return computeBranchNotaPrefix({
        isDefault: statusData.isDefaultBranch ?? true,
        code: statusData.targetBranchCode ?? null,
      });
    }
    return 'INV-';
  }, [activeBranch, statusData]);

  const loadTenantStatus = async () => {
    if (isDemoMode) return;
    setStatusLoading(true);
    setStatusError('');
    try {
      const token = await getAccessToken();
      if (!token) {
        setStatusError('Sesi login tidak ditemukan. Silakan muat ulang halaman.');
        return;
      }
      const query = activeBranch?.id ? `?branchId=${encodeURIComponent(activeBranch.id)}` : '';
      const res = await fetch(`/api/tenant/import-backup/status${query}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatusError(json?.error || 'Gagal memeriksa ringkasan data cabang saat ini.');
        return;
      }
      setStatusData(json as TenantImportStatusResponse);
    } catch (err: unknown) {
      setStatusError(err instanceof Error ? err.message : 'Gagal terhubung ke layanan toko.');
    } finally {
      setStatusLoading(false);
    }
  };

  useEffect(() => {
    if (isDemoMode) return;
    setParsed(null);
    setExecution(null);
    setConfirmReady(false);
    setShowResetForm(false);
    setResetConfirmInput('');
    setResetFeedback(null);
    void loadTenantStatus();
  }, [isDemoMode, activeBranch?.id]);

  useEffect(() => {
    if (!isImporting || !execution?.startedAtMs) return;
    const timer = setInterval(() => {
      setElapsedMs(Date.now() - execution.startedAtMs);
    }, 500);
    return () => clearInterval(timer);
  }, [isImporting, execution?.startedAtMs]);

  const handleStartExport = async () => {
    if (isBusy) return;
    const controller = new AbortController();
    exportAbortRef.current = controller;
    try {
      const result = await exportTenantBackupToExcel({
        storeName: activeStoreTitle,
        branchId: targetBranchId,
        branchName: activeBranchTitle,
        getAccessToken,
        signal: controller.signal,
        onProgress: (prog) => setExportProgress(prog),
      });
      if (result.phase === 'completed') {
        onRecordActivityLog?.({
          category: 'system',
          action: 'backup_exported',
          entityType: 'backup',
          entityId: targetBranchId || activeBranchTitle || 'branch',
          entityLabel: result.fileName || activeBranchTitle,
          summary: `Mengunduh file cadangan cabang ${activeBranchTitle} (${result.totalRowsExported.toLocaleString('id-ID')} baris${result.fileName ? `, ${result.fileName}` : ''})`,
          afterData: {
            branchId: targetBranchId || null,
            branchName: activeBranchTitle,
            fileName: result.fileName || null,
            totalRowsExported: result.totalRowsExported,
            totalSections: result.totalSections,
          },
        });
      }
    } finally {
      exportAbortRef.current = null;
    }
  };

  const handleCancelExport = () => {
    exportAbortRef.current?.abort();
  };

  const handleConfirmFullReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isResetConfirmMatch || isBusy) return;

    setIsResettingStore(true);
    setResetFeedback(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        setResetFeedback({
          type: 'error',
          text: 'Sesi login berakhir. Silakan muat ulang halaman dan masuk kembali.',
        });
        return;
      }

      const res = await fetch('/api/tenant/import-backup/reset', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          confirmReset: true,
          mode: 'standalone_reset',
          confirmStoreName: resetConfirmInput.trim(),
          ...(targetBranchId ? { branchId: targetBranchId } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setResetFeedback({
          type: 'error',
          text: json?.error || 'Gagal mereset data cabang. Silakan coba kembali.',
        });
        return;
      }

      setShowResetForm(false);
      setResetConfirmInput('');
      setParsed(null);
      setExecution(null);
      setConfirmReady(false);
      if (fileInputRef.current) fileInputRef.current.value = '';

      setResetFeedback({
        type: 'success',
        text: `Seluruh data operasional cabang "${activeBranchTitle}" berhasil dihapus permanen hingga bersih. Cabang lain, profil toko, akun tim, dan paket langganan Anda tetap aman.`,
      });

      const clearedTablesCount = Array.isArray(json?.clearedTables) ? json.clearedTables.length : 0;
      onRecordActivityLog?.({
        category: 'system',
        action: 'branch_data_reset',
        entityType: 'branch',
        entityId: targetBranchId || activeBranchTitle || 'branch',
        entityLabel: activeBranchTitle,
        summary: `Mereset seluruh data operasional cabang ${activeBranchTitle} (${clearedTablesCount} tabel dibersihkan)`,
        afterData: {
          branchId: targetBranchId || null,
          branchName: activeBranchTitle,
          mode: 'standalone_reset',
          clearedTablesCount,
        },
      });

      setRefreshingApp(true);
      try {
        await Promise.all([onImportCompleted(), loadTenantStatus()]);
      } finally {
        setRefreshingApp(false);
      }
    } catch (err: unknown) {
      setResetFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Terjadi kendala koneksi saat mereset data toko.',
      });
    } finally {
      setIsResettingStore(false);
    }
  };

  const handleFileSelected = async (file: File | null) => {
    if (!file) return;
    setParseError('');
    setParsed(null);
    setExecution(null);
    setConfirmReady(false);

    if (!/\.(xlsx|xls)$/i.test(file.name)) {
      setParseError('Format file harus berupa Excel (.xlsx atau .xls).');
      return;
    }

    setIsParsing(true);
    setParseProgress({ label: 'Membaca file cadangan Excel...', percent: 2 });
    try {
      const result = await parseAndValidateBackupFile(
        file,
        (label, percent) => {
          setParseProgress({ label, percent });
        },
        { fallbackNotaPrefix: targetBranchFallbackPrefix }
      );
      setParsed(result);
    } catch {
      setParseError(
        'File Excel tidak dapat dibaca. Pastikan file cadangan utuh, tidak terkunci password, dan berformat .xlsx.'
      );
    } finally {
      setIsParsing(false);
    }
  };

  const handleStartImport = async () => {
    if (!parsed || isBusy) return;

    const controller = new AbortController();
    importAbortRef.current = controller;
    setElapsedMs(0);

    try {
      const finalState = await executeBatchedBackupImport({
        parsed,
        cleanReplace,
        existingStoreInfo: statusData?.existingStoreInfo || null,
        branchId: targetBranchId,
        fallbackNotaPrefix: targetBranchFallbackPrefix,
        getAccessToken,
        signal: controller.signal,
        onProgress: (prog) => {
          setExecution(prog);
        },
      });

      setElapsedMs(Date.now() - finalState.startedAtMs);

      if (finalState.phase === 'completed') {
        onRecordActivityLog?.({
          category: 'system',
          action: 'backup_restored',
          entityType: 'backup',
          entityId: targetBranchId || activeBranchTitle || 'branch',
          entityLabel: parsed.fileName,
          summary: `Memulihkan data cabang ${activeBranchTitle} dari ${parsed.fileName} (${cleanReplace ? 'Ganti Penuh' : 'Gabung'}, ${finalState.overallInsertedRows.toLocaleString('id-ID')} tersimpan${finalState.overallFailedRows > 0 ? `, ${finalState.overallFailedRows.toLocaleString('id-ID')} gagal` : ''})`,
          afterData: {
            branchId: targetBranchId || null,
            branchName: activeBranchTitle,
            fileName: parsed.fileName,
            mode: cleanReplace ? 'clean_replace' : 'merge',
            insertedRows: finalState.overallInsertedRows,
            failedRows: finalState.overallFailedRows,
            totalRows: finalState.overallTotalRows,
          },
        });
        setRefreshingApp(true);
        try {
          await Promise.all([onImportCompleted(), loadTenantStatus()]);
        } finally {
          setRefreshingApp(false);
        }
      }
    } finally {
      importAbortRef.current = null;
    }
  };

  const handleCancelImport = () => {
    importAbortRef.current?.abort();
  };

  const filteredSummaries = useMemo(() => {
    if (!parsed) return [];
    if (layerFilter === 'all') return parsed.tableSummaries;
    return parsed.tableSummaries.filter((s) => s.layer === layerFilter);
  }, [parsed, layerFilter]);

  const overallPercent = useMemo(() => {
    if (!execution || execution.overallTotalRows <= 0) return 0;
    return Math.min(100, Math.round((execution.overallProcessedRows / execution.overallTotalRows) * 100));
  }, [execution]);

  const combinedLogs = useMemo(() => {
    const list: RowIssue[] = [];
    if (parsed?.issues.length) list.push(...parsed.issues);
    if (execution?.logs.length) list.push(...execution.logs);
    return list;
  }, [parsed, execution]);

  if (isDemoMode) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-6 text-center space-y-2">
        <ExclamationTriangleIcon className="h-8 w-8 text-amber-500 mx-auto" />
        <h3 className="text-base font-bold text-amber-900">Backup &amp; Restore Server Hanya Aktif di Akun Trial Resmi / Berbayar</h3>
        <p className="text-sm text-amber-800 max-w-lg mx-auto">
          Pada mode Uji Cepat Demo 1 Jam, seluruh data berjalan lokal di browser dan akan terhapus otomatis saat waktu 1 jam berakhir.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Ringkasan Toko */}
      <div className="bg-gradient-to-r from-slate-900 to-slate-800 text-white rounded-xl p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-pink-300 uppercase tracking-wider">
              <ShieldCheckIcon className="h-4 w-4" />
              Keamanan &amp; Pengelolaan Data Toko
            </div>
            <h3 className="text-xl font-bold">Backup &amp; Restore Data</h3>
            <p className="text-sm text-slate-300 max-w-2xl">
              Unduh salinan lengkap seluruh data toko Anda ke file Excel (.xlsx) sebagai cadangan rutin,
              atau pulihkan data dari file cadangan sebelumnya secara aman.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadTenantStatus()}
            disabled={statusLoading || isBusy}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-colors disabled:opacity-50"
          >
            <ArrowPathIcon className={`h-4 w-4 ${statusLoading ? 'animate-spin' : ''}`} />
            Segarkan Ringkasan
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-5 pt-4 border-t border-white/10 text-xs">
          <div className="bg-white/5 rounded-lg p-3">
            <p className="text-slate-400">Nama Toko Aktif</p>
            <p className="font-bold text-sm text-white mt-0.5 truncate">{activeStoreTitle}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Identitas brand &amp; logo global tetap terlindungi
            </p>
          </div>
          <div className="bg-pink-500/20 border border-pink-400/30 rounded-lg p-3">
            <p className="text-pink-200">Target Cabang Aktif</p>
            <p className="font-bold text-sm text-white mt-0.5 truncate">
              {activeBranchTitle}
            </p>
            <p className="text-[11px] text-pink-100/80 mt-0.5">
              Backup, restore &amp; reset hanya memproses cabang ini — cabang lain tetap aman
            </p>
          </div>
          <div className="bg-white/5 rounded-lg p-3">
            <p className="text-slate-400">Data Operasional Cabang Ini</p>
            <p className="font-bold text-sm text-white mt-0.5">
              {statusLoading
                ? 'Memeriksa...'
                : `${(statusData?.totalExistingKeyRows ?? 0).toLocaleString('id-ID')} data tercatat`}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {statusData && statusData.totalExistingKeyRows > 0
                ? `Order: ${(statusData.existingCounts.orders || 0).toLocaleString('id-ID')} · Pelanggan: ${(statusData.existingCounts.customers || 0).toLocaleString('id-ID')} · Produk: ${(statusData.existingCounts.products || 0).toLocaleString('id-ID')}`
                : 'Belum ada data operasional pada cabang ini'}
            </p>
          </div>
        </div>
      </div>

      {statusError && (
        <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700 flex items-start gap-2">
          <ExclamationTriangleIcon className="h-5 w-5 shrink-0 mt-0.5" />
          <div>{statusError}</div>
        </div>
      )}

      {/* Bagian 1: Export / Unduh Backup Lengkap */}
      <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h4 className="font-bold text-gray-900 text-base flex items-center gap-2">
              <ArrowDownTrayIcon className="h-5 w-5 text-emerald-600" />
              Unduh Cadangan Data Lengkap (Export Excel)
            </h4>
            <p className="text-xs text-gray-600 leading-relaxed">
              Simpan salinan lengkap data toko Anda—mencakup katalog produk, pelanggan, transaksi penjualan,
              piutang, stok bahan, pembelian, data karyawan, penggajian, laporan keuangan, hingga pengaturan
              toko—ke dalam satu file Excel (.xlsx). Sangat disarankan mengunduh cadangan secara berkala
              atau sebelum melakukan pemulihan data.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleStartExport()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
            >
              <ArrowDownTrayIcon className="h-4 w-4" />
              {isExporting ? 'Menyiapkan Backup...' : 'Unduh Backup Lengkap (.xlsx)'}
            </button>
            {isExporting && (
              <button
                type="button"
                onClick={handleCancelExport}
                className="px-3.5 py-2.5 rounded-lg border border-red-300 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100"
              >
                Batalkan
              </button>
            )}
          </div>
        </div>

        {exportProgress && (
          <div className="space-y-2 pt-3 border-t border-gray-100">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-gray-700">{exportProgress.currentSectionLabel}</span>
              <span className="font-mono text-gray-600">
                {exportProgress.completedSections}/{exportProgress.totalSections} bagian ·{' '}
                {exportProgress.totalRowsExported.toLocaleString('id-ID')} data ({exportProgress.percent}%)
              </span>
            </div>
            <div className="w-full h-2.5 bg-gray-100 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  exportProgress.phase === 'error'
                    ? 'bg-red-500'
                    : exportProgress.phase === 'cancelled'
                    ? 'bg-amber-500'
                    : 'bg-emerald-600'
                }`}
                style={{ width: `${exportProgress.percent}%` }}
              />
            </div>

            {exportProgress.phase === 'completed' && exportProgress.fileName && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
                <CheckCircleIcon className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>
                  File cadangan <strong>{exportProgress.fileName}</strong> berhasil diunduh (
                  {exportProgress.totalRowsExported.toLocaleString('id-ID')} data). Simpan file ini di tempat
                  yang aman.
                </span>
              </div>
            )}

            {exportProgress.phase === 'error' && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {exportProgress.errorMessage || 'Gagal membuat file cadangan. Silakan coba kembali.'}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Peringatan bila toko sudah terisi data */}
      {statusData && statusData.totalExistingKeyRows > 0 && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900 flex items-start gap-3">
          <ExclamationTriangleIcon className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">
              Toko Anda saat ini sudah memiliki {statusData.totalExistingKeyRows.toLocaleString('id-ID')} data operasional.
            </p>
            <p className="text-xs text-amber-800 leading-relaxed">
              Sebelum memulihkan data dari file cadangan, sebaiknya unduh cadangan data terbaru terlebih dahulu
              menggunakan tombol di atas. Jika ingin mengganti seluruh data saat ini agar tidak ada data ganda,
              aktifkan pilihan <strong>&ldquo;Ganti seluruh data operasional toko saat ini&rdquo;</strong> pada langkah konfirmasi.
            </p>
          </div>
        </div>
      )}

      {/* Bagian 2: Unggah File Cadangan & Pemeriksaan Awal */}
      <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="font-bold text-gray-900 text-base flex items-center gap-2">
              <ArrowUpTrayIcon className="h-5 w-5 text-pink-600" />
              Pulihkan / Impor Data dari Excel (.xlsx)
            </h4>
            <p className="text-xs text-gray-600 mt-0.5">
              Unggah file cadangan Excel Anda untuk diperiksa terlebih dahulu. Belum ada perubahan data pada toko
              Anda sampai Anda menekan tombol mulai pemulihan.
            </p>
          </div>
          {parsed && !isBusy && (
            <button
              type="button"
              onClick={() => {
                setParsed(null);
                setExecution(null);
                setParseError('');
                setConfirmReady(false);
                if (fileInputRef.current) fileInputRef.current.value = '';
              }}
              className="text-xs font-semibold text-gray-600 hover:text-pink-600 underline"
            >
              Pilih File Lain
            </button>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls"
          disabled={isBusy}
          onChange={(e) => void handleFileSelected(e.target.files?.[0] || null)}
          className="hidden"
        />

        <div
          onClick={() => {
            if (!isBusy) fileInputRef.current?.click();
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (isBusy) return;
            const dropped = e.dataTransfer.files?.[0] || null;
            void handleFileSelected(dropped);
          }}
          className={`border-2 border-dashed rounded-xl p-6 text-center transition-colors ${
            isBusy
              ? 'border-gray-200 bg-gray-50 cursor-not-allowed opacity-70'
              : 'border-pink-300 bg-pink-50/30 hover:bg-pink-50/70 cursor-pointer'
          }`}
        >
          <ArrowUpTrayIcon className="h-9 w-9 text-pink-600 mx-auto mb-2" />
          <p className="text-sm font-semibold text-gray-800">
            {parsed
              ? `File terpilih: ${parsed.fileName} (${formatBytes(parsed.fileSizeBytes)})`
              : 'Klik untuk memilih atau tarik file cadangan Excel (.xlsx) ke sini'}
          </p>
          <p className="text-xs text-gray-500 mt-1">
            Mendukung file hasil unduhan cadangan aplikasi maupun file cadangan lengkap dari versi sebelumnya.
          </p>
        </div>

        {isParsing && (
          <div className="space-y-2 pt-1">
            <div className="flex justify-between text-xs font-medium text-gray-700">
              <span>{parseProgress.label || 'Memeriksa isi file cadangan...'}</span>
              <span>{parseProgress.percent}%</span>
            </div>
            <div className="w-full h-2.5 bg-gray-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-pink-600 transition-all duration-200"
                style={{ width: `${parseProgress.percent}%` }}
              />
            </div>
          </div>
        )}

        {parseError && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            {parseError}
          </div>
        )}
      </div>

      {/* Hasil Pemeriksaan File Cadangan */}
      {parsed && (
        <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
            <div>
              <h4 className="font-bold text-gray-900 text-base flex items-center gap-2">
                <TableCellsIcon className="h-5 w-5 text-pink-600" />
                Hasil Pemeriksaan File Cadangan
              </h4>
              <p className="text-xs text-gray-500 mt-0.5">
                Pemeriksaan selesai dilakukan · Data toko Anda belum diubah.
              </p>
            </div>
            {parsed.issues.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  downloadLogText(
                    `Catatan_Pemeriksaan_${parsed.fileName.replace(/\.xlsx?$/i, '')}.txt`,
                    parsed.issues,
                    [
                      `File Cadangan: ${parsed.fileName}`,
                      `Total Data Terbaca: ${parsed.totalRawRows}`,
                      `Siap Dipulihkan: ${parsed.totalValidRows}`,
                      `Perlu Diperiksa: ${parsed.totalErrorRows}`,
                    ]
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50"
              >
                <ArrowDownTrayIcon className="h-4 w-4" />
                Unduh Catatan (.txt)
              </button>
            )}
          </div>

          {/* Ringkasan Angka */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
              <p className="text-xs text-slate-500">Total Data Terbaca</p>
              <p className="text-xl font-bold text-slate-900 mt-0.5">
                {parsed.totalRawRows.toLocaleString('id-ID')}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Dari {parsed.totalSheetsInFile} lembar data cadangan
              </p>
            </div>
            <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200">
              <p className="text-xs text-emerald-700">Siap Dipulihkan</p>
              <p className="text-xl font-bold text-emerald-800 mt-0.5">
                {parsed.totalValidRows.toLocaleString('id-ID')}
              </p>
              <p className="text-[11px] text-emerald-700 mt-0.5">
                Format lengkap &amp; sesuai
              </p>
            </div>
            <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200">
              <p className="text-xs text-amber-700">Dilewati Otomatis</p>
              <p className="text-xl font-bold text-amber-900 mt-0.5">
                {parsed.totalSkippedRows.toLocaleString('id-ID')}
              </p>
              <p className="text-[11px] text-amber-800 mt-0.5">
                Profil lama &amp; arsip pengaturan usang
              </p>
            </div>
            <div
              className={`p-3.5 rounded-lg border ${
                parsed.totalErrorRows > 0
                  ? 'bg-red-50 border-red-200'
                  : 'bg-gray-50 border-gray-200'
              }`}
            >
              <p className={`text-xs ${parsed.totalErrorRows > 0 ? 'text-red-700' : 'text-gray-500'}`}>
                Perlu Diperiksa
              </p>
              <p
                className={`text-xl font-bold mt-0.5 ${
                  parsed.totalErrorRows > 0 ? 'text-red-700' : 'text-gray-800'
                }`}
              >
                {parsed.totalErrorRows.toLocaleString('id-ID')}
              </p>
              <p className="text-[11px] text-gray-500 mt-0.5">
                {parsed.totalErrorRows === 0 ? 'Tidak ditemukan kendala data' : 'Lihat detail catatan di bawah'}
              </p>
            </div>
          </div>

          {/* Info Penyesuaian Otomatis (Bahasa Bisnis) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-lg bg-blue-50/70 border border-blue-200 text-blue-900 space-y-1.5">
              <p className="font-bold">Penyesuaian Otomatis untuk Toko Anda:</p>
              <ul className="list-disc pl-4 space-y-1">
                <li>
                  Seluruh keterkaitan data (produk, kategori, transaksi, piutang, stok, pembelian, SDM, hingga laporan keuangan) akan disinkronkan secara otomatis.
                </li>
                {parsed.maxDetectedInvoiceNumber > 0 && (
                  <li>
                    Nomor urut nota baru akan melanjutkan otomatis mulai dari nomor{' '}
                    <strong>{(parsed.maxDetectedInvoiceNumber + 1).toLocaleString('id-ID')}</strong> agar tidak bentrok dengan riwayat transaksi.
                  </li>
                )}
              </ul>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 space-y-1.5">
              <p className="font-bold">Perlindungan Akun &amp; Pengaturan:</p>
              <ul className="list-disc pl-4 space-y-1">
                <li>
                  <strong>{parsed.activeSettingsKeysFound.length} pengaturan toko aktif</strong> siap dipulihkan dengan aman.
                </li>
                <li>
                  Akun login tim Anda saat ini tetap aman dan tidak ditimpa.{' '}
                  {parsed.legacyProfiles.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowLegacyProfiles((v) => !v)}
                      className="text-pink-600 font-semibold underline ml-1"
                    >
                      {showLegacyProfiles
                        ? 'Sembunyikan daftar pengguna lama'
                        : `Lihat ${parsed.legacyProfiles.length} nama pengguna lama`}
                    </button>
                  )}
                </li>
              </ul>
            </div>
          </div>

          {/* Referensi Daftar Pengguna Lama */}
          {showLegacyProfiles && parsed.legacyProfiles.length > 0 && (
            <div className="border border-amber-200 bg-amber-50/40 rounded-lg p-4 space-y-2">
              <p className="text-xs font-bold text-amber-900">
                Daftar Referensi Pengguna pada File Cadangan (tambahkan ulang akun tim yang masih aktif melalui tab Manajemen Tim &amp; Akses):
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {parsed.legacyProfiles.map((p) => (
                  <div
                    key={`${p.rowNumber}-${p.name}`}
                    className="bg-white border border-amber-200 rounded px-3 py-2 text-xs flex items-center justify-between gap-2"
                  >
                    <span className="font-semibold text-gray-800 truncate">{p.name}</span>
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-gray-100 text-gray-700 shrink-0">
                      {p.level}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Filter Kelompok Data */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setLayerFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                layerFilter === 'all'
                  ? 'bg-pink-600 text-white border-pink-600'
                  : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
              }`}
            >
              Semua Bagian
            </button>
            {[1, 2, 3, 4, 5].map((layer) => (
              <button
                key={layer}
                type="button"
                onClick={() => setLayerFilter(layer)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  layerFilter === layer
                    ? 'bg-pink-600 text-white border-pink-600'
                    : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                }`}
              >
                {LAYER_LABELS[layer]}
              </button>
            ))}
          </div>

          {/* Tabel Rincian Bagian Data */}
          <div className="overflow-x-auto border border-gray-200 rounded-lg">
            <table className="min-w-full text-xs">
              <thead className="bg-gray-50 text-gray-600 uppercase text-[11px]">
                <tr>
                  <th className="py-2.5 px-3 text-left">Kelompok</th>
                  <th className="py-2.5 px-3 text-left">Jenis Data</th>
                  <th className="py-2.5 px-3 text-right">Jumlah Data</th>
                  <th className="py-2.5 px-3 text-right">Kendala</th>
                  <th className="py-2.5 px-3 text-left">Status</th>
                  <th className="py-2.5 px-3 text-left">Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 bg-white">
                {filteredSummaries.map((item) => {
                  const execRow = execution?.tables[item.table];
                  return (
                    <tr key={item.table} className="hover:bg-gray-50/70">
                      <td className="py-2.5 px-3 whitespace-nowrap font-semibold text-gray-500">
                        {LAYER_LABELS[item.layer]}
                      </td>
                      <td className="py-2.5 px-3">
                        <p className="font-semibold text-gray-900">{item.displayName}</p>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-gray-800">
                        {item.validRowCount.toLocaleString('id-ID')}
                        {execRow && execRow.status !== 'pending' && execRow.status !== 'skipped' && (
                          <div className="text-[10px] text-emerald-700">
                            tersimpan: {execRow.insertedRows.toLocaleString('id-ID')}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        <span
                          className={
                            item.errorRowCount + (execRow?.failedRows || 0) > 0
                              ? 'text-red-600 font-bold'
                              : 'text-gray-400'
                          }
                        >
                          {(item.errorRowCount + (execRow?.failedRows || 0)).toLocaleString('id-ID')}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {execRow ? (
                          execRow.status === 'running' ? (
                            <span className="text-blue-700 font-semibold">Sedang memproses...</span>
                          ) : execRow.status === 'done' ? (
                            <span className="text-emerald-700 font-semibold">Selesai</span>
                          ) : execRow.status === 'error' ? (
                            <span className="text-red-700 font-semibold">
                              Sebagian gagal ({execRow.failedRows})
                            </span>
                          ) : execRow.status === 'skipped' ? (
                            <span className="text-gray-500">Dilewati</span>
                          ) : (
                            <span className="text-gray-500">Menunggu</span>
                          )
                        ) : item.status === 'ready' ? (
                          <span className="text-emerald-700 font-semibold">Siap Dipulihkan</span>
                        ) : item.status === 'empty' ? (
                          <span className="text-gray-500">Kosong</span>
                        ) : item.status === 'skipped' ? (
                          <span className="text-amber-700 font-semibold">Dikelola Terpisah</span>
                        ) : item.status === 'missing' ? (
                          <span className="text-gray-400">Tidak tersedia</span>
                        ) : (
                          <span className="text-red-700 font-semibold">Perlu diperiksa</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-[11px] text-gray-600 max-w-sm">
                        {item.warnings.length > 0
                          ? item.warnings.join(' ')
                          : item.status === 'empty'
                          ? 'Tidak ada data pada bagian ini'
                          : 'Siap dipulihkan secara otomatis'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Bagian 3: Konfirmasi & Mulai Pemulihan */}
      {parsed && (
        <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
          <h4 className="font-bold text-gray-900 text-base">Konfirmasi Pemulihan Data</h4>

          <div className="space-y-3 bg-gray-50 border border-gray-200 rounded-lg p-4">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={cleanReplace}
                disabled={isBusy}
                onChange={(e) => setCleanReplace(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded text-pink-600 focus:ring-pink-500"
              />
              <span className="text-xs text-gray-800">
                <strong className="text-red-700">
                  Ganti seluruh data operasional cabang &ldquo;{activeBranchTitle}&rdquo; dengan isi file cadangan
                </strong>
                <br />
                <span className="text-gray-600">
                  Hanya menghapus data produk, pelanggan, transaksi, piutang, stok, SDM, dan laporan keuangan milik
                  cabang <strong>{activeBranchTitle}</strong> agar tidak terjadi data ganda. Cabang lain, akun login
                  tim, nama/logo toko, warna tema, dan paket langganan tidak dihapus.
                  <span className="block mt-1 text-amber-800 font-medium">
                    Info Online Store: reset cabang target ikut mereset kurasi produk Online Store (disarankan backup Online Store JSON terlebih dahulu).
                  </span>
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer pt-2 border-t border-gray-200">
              <input
                type="checkbox"
                checked={confirmReady}
                disabled={isBusy}
                onChange={(e) => setConfirmReady(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded text-pink-600 focus:ring-pink-500"
              />
              <span className="text-xs text-gray-800">
                Saya telah memeriksa ringkasan di atas dan siap memulihkan{' '}
                <strong>{parsed.totalValidRows.toLocaleString('id-ID')} data</strong> ke cabang{' '}
                <strong>{activeBranchTitle}</strong> ({activeStoreTitle}).
              </span>
            </label>
          </div>

          <p className="text-[11px] text-slate-600">
            Proteksi lintas cabang aktif: nomor nota/ID transaksi yang sudah digunakan cabang lain diblokir otomatis tanpa menimpa data cabang tersebut, dan seluruh relasi data lama tetap utuh.
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={!confirmReady || isBusy || parsed.totalValidRows === 0}
              onClick={() => void handleStartImport()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-pink-600 text-white text-sm font-bold hover:bg-pink-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <ArrowUpTrayIcon className="h-4 w-4" />
              {isImporting
                ? 'Sedang Memulihkan Data...'
                : `Mulai Pulihkan Data (${parsed.totalValidRows.toLocaleString('id-ID')} Data)`}
            </button>

            {isImporting && (
              <button
                type="button"
                onClick={handleCancelImport}
                className="px-4 py-2.5 rounded-lg border border-red-300 bg-red-50 text-red-700 text-sm font-semibold hover:bg-red-100"
              >
                Hentikan Proses
              </button>
            )}

            {combinedLogs.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  downloadLogText(
                    `Catatan_Pemulihan_${new Date().toISOString().slice(0, 10)}.txt`,
                    combinedLogs,
                    [
                      `Toko: ${activeStoreTitle}`,
                      `File Cadangan: ${parsed.fileName}`,
                      `Berhasil Tersimpan: ${execution?.overallInsertedRows ?? 0}`,
                      `Kendala: ${execution?.overallFailedRows ?? parsed.totalErrorRows}`,
                    ]
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50"
              >
                <ArrowDownTrayIcon className="h-4 w-4" />
                Unduh Catatan ({combinedLogs.length})
              </button>
            )}
          </div>

          {/* Progres Pemulihan */}
          {execution && (
            <div className="space-y-3 pt-2 border-t border-gray-100">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-bold text-gray-800">{execution.currentLayerLabel}</span>
                  {execution.currentTableLabel && (
                    <span className="text-gray-500 ml-2">· {execution.currentTableLabel}</span>
                  )}
                </div>
                <div className="font-mono text-gray-700">
                  {execution.overallProcessedRows.toLocaleString('id-ID')} /{' '}
                  {execution.overallTotalRows.toLocaleString('id-ID')} data ({overallPercent}%) ·{' '}
                  {formatElapsed(elapsedMs)}
                </div>
              </div>

              <div className="w-full h-3 bg-gray-100 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    execution.phase === 'error'
                      ? 'bg-red-500'
                      : execution.phase === 'cancelled'
                      ? 'bg-amber-500'
                      : execution.phase === 'completed'
                      ? 'bg-emerald-600'
                      : 'bg-pink-600'
                  }`}
                  style={{ width: `${overallPercent}%` }}
                />
              </div>

              {execution.phase === 'completed' && (
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-start gap-3">
                  <CheckCircleIcon className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="text-xs space-y-1">
                    <p className="font-bold text-sm">
                      Pemulihan Data Selesai dalam {formatElapsed(elapsedMs)}!
                    </p>
                    <p>
                      Berhasil tersimpan:{' '}
                      <strong>{execution.overallInsertedRows.toLocaleString('id-ID')} data</strong>
                      {execution.overallFailedRows > 0
                        ? ` · ${execution.overallFailedRows.toLocaleString('id-ID')} data tidak dapat diproses (lihat catatan di bawah).`
                        : ' · Seluruh data berhasil dipulihkan tanpa kendala.'}
                    </p>
                    {refreshingApp && (
                      <p className="text-emerald-700 font-medium">
                        Memperbarui tampilan data toko Anda...
                      </p>
                    )}
                  </div>
                </div>
              )}

              {execution.phase === 'cancelled' && (
                <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  Proses pemulihan dihentikan setelah memproses{' '}
                  <strong>{execution.overallProcessedRows.toLocaleString('id-ID')} data</strong>.
                </div>
              )}
            </div>
          )}

          {/* Catatan Kendala / Peringatan */}
          {combinedLogs.length > 0 && (
            <div className="border border-gray-200 rounded-lg overflow-hidden">
              <div className="bg-gray-50 px-3.5 py-2 border-b border-gray-200 flex items-center justify-between text-xs font-semibold text-gray-700">
                <span>Catatan Proses ({combinedLogs.length})</span>
                {combinedLogs.length > 100 && (
                  <span className="text-[11px] font-normal text-gray-500">
                    Menampilkan 100 catatan pertama — gunakan tombol Unduh Catatan untuk daftar lengkap
                  </span>
                )}
              </div>
              <div className="max-h-64 overflow-y-auto divide-y divide-gray-100 text-xs">
                {combinedLogs.slice(0, 100).map((log, i) => (
                  <div
                    key={`${log.table}-${log.rowNumber}-${i}`}
                    className={`px-3.5 py-2 flex items-start gap-2 ${
                      log.severity === 'error' ? 'bg-red-50/60 text-red-800' : 'bg-amber-50/40 text-amber-900'
                    }`}
                  >
                    <span className="font-bold shrink-0">
                      {log.severity === 'error' ? 'Kendala' : 'Info'}
                    </span>
                    <span className="shrink-0 text-gray-600">
                      {log.sheetName} (Baris {log.rowNumber})
                    </span>
                    <span className="break-words">{log.message}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bagian 4: Zona Berbahaya — Reset Seluruh Data Cabang Aktif (In-Frame) */}
      <div className="bg-white border border-red-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h4 className="font-bold text-red-700 text-base flex items-center gap-2">
              <TrashIcon className="h-5 w-5 text-red-600" />
              Reset Seluruh Data Cabang ({activeBranchTitle})
            </h4>
            <p className="text-xs text-gray-600 leading-relaxed">
              Kosongkan seluruh data operasional khusus cabang <strong>{activeBranchTitle}</strong> (produk, pelanggan,
              transaksi, piutang, stok, pembelian, SDM, dan keuangan) agar bersih seperti awal. Cabang lain, profil
              toko, akun tim, warna tema, dan paket langganan tidak akan dihapus.
            </p>
            <p className="text-[11px] text-amber-800 font-medium">
              Info Online Store: reset cabang target ikut mereset kurasi produk Online Store (disarankan backup Online Store JSON terlebih dahulu).
            </p>
          </div>
          {!showResetForm && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                setResetFeedback(null);
                setResetConfirmInput('');
                setShowResetForm(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-red-300 bg-red-50 text-red-700 text-sm font-bold hover:bg-red-600 hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
            >
              <TrashIcon className="h-4 w-4" />
              Reset Data Cabang
            </button>
          )}
        </div>

        {resetFeedback && (
          <div
            className={`p-3.5 rounded-lg border text-xs flex items-start gap-2.5 ${
              resetFeedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            {resetFeedback.type === 'success' ? (
              <CheckCircleIcon className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <ExclamationTriangleIcon className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
            )}
            <span>{resetFeedback.text}</span>
          </div>
        )}

        {showResetForm && (
          <form
            onSubmit={(e) => void handleConfirmFullReset(e)}
            className="rounded-xl border-2 border-red-300 bg-red-50/50 p-4 sm:p-5 space-y-4"
            autoComplete="off"
          >
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-red-100 text-red-700 shrink-0">
                <ExclamationTriangleIcon className="h-5 w-5" />
              </div>
              <div className="space-y-1.5 text-sm text-red-950">
                <p className="font-bold text-red-800">Konfirmasi Penghapusan Permanen Cabang</p>
                <p className="text-xs sm:text-sm leading-relaxed text-red-900">
                  Tindakan ini tidak dapat dibatalkan. Ini akan menghapus seluruh data operasional cabang{' '}
                  <strong className="font-bold underline">{activeBranchTitle}</strong> secara permanen (riwayat
                  transaksi, produk, pelanggan, stok, SDM, serta laporan keuangan cabang ini saja). Data cabang lain,
                  identitas toko, dan akun tim tetap aman. Pastikan Anda telah melakukan{' '}
                  <strong>Backup Data</strong> sebelum melanjutkan.
                </p>
              </div>
            </div>

            <div className="bg-white rounded-lg border border-red-200 p-4 space-y-3">
              <label htmlFor="reset-store-confirm-input" className="block text-xs sm:text-sm text-gray-800">
                Ketik <strong className="font-bold text-red-700 select-all">&ldquo;{resetConfirmTarget}&rdquo;</strong>{' '}
                untuk konfirmasi.
              </label>
              <input
                id="reset-store-confirm-input"
                type="text"
                value={resetConfirmInput}
                onChange={(e) => setResetConfirmInput(e.target.value)}
                placeholder="Masukkan nama cabang di atas"
                disabled={isResettingStore}
                autoComplete="off"
                spellCheck={false}
                className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 bg-white text-gray-900"
              />
              {resetConfirmInput.length > 0 && !isResetConfirmMatch && (
                <p className="text-[11px] text-red-600">
                  Karakter belum cocok dengan <strong>{resetConfirmTarget}</strong> (perhatikan huruf besar/kecil).
                </p>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 pt-1">
                <button
                  type="submit"
                  disabled={!isResetConfirmMatch || isBusy}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-red-600 text-white text-sm font-bold hover:bg-red-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <TrashIcon className="h-4 w-4" />
                  {isResettingStore
                    ? 'Menghapus Data Cabang...'
                    : `Saya mengerti, hapus seluruh data ${activeBranchTitle}`}
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleStartExport()}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 text-xs font-semibold hover:bg-emerald-100 disabled:opacity-50"
                >
                  <ArrowDownTrayIcon className="h-4 w-4" />
                  Backup Dulu
                </button>
                <button
                  type="button"
                  disabled={isResettingStore}
                  onClick={() => {
                    setShowResetForm(false);
                    setResetConfirmInput('');
                    setResetFeedback(null);
                  }}
                  className="px-4 py-2.5 rounded-lg border border-gray-300 bg-white text-gray-700 text-xs font-semibold hover:bg-gray-50 disabled:opacity-50"
                >
                  Batal
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

export default BackupImportPanel;
