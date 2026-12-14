import React, { useEffect, useMemo, useState } from 'react';
import {
  ClipboardIcon,
  CurrencyDollarIcon,
  ShoppingCartIcon,
} from './Icons';
import type {
  PriceAssistantAiReport,
  PriceAssistantCustomerIntelligence,
  PriceAssistantCustomerLevel,
  PriceAssistantCustomerMode,
  PriceAssistantDeterministicSummary,
  PriceAssistantQuotaSnapshot,
  PriceAssistantStatusResponse,
} from '../shared/priceAssistantTypes';
import {
  buildDeterministicWaMessage,
  formatIdr,
} from '../src/utils/priceAssistantCalc';

export interface PriceAssistantDecision {
  type: 'approved' | 'counter';
  finalPrice: number;
  minDpAmount: number;
}

interface SalesPriceAssistantPanelProps {
  isDemoMode: boolean;
  customerMode: PriceAssistantCustomerMode;
  customerDisplayName: string;
  customerLevel: PriceAssistantCustomerLevel;
  customerIntel: PriceAssistantCustomerIntelligence;
  isLoadingCustomerIntel: boolean;
  customerIntelError: string | null;
  onRefreshCustomerIntel?: () => void;
  summary: PriceAssistantDeterministicSummary;
  storeName: string;
  hasValidItems: boolean;
  statusInfo: PriceAssistantStatusResponse | null;
  isLoadingStatus: boolean;
  statusError: string | null;
  aiReport: PriceAssistantAiReport | null;
  aiMeta: {
    cached: boolean;
    generatedAt: string;
    quota?: PriceAssistantQuotaSnapshot;
  } | null;
  isAnalyzingAi: boolean;
  aiError: string | null;
  onRunAiAnalysis: (forceRefresh?: boolean) => void;
  decision: PriceAssistantDecision | null;
  onSetDecision: (decision: PriceAssistantDecision | null) => void;
  onProceedToOrder: (decision: PriceAssistantDecision) => void;
  priceAssistantTitle?: string;
  assistantDisplayName?: string;
}

export const SalesPriceAssistantPanel: React.FC<SalesPriceAssistantPanelProps> = ({
  isDemoMode,
  customerMode,
  customerDisplayName,
  customerLevel,
  customerIntel,
  isLoadingCustomerIntel,
  customerIntelError,
  onRefreshCustomerIntel,
  summary,
  storeName,
  hasValidItems,
  statusInfo,
  isLoadingStatus,
  statusError,
  aiReport,
  aiMeta,
  isAnalyzingAi,
  aiError,
  onRunAiAnalysis,
  decision,
  onSetDecision,
  onProceedToOrder,
  priceAssistantTitle = 'Nala Price Inteligent',
  assistantDisplayName = 'Nala Assistant AI',
}) => {
  const [waMode, setWaMode] = useState<'offer' | 'counter'>(
    summary.feasibility === 'RUGI' ? 'counter' : 'offer'
  );
  const [counterPriceInput, setCounterPriceInput] = useState<string>(
    String(summary.recommendedCounterPrice || 0)
  );
  const [customWaDraft, setCustomWaDraft] = useState<string | null>(null);
  const [copiedWa, setCopiedWa] = useState(false);

  // Sinkronkan rekomendasi harga banding & tab WA default saat hasil kalkulasi berubah
  useEffect(() => {
    setCounterPriceInput(String(summary.recommendedCounterPrice || 0));
    setCustomWaDraft(null);
    if (summary.feasibility === 'RUGI') {
      setWaMode('counter');
    }
  }, [
    summary.recommendedCounterPrice,
    summary.feasibility,
    summary.activePriceTotal,
    summary.masterTotal,
    customerDisplayName,
  ]);

  // Reset draft WA manual ketika laporan AI baru diterima
  useEffect(() => {
    setCustomWaDraft(null);
  }, [aiReport]);

  const parsedCounterPrice = useMemo(() => {
    const num = Number(String(counterPriceInput).replace(/[^\d]/g, ''));
    if (!Number.isFinite(num) || num <= 0) return summary.recommendedCounterPrice;
    return Math.round(num);
  }, [counterPriceInput, summary.recommendedCounterPrice]);

  const isCounterPriceSafe =
    summary.totalHpp <= 0
      ? parsedCounterPrice > 0
      : parsedCounterPrice >= summary.safeMinPrice;

  const isCounterPriceAboveHpp =
    summary.totalHpp <= 0 ? parsedCounterPrice > 0 : parsedCounterPrice >= summary.breakEvenTotal;

  const generatedWaText = useMemo(() => {
    if (aiReport) {
      if (waMode === 'counter') {
        if (parsedCounterPrice !== summary.recommendedCounterPrice && parsedCounterPrice > 0) {
          return buildDeterministicWaMessage({
            storeName,
            customerDisplayName,
            summary,
            mode: 'counter',
            customFinalPrice: parsedCounterPrice,
          });
        }
        return aiReport.waCounterOfferMessage;
      }
      return aiReport.waOfferMessage;
    }

    return buildDeterministicWaMessage({
      storeName,
      customerDisplayName,
      summary,
      mode: waMode,
      customFinalPrice: waMode === 'counter' ? parsedCounterPrice : summary.activePriceTotal,
    });
  }, [
    aiReport,
    waMode,
    parsedCounterPrice,
    summary,
    storeName,
    customerDisplayName,
  ]);

  const activeWaText = customWaDraft !== null ? customWaDraft : generatedWaText;

  const activeQuota = aiMeta?.quota || statusInfo?.quota || null;
  const canInvokeAi =
    !isDemoMode &&
    hasValidItems &&
    Boolean(statusInfo?.canUse) &&
    !isAnalyzingAi &&
    !isLoadingStatus;

  const handleCopyWa = async () => {
    const text = activeWaText.trim();
    if (!text) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const el = document.createElement('textarea');
        el.value = text;
        el.setAttribute('readonly', '');
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setCopiedWa(true);
      window.setTimeout(() => setCopiedWa(false), 2500);
    } catch {
      setCopiedWa(false);
    }
  };

  const handleApproveOffer = () => {
    if (!hasValidItems || !summary.canApproveAtActivePrice) return;
    setWaMode('offer');
    onSetDecision({
      type: 'approved',
      finalPrice: summary.activePriceTotal,
      minDpAmount: summary.minDpAmount,
    });
  };

  const handleApplyCounterOffer = () => {
    if (!hasValidItems || !isCounterPriceAboveHpp) return;
    const chosenPrice = Math.max(summary.safeMinPrice, parsedCounterPrice);
    setCounterPriceInput(String(chosenPrice));
    setWaMode('counter');
    setCustomWaDraft(null);
    onSetDecision({
      type: 'counter',
      finalPrice: chosenPrice,
      minDpAmount: summary.minDpAmount,
    });
  };

  const feasibilityStyles =
    summary.feasibility === 'RUGI'
      ? {
          wrap: 'bg-rose-50 border-rose-300 text-rose-900',
          badge: 'bg-rose-600 text-white',
          label: 'RUGI — DI BAWAH HPP',
        }
      : summary.feasibility === 'TIPIS'
      ? {
          wrap: 'bg-amber-50 border-amber-300 text-amber-900',
          badge: 'bg-amber-500 text-white',
          label: 'MARGIN TIPIS — SARAN BANDING',
        }
      : {
          wrap: 'bg-emerald-50 border-emerald-300 text-emerald-900',
          badge: 'bg-emerald-600 text-white',
          label: 'HARGA AMAN',
        };

  const paymentScoreBadgeClass =
    customerIntel.paymentScore === 'Risiko Tinggi'
      ? 'bg-rose-100 text-rose-800 border-rose-200'
      : customerIntel.paymentScore === 'Perlu Perhatian'
      ? 'bg-amber-100 text-amber-800 border-amber-200'
      : customerIntel.paymentScore === 'Pelanggan Baru'
      ? 'bg-indigo-100 text-indigo-800 border-indigo-200'
      : 'bg-emerald-100 text-emerald-800 border-emerald-200';

  return (
    <div className="flex flex-col space-y-4 text-sm">
      {/* HEADER */}
      <div className="border-b pb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="p-1.5 rounded-lg bg-indigo-100 text-indigo-700">
            <CurrencyDollarIcon className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-bold text-gray-900 leading-tight">
              {priceAssistantTitle}
            </h2>
            <p className="text-xs text-gray-500">
              {assistantDisplayName} • Customer Intel • Quotation WA
            </p>
          </div>
        </div>
        <span className="px-2.5 py-0.5 rounded-md text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
          {customerMode === 'registered' ? 'Pelanggan Terdaftar' : `Pelanggan Baru (${customerLevel})`}
        </span>
      </div>

      {/* ISOLASI MODE DEMO */}
      {isDemoMode && (
        <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
          <p className="font-semibold">Mode Demo Terisolasi</p>
          <p>
            Analisa {priceAssistantTitle} dan pembacaan server produksi dinonaktifkan pada Mode Demo agar kuota
            dan data produksi aman. Kalkulasi HPP, batas harga aman, batas DP minimal, dan template
            WA deterministik tetap berjalan lokal sebagai pratinjau.
          </p>
        </div>
      )}

      {/* STATUS AKSES / ENTITLEMENT LOCK */}
      {!isDemoMode && statusError && (
        <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
          {statusError}
        </div>
      )}

      {!isDemoMode && statusInfo && !statusInfo.canUse && (
        <div className="p-3 rounded-lg bg-slate-50 border border-slate-300 text-xs text-slate-700 space-y-1">
          <p className="font-semibold text-slate-900">Akses {priceAssistantTitle} Terkunci</p>
          <p>{statusInfo.lockMessage}</p>
        </div>
      )}

      {/* MODUL 1: AI CUSTOMER INTELLIGENCE */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
              1. Customer Intelligence
            </span>
            {customerMode === 'registered' && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
                {customerIntel.source === 'server_full' ? 'Riwayat Penuh Cabang' : 'Data Memori'}
              </span>
            )}
          </div>
          <span
            className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold shrink-0 ${paymentScoreBadgeClass}`}
          >
            {customerIntel.paymentScore}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold text-gray-900 truncate">{customerDisplayName}</p>
            <p className="text-xs text-gray-500">
              Level Harga: <span className="font-medium text-gray-700">{customerLevel}</span>
              {customerIntel.lastOrderDate ? ` • Order terakhir: ${customerIntel.lastOrderDate}` : ''}
            </p>
          </div>
          {customerMode === 'registered' && !isDemoMode && onRefreshCustomerIntel && (
            <button
              type="button"
              onClick={onRefreshCustomerIntel}
              disabled={isLoadingCustomerIntel}
              className="text-[11px] px-2 py-1 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-50 shrink-0"
            >
              {isLoadingCustomerIntel ? 'Memuat...' : 'Muat Ulang'}
            </button>
          )}
        </div>

        {customerIntelError && (
          <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1">
            {customerIntelError} (menampilkan ringkasan dari data memori aktif).
          </p>
        )}

        {customerMode === 'registered' ? (
          <>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="bg-white rounded-lg p-2 border border-slate-200">
                <p className="text-[11px] text-slate-500">Frekuensi Order</p>
                <p className="font-bold text-slate-900 tabular-nums">
                  {customerIntel.totalOrders}x{' '}
                  <span className="font-normal text-slate-500">
                    (90h: {customerIntel.ordersLast90Days}x)
                  </span>
                </p>
              </div>
              <div className="bg-white rounded-lg p-2 border border-slate-200">
                <p className="text-[11px] text-slate-500">Total / Rata-rata</p>
                <p className="font-bold text-slate-900 tabular-nums truncate">
                  {formatIdr(customerIntel.totalSpend)}
                </p>
                <p className="text-[10px] text-slate-500 tabular-nums">
                  Avg: {formatIdr(customerIntel.avgOrderValue)}
                </p>
              </div>
              <div className="bg-white rounded-lg p-2 border border-slate-200">
                <p className="text-[11px] text-slate-500">Piutang Aktif</p>
                <p
                  className={`font-bold tabular-nums ${
                    customerIntel.overdueReceivablesCount > 0
                      ? 'text-rose-700'
                      : customerIntel.unpaidReceivablesCount > 0
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {customerIntel.unpaidReceivablesCount > 0
                    ? `${customerIntel.unpaidReceivablesCount} nota (${formatIdr(
                        customerIntel.unpaidReceivablesTotal
                      )})`
                    : 'Nihil (Bersih)'}
                </p>
                {customerIntel.overdueReceivablesCount > 0 && (
                  <p className="text-[10px] font-semibold text-rose-600">
                    {customerIntel.overdueReceivablesCount} jatuh tempo:{' '}
                    {formatIdr(customerIntel.overdueReceivablesTotal)}
                  </p>
                )}
              </div>
              <div className="bg-white rounded-lg p-2 border border-slate-200">
                <p className="text-[11px] text-slate-500">Pola Bayar</p>
                <p className="font-bold text-slate-900 tabular-nums">
                  {customerIntel.onTimePaymentRatePct !== null
                    ? `${customerIntel.onTimePaymentRatePct}% tepat waktu`
                    : `${customerIntel.paidOrdersCount} nota lunas`}
                </p>
                {customerIntel.avgInitialDpPct !== null && (
                  <p className="text-[10px] text-slate-500">
                    Avg DP awal: {customerIntel.avgInitialDpPct}%
                  </p>
                )}
              </div>
            </div>

            {customerIntel.favoriteProducts.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                <span className="text-[11px] text-slate-500 mr-1">Favorit:</span>
                {customerIntel.favoriteProducts.map((fp) => (
                  <span
                    key={fp.name}
                    className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] text-slate-700"
                  >
                    {fp.name} ({fp.count}x)
                  </span>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="text-xs text-slate-600 bg-white rounded-lg p-2.5 border border-slate-200 space-y-1">
            {customerIntel.paymentNotes.map((note, idx) => (
              <p key={idx}>• {note}</p>
            ))}
          </div>
        )}
      </div>

      {/* MODUL 2: AI PRICE ASSISTANT (KALKULASI DETERMINISTIK) */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            2. Price Assistant (Deterministik)
          </span>
          {hasValidItems && (
            <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${feasibilityStyles.badge}`}>
              {feasibilityStyles.label}
            </span>
          )}
        </div>

        {!hasValidItems ? (
          <p className="text-xs text-gray-500 py-3 text-center bg-gray-50 rounded-lg border border-dashed">
            Pilih minimal 1 bahan di formulir kiri untuk menghitung HPP, margin, batas harga aman,
            dan batas DP minimal secara otomatis.
          </p>
        ) : (
          <>
            <div className={`p-2.5 rounded-lg border text-xs ${feasibilityStyles.wrap}`}>
              {summary.feasibilityReason}
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-[11px] text-slate-500">Tarif Master ({customerLevel})</p>
                <p className="text-sm font-bold text-slate-900 tabular-nums">
                  {formatIdr(summary.masterTotal)}
                </p>
                {summary.proposedTotal !== null && (
                  <p className="text-[11px] text-indigo-700 font-semibold mt-0.5 tabular-nums">
                    Ajuan: {formatIdr(summary.proposedTotal)}
                  </p>
                )}
              </div>

              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-[11px] text-slate-500">Total Estimasi HPP</p>
                <p className="text-sm font-bold text-slate-900 tabular-nums">
                  {formatIdr(summary.totalHpp)}
                </p>
                <p className="text-[10px] text-slate-500 tabular-nums">
                  Bhn {formatIdr(summary.totalMaterialHpp)}
                  {summary.totalFinishingHpp > 0 ? ` + Fin ${formatIdr(summary.totalFinishingHpp)}` : ''}
                  {summary.totalSubconHpp > 0 ? ` + Sub ${formatIdr(summary.totalSubconHpp)}` : ''}
                </p>
              </div>

              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-[11px] text-slate-500">Estimasi Gross Profit</p>
                <p
                  className={`text-sm font-bold tabular-nums ${
                    summary.grossProfit < 0
                      ? 'text-rose-700'
                      : summary.feasibility === 'TIPIS'
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {formatIdr(summary.grossProfit)}
                </p>
                <p className="text-[11px] text-slate-600 tabular-nums">
                  Margin: <strong>{summary.grossMarginPct}%</strong>
                  {summary.totalHpp > 0 ? ` (Markup ${summary.markupPct}%)` : ''}
                </p>
              </div>

              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-[11px] text-slate-500">
                  Batas Harga Aman ({summary.targetSafeMarginPct}%)
                </p>
                <p className="text-sm font-bold text-indigo-700 tabular-nums">
                  {formatIdr(summary.safeMinPrice)}
                </p>
                <p className="text-[10px] text-slate-500 tabular-nums">
                  Impas (BEP): {formatIdr(summary.breakEvenTotal)}
                </p>
              </div>
            </div>

            {summary.hasMissingHpp && (
              <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                <strong>Catatan HPP:</strong> Bahan berikut belum memiliki HPP di Data Master:{' '}
                {summary.missingHppItemNames.join(', ')}. Lengkapi HPP agar proteksi margin akurat.
              </div>
            )}

            {summary.competitorPriceRef !== null && summary.competitorDiffPct !== null && (
              <div className="p-2 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900 flex items-center justify-between gap-2">
                <span>Ref. Pasar / Kompetitor: {formatIdr(summary.competitorPriceRef)}</span>
                <span className="font-semibold tabular-nums">
                  {summary.competitorDiffPct > 0 ? '+' : ''}
                  {summary.competitorDiffPct}% (
                  {summary.competitorPosition === 'below_market'
                    ? 'Lebih Murah'
                    : summary.competitorPosition === 'premium'
                    ? 'Lebih Tinggi'
                    : 'Kompetitif'}
                  )
                </span>
              </div>
            )}

            {/* BATAS DP MINIMAL & CASHFLOW */}
            <div className="p-3 rounded-lg bg-indigo-50/70 border border-indigo-200 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-indigo-950">
                  Batas DP Minimal Produksi
                </span>
                <span className="text-sm font-extrabold text-indigo-700 tabular-nums">
                  {formatIdr(summary.minDpAmount)} ({summary.minDpPct}%)
                </span>
              </div>
              <p className="text-[11px] text-indigo-900">{summary.minDpReason}</p>
              <p className="text-[11px] text-slate-600">{summary.cashflowCoverageNote}</p>
            </div>

            {/* TOMBOL ON-DEMAND AI */}
            <div className="pt-1 space-y-1.5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onRunAiAnalysis(false)}
                  disabled={!canInvokeAi}
                  className="flex-1 py-2 px-3 rounded-lg font-semibold text-xs text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 disabled:text-slate-500 transition-colors"
                >
                  {isAnalyzingAi
                    ? `${priceAssistantTitle} sedang menganalisa...`
                    : aiReport
                    ? 'Perbarui Analisa & Penawaran AI'
                    : 'Analisa & Buat Penawaran AI'}
                </button>
                {aiReport && canInvokeAi && (
                  <button
                    type="button"
                    onClick={() => onRunAiAnalysis(true)}
                    className="py-2 px-2.5 rounded-lg text-xs font-medium border border-indigo-300 text-indigo-700 bg-white hover:bg-indigo-50"
                    title="Paksa analisa baru tanpa cache"
                  >
                    Segarkan
                  </button>
                )}
              </div>
              {!isDemoMode && activeQuota && statusInfo?.canUse && (
                <p className="text-[11px] text-slate-500 flex items-center justify-between">
                  <span>Hanya berjalan saat tombol diklik (on-demand)</span>
                  <span className="font-medium tabular-nums">
                    Kuota: {activeQuota.remainingToday}/{activeQuota.dailyLimit}
                  </span>
                </p>
              )}
              {aiError && (
                <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                  {aiError}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* MODUL 3: AI QUOTATION GENERATOR & AKSI KEPUTUSAN */}
      {hasValidItems && (
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
              3. Quotation Generator & Keputusan
            </span>
            {aiMeta && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                {aiMeta.cached ? 'Cache Hemat Kuota' : `Hasil ${priceAssistantTitle}`}
              </span>
            )}
          </div>

          {/* HASIL NARASI NALA AI (BILA SUDAH DIJALANKAN) */}
          {aiReport && (
            <div className="p-3 rounded-lg bg-gradient-to-br from-indigo-50/80 to-slate-50 border border-indigo-200 space-y-2 text-xs">
              <p className="font-bold text-indigo-950">{aiReport.headline}</p>
              <p className="text-slate-800">{aiReport.pricingVerdict}</p>
              <div className="grid grid-cols-1 gap-1.5 pt-1 border-t border-indigo-100 text-[11px] text-slate-700">
                <p>
                  <strong className="text-slate-900">Strategi Pelanggan:</strong>{' '}
                  {aiReport.customerStrategyNote}
                </p>
                <p>
                  <strong className="text-slate-900">Margin & Cashflow:</strong>{' '}
                  {aiReport.marginAndCashflowNote}
                </p>
              </div>
              {aiReport.negotiationTips.length > 0 && (
                <div className="pt-1 border-t border-indigo-100">
                  <p className="font-semibold text-[11px] text-indigo-950 mb-1">
                    Tips Negosiasi:
                  </p>
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-700">
                    {aiReport.negotiationTips.map((tip, idx) => (
                      <li key={idx}>{tip}</li>
                    ))}
                  </ul>
                </div>
              )}
              {aiReport.cautionNote && (
                <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                  {aiReport.cautionNote}
                </p>
              )}
            </div>
          )}

          {/* PREVIEW & EDITOR PESAN WHATSAPP */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setWaMode('offer');
                    setCustomWaDraft(null);
                  }}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                    waMode === 'offer'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Pesan Penawaran
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWaMode('counter');
                    setCustomWaDraft(null);
                  }}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                    waMode === 'counter'
                      ? 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Pesan Banding
                </button>
              </div>
              {customWaDraft !== null && (
                <button
                  type="button"
                  onClick={() => setCustomWaDraft(null)}
                  className="text-[11px] text-indigo-600 hover:underline"
                >
                  Reset Draf
                </button>
              )}
            </div>

            <textarea
              rows={6}
              value={activeWaText}
              onChange={(e) => setCustomWaDraft(e.target.value)}
              className="w-full p-2.5 border border-slate-300 rounded-lg text-xs text-slate-800 bg-slate-50/50 focus:bg-white focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500"
            />
          </div>

          {/* KONTROL HARGA BANDING (COUNTER-OFFER) */}
          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="nala-counter-price"
                className="text-xs font-semibold text-slate-700"
              >
                Harga Banding / Penawaran Balik (Rp)
              </label>
              <span className="text-[11px] text-slate-500 tabular-nums">
                Min Aman: {formatIdr(summary.safeMinPrice)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                id="nala-counter-price"
                type="number"
                min={summary.safeMinPrice}
                step={500}
                value={counterPriceInput}
                onChange={(e) => setCounterPriceInput(e.target.value)}
                className="flex-1 p-1.5 border border-slate-300 rounded-md text-xs bg-white tabular-nums"
              />
              <button
                type="button"
                onClick={handleApplyCounterOffer}
                disabled={!isCounterPriceAboveHpp}
                className="px-3 py-1.5 rounded-md text-xs font-semibold bg-amber-600 text-white hover:bg-amber-700 disabled:bg-slate-300 shrink-0"
              >
                Ajukan Banding
              </button>
            </div>
            {!isCounterPriceSafe && (
              <p className="text-[11px] text-amber-800">
                Harga banding akan otomatis dijaga minimal sebesar batas harga aman (
                {formatIdr(summary.safeMinPrice)}).
              </p>
            )}
          </div>

          {/* TOMBOL AKSI UTAMA */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void handleCopyWa()}
              className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold border border-emerald-600 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 transition-colors"
            >
              <ClipboardIcon className="h-4 w-4" />
              {copiedWa ? 'Pesan WA Tersalin ✓' : 'Salin Pesan WA'}
            </button>

            <button
              type="button"
              onClick={handleApproveOffer}
              disabled={!summary.canApproveAtActivePrice}
              title={
                summary.canApproveAtActivePrice
                  ? 'Setujui penawaran pada harga aktif saat ini'
                  : 'Harga di bawah HPP tidak dapat disetujui langsung — gunakan Ajukan Banding'
              }
              className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors ${
                decision?.type === 'approved'
                  ? 'bg-emerald-700 text-white ring-2 ring-emerald-300'
                  : 'bg-emerald-600 text-white hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-500'
              }`}
            >
              {decision?.type === 'approved'
                ? 'Penawaran Disetujui ✓'
                : 'Persetujuan Penawaran'}
            </button>
          </div>

          {/* STATUS KEPUTUSAN & LANJUT KE ORDER (HUMAN-IN-THE-LOOP) */}
          {decision ? (
            <div className="p-3 rounded-lg bg-pink-50 border border-pink-200 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-pink-900">
                  {decision.type === 'counter'
                    ? 'Keputusan: Penawaran Balik (Banding)'
                    : 'Keputusan: Penawaran Disetujui'}
                </span>
                <span className="font-bold text-pink-700 tabular-nums">
                  {formatIdr(decision.finalPrice)}
                </span>
              </div>
              <p className="text-[11px] text-pink-900/90">
                Mentransfer item ke tab <strong>Buat Order</strong> sebagai draf siap tinjau (tidak
                menyimpan nota otomatis sampai Anda klik <strong>Simpan Order</strong>).
              </p>
              <button
                type="button"
                onClick={() => onProceedToOrder(decision)}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-xs font-bold text-white bg-pink-600 hover:bg-pink-700 transition-colors"
              >
                <ShoppingCartIcon className="h-4 w-4" />
                Lanjut ke Order ({formatIdr(decision.finalPrice)})
              </button>
            </div>
          ) : (
            <p className="text-[11px] text-center text-slate-500">
              Pilih <strong>Persetujuan Penawaran</strong> atau <strong>Ajukan Banding</strong>{' '}
              terlebih dahulu untuk mengaktifkan tombol <strong>Lanjut ke Order</strong>.
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export default SalesPriceAssistantPanel;
