import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  computeOwnerBusinessAnalysis,
  getBusinessCurrentMonth,
  getBusinessTodayYmd,
  type OwnerAnalyticsInput,
  type OwnerExecutiveSummaryResult,
  type SummaryPeriodScope,
} from './ownerAnalyticsUtils';
import type { OwnerCumulativeRecapData } from './OwnerDashboardOverviewTab';
import type { WasteRecord } from '../types';
import {
  OWNER_NALA_CACHE_TTL_MS,
  OWNER_NALA_MAX_FOLLOW_UP_CHARS,
  OWNER_NALA_MAX_FOLLOW_UPS_PER_SESSION,
  type OwnerNalaActionPriorityItem,
  type OwnerNalaAnalyzeRequest,
  type OwnerNalaAnalyzeResponse,
  type OwnerNalaDigestPayload,
  type OwnerNalaFollowUpAnswer,
  type OwnerNalaQuotaSnapshot,
  type OwnerNalaStatusResponse,
  type OwnerNalaStructuredReport,
  type OwnerNalaTrendPointCompact,
  type OwnerNalaTrendPreset,
} from '../shared/ownerNalaAnalystTypes';
import {
  CheckCircleIcon,
  ExclamationTriangleIcon,
  LockClosedIcon,
  PaperAirplaneIcon,
  ShieldCheckIcon,
  SparklesIcon,
  XMarkIcon,
} from './Icons';
import { supabase } from '../supabaseClient';
import { deriveTenantAiLabels } from '../shared/tenantAiTypes';
import { getCachedTenantAiSettings } from '../src/utils/branchChatAi';

const SESSION_CACHE_PREFIX = 'nala_owner_analyst_cache_v2:';

const MONTH_SHORT_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agt', 'Sep', 'Okt', 'Nov', 'Des'];

const TREND_PRESET_LIST: Array<{
  id: OwnerNalaTrendPreset;
  label: string;
  subLabel: string;
  windowMonths: 6 | 12 | 24;
}> = [
  { id: 'semester_1', label: 'Semester 1', subLabel: 'Jan–Jun', windowMonths: 6 },
  { id: 'semester_2', label: 'Semester 2', subLabel: 'Jul–Des', windowMonths: 6 },
  { id: 'annual', label: 'Tahunan', subLabel: '1 Tahun', windowMonths: 12 },
  { id: 'biennial', label: 'Dwi Tahunan', subLabel: '2 Tahun', windowMonths: 24 },
];

function formatYmShortId(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return ym;
  const year = ym.slice(0, 4);
  const mIdx = Number(ym.slice(5, 7)) - 1;
  return `${MONTH_SHORT_ID[mIdx] || ym.slice(5, 7)} ${year}`;
}

function formatYmdShortId(ymd: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  const day = Number(ymd.slice(8, 10));
  const mIdx = Number(ymd.slice(5, 7)) - 1;
  return `${day} ${MONTH_SHORT_ID[mIdx] || ymd.slice(5, 7)} ${ymd.slice(0, 4)}`;
}

function getMonthLastDayYmd(ym: string): string {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return `${ym}-28`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${ym}-${String(lastDay).padStart(2, '0')}`;
}

function listMonthsBetween(startYm: string, endYm: string): string[] {
  if (!/^\d{4}-\d{2}$/.test(startYm) || !/^\d{4}-\d{2}$/.test(endYm) || startYm > endYm) return [];
  const res: string[] = [];
  let y = Number(startYm.slice(0, 4));
  let m = Number(startYm.slice(5, 7));
  const endY = Number(endYm.slice(0, 4));
  const endM = Number(endYm.slice(5, 7));
  let guard = 0;
  while ((y < endY || (y === endY && m <= endM)) && guard < 48) {
    res.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    guard += 1;
  }
  return res;
}

interface ResolvedTrendRangeConfig {
  preset: OwnerNalaTrendPreset;
  year: string;
  windowMonths: 6 | 12 | 24;
  startYm: string;
  endYm: string;
  anchorMonth: string;
  monthsList: string[];
  startYmd: string;
  endYmd: string;
  rangeLabel: string;
  shortRangeLabel: string;
  prevWindowMonths: 6 | 12 | 24;
  prevStartYm: string;
  prevAnchorMonth: string;
  prevMonthsList: string[];
  prevLabel: string;
}

function resolveTrendRangeConfig(
  preset: OwnerNalaTrendPreset,
  yearStr: string,
  currentYm: string,
  todayYmd: string
): ResolvedTrendRangeConfig {
  const parsedYear = Number(yearStr);
  const y = Number.isFinite(parsedYear) && parsedYear >= 2000 && parsedYear <= 2100
    ? Math.trunc(parsedYear)
    : Number(todayYmd.slice(0, 4)) || 2026;
  const safeYear = String(y);

  let startYm = `${safeYear}-01`;
  let endYm = `${safeYear}-12`;
  let windowMonths: 6 | 12 | 24 = 12;
  let rangeLabel = `Tahunan ${safeYear}`;
  let shortRangeLabel = `Tahunan ${safeYear}`;
  let prevStartYm = `${y - 1}-01`;
  let prevAnchorMonth = `${y - 1}-12`;
  let prevWindowMonths: 6 | 12 | 24 = 12;
  let prevLabel = `Tahun ${y - 1}`;

  if (preset === 'semester_1') {
    startYm = `${safeYear}-01`;
    endYm = `${safeYear}-06`;
    windowMonths = 6;
    rangeLabel = `Semester 1 ${safeYear} (Jan–Jun ${safeYear})`;
    shortRangeLabel = `Semester 1 ${safeYear}`;
    prevStartYm = `${y - 1}-07`;
    prevAnchorMonth = `${y - 1}-12`;
    prevWindowMonths = 6;
    prevLabel = `Semester 2 ${y - 1}`;
  } else if (preset === 'semester_2') {
    startYm = `${safeYear}-07`;
    endYm = `${safeYear}-12`;
    windowMonths = 6;
    rangeLabel = `Semester 2 ${safeYear} (Jul–Des ${safeYear})`;
    shortRangeLabel = `Semester 2 ${safeYear}`;
    prevStartYm = `${safeYear}-01`;
    prevAnchorMonth = `${safeYear}-06`;
    prevWindowMonths = 6;
    prevLabel = `Semester 1 ${safeYear}`;
  } else if (preset === 'biennial') {
    startYm = `${y - 1}-01`;
    endYm = `${safeYear}-12`;
    windowMonths = 24;
    rangeLabel = `Dwi Tahunan ${y - 1}–${safeYear} (Jan ${y - 1}–Des ${safeYear})`;
    shortRangeLabel = `Dwi Tahunan ${y - 1}–${safeYear}`;
    prevStartYm = `${y - 3}-01`;
    prevAnchorMonth = `${y - 2}-12`;
    prevWindowMonths = 24;
    prevLabel = `Dwi Tahunan ${y - 3}–${y - 2}`;
  } else {
    rangeLabel = `Tahunan ${safeYear} (Jan–Des ${safeYear})`;
    shortRangeLabel = `Tahunan ${safeYear}`;
  }

  const startYmd = `${startYm}-01`;
  const endYmd =
    currentYm >= startYm && currentYm <= endYm
      ? todayYmd
      : endYm > currentYm && startYm <= currentYm
      ? todayYmd
      : getMonthLastDayYmd(endYm);

  return {
    preset,
    year: safeYear,
    windowMonths,
    startYm,
    endYm,
    anchorMonth: endYm,
    monthsList: listMonthsBetween(startYm, endYm),
    startYmd,
    endYmd,
    rangeLabel,
    shortRangeLabel,
    prevWindowMonths,
    prevStartYm,
    prevAnchorMonth,
    prevMonthsList: listMonthsBetween(prevStartYm, prevAnchorMonth),
    prevLabel,
  };
}

interface ClientCachedAnalysisEntry {
  expiresAt: number;
  sessionId: string;
  generatedAt: string;
  cacheKeyFingerprint: string;
  report: OwnerNalaStructuredReport;
  followUps: OwnerNalaFollowUpAnswer[];
}

export interface OwnerNalaAnalystModalProps {
  isOpen: boolean;
  onClose: () => void;
  analyticsInput: OwnerAnalyticsInput;
  summary: OwnerExecutiveSummaryResult;
  scope: SummaryPeriodScope;
  selectedMonth: string;
  selectedYear: string;
  customStartDate: string;
  customEndDate: string;
  cumulativeRecap?: OwnerCumulativeRecapData;
  dataSourceLabel?: string;
  monthlyProvisionTotal: number;
  periodProvisionAmount: number;
  profitAfterProvision: number;
  wasteRecords?: WasteRecord[];
  activeBranchId?: string | null;
  activeBranchName?: string;
  storeName?: string;
  ownerName?: string;
  isTenantOwner?: boolean;
  isDemoMode?: boolean;
  isFullHistoryLoaded?: boolean;
  loadedCutoffYmd?: string;
  isHppLimitedTo30Days: boolean;
  onLoadFullHistory?: () => Promise<{ loadedCount: number; addedCount: number; fromCache: boolean; message: string }>;
  getAccessToken?: () => Promise<string | null>;
  aiBaseName?: string;
}

function safeFinite(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function safeRound(val: unknown, fallback = 0): number {
  return Math.round(safeFinite(val, fallback));
}

function safeOneDecimal(val: unknown, fallback = 0): number {
  return Math.round(safeFinite(val, fallback) * 10) / 10;
}

function safeNullableRound(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function safeNullableOneDecimal(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : null;
}

const ANALYZE_REQUEST_TIMEOUT_MS = 45_000;

function safeText(val: unknown, fallback = ''): string {
  if (typeof val === 'string') return val;
  if (val === null || val === undefined) return fallback;
  return String(val);
}

async function parseJsonResponseSafely(res: Response): Promise<{
  body: Record<string, unknown> | null;
  isJson: boolean;
  status: number;
}> {
  const status = res.status;
  let rawText = '';
  try {
    rawText = await res.text();
  } catch {
    return { body: null, isJson: false, status };
  }
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { body: null, isJson: false, status };
  }
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { body: parsed as Record<string, unknown>, isJson: true, status };
    }
    return { body: null, isJson: false, status };
  } catch {
    return { body: null, isJson: false, status };
  }
}

function sanitizeUserFacingErrorText(raw: string): string {
  const cleaned = raw
    .replace(/\s*\((?:HTTP\s*[A-Z0-9_-]+|[A-Z][A-Z0-9_]{2,})\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 280);

  if (!cleaned) return '';

  // Tolak pesan mentah teknis / kode internal / stack error agar tidak bocor ke UI pengguna
  const hasTechnicalPattern =
    /\b(?:HTTP\s*\d{3}|HTTP\s+ERR|JSON|Endpoint|SyntaxError|TypeError|ReferenceError|Failed to fetch|Load failed|Unexpected token|fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND|stack trace)\b/i.test(
      cleaned
    ) ||
    /\b(?:AI|CLIENT|AUTH|NETWORK|RATE_LIMITED|DAILY_QUOTA|SESSION)_[A-Z0-9_]+\b/.test(cleaned) ||
    /\b[A-Z]{2,}_[A-Z0-9_]{2,}\b/.test(cleaned);

  if (hasTechnicalPattern) {
    return '';
  }

  return cleaned;
}

function formatHttpOrApiErrorMessage(params: {
  status: number;
  body: Record<string, unknown> | null;
  isJson: boolean;
  context: 'initial' | 'follow_up';
  assistantName?: string;
}): string {
  const assistantName = params.assistantName || 'Asisten AI';
  const rawErr =
    params.body && typeof params.body.error === 'string'
      ? sanitizeUserFacingErrorText(params.body.error)
      : '';

  if (rawErr) {
    return rawErr;
  }

  const retryAction = params.context === 'follow_up' ? 'coba kirim ulang' : 'coba Analisis Ulang';
  if (params.status === 504) {
    return `Layanan membutuhkan waktu terlalu lama saat menyusun tanggapan. Hasil sebelumnya tetap aman—tunggu beberapa detik lalu ${retryAction}.`;
  }
  if (params.status === 502 || params.status === 503) {
    return `Layanan analisis sedang sibuk atau sementara tidak terjangkau. Tunggu sebentar lalu ${retryAction}.`;
  }
  if (params.status === 429) {
    return `Permintaan terlalu cepat atau kuota harian telah tercapai. Tunggu 1 menit lalu ${retryAction}.`;
  }
  if (params.status === 413) {
    return `Ringkasan data untuk rentang ini terlalu padat untuk diproses sekaligus. Coba pilih rentang yang lebih ringkas lalu ${retryAction}.`;
  }
  if (params.status === 401 || params.status === 403) {
    return 'Sesi login atau izin akses Owner tidak valid. Silakan muat ulang halaman atau masuk kembali.';
  }
  if (params.status === 404) {
    return `Layanan ${assistantName} sedang tidak dapat dijangkau. Muat ulang halaman lalu ${retryAction}.`;
  }
  if (params.status >= 500) {
    return `Terjadi gangguan sementara pada layanan saat memproses permintaan. Data keuangan Anda tetap aman, silakan ${retryAction} sebentar lagi.`;
  }
  if (!params.isJson) {
    return `Tanggapan layanan belum dapat dibaca dengan utuh saat ini. Hasil sebelumnya tetap aman—silakan ${retryAction} sebentar lagi.`;
  }
  return params.context === 'follow_up'
    ? `${assistantName} belum dapat memproses pertanyaan lanjutan saat ini. Silakan coba kirim ulang sebentar lagi.`
    : `${assistantName} belum dapat menyusun analisis saat ini. Data keuangan Anda tetap aman, silakan coba Analisis Ulang sebentar lagi.`;
}

function formatNetworkOrTimeoutError(
  err: unknown,
  timedOut: boolean,
  context: 'initial' | 'follow_up',
  assistantName = 'Asisten AI'
): string {
  const retryAction = context === 'follow_up' ? 'coba kirim ulang' : 'coba Analisis Ulang';
  if (timedOut) {
    return `Waktu tunggu permintaan habis sebelum analisis selesai. Hasil sebelumnya tetap aman—tunggu sebentar lalu ${retryAction}.`;
  }
  const msg = String(err instanceof Error ? err.message : err || '').toLowerCase();
  if (
    msg.includes('failed to fetch') ||
    msg.includes('network') ||
    msg.includes('load failed') ||
    err instanceof TypeError
  ) {
    return `Koneksi internet terputus atau jaringan sedang tidak stabil. Periksa koneksi Anda lalu ${retryAction}.`;
  }
  return `Belum dapat terhubung ke layanan ${assistantName} saat ini. Data keuangan Anda tetap aman, silakan ${retryAction} sebentar lagi.`;
}

function normalizeClientReport(raw: unknown): OwnerNalaStructuredReport | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const strat =
    obj.strategyAndNumbers && typeof obj.strategyAndNumbers === 'object'
      ? (obj.strategyAndNumbers as Record<string, unknown>)
      : {};
  const mentor =
    obj.mentorAndMotivator && typeof obj.mentorAndMotivator === 'object'
      ? (obj.mentorAndMotivator as Record<string, unknown>)
      : {};

  const keyHighlights = Array.isArray(strat.keyHighlights)
    ? strat.keyHighlights.map((x) => safeText(x).trim()).filter(Boolean)
    : [];

  const priorityActions: OwnerNalaActionPriorityItem[] = Array.isArray(obj.priorityActions)
    ? obj.priorityActions.slice(0, 3).map((item, idx) => {
        const r = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
        const pr = (idx + 1) as 1 | 2 | 3;
        return {
          priority: pr,
          title: safeText(r.title, `Prioritas ${pr}`),
          rationale: safeText(r.rationale, ''),
          targetArea: safeText(r.targetArea, 'Operasional & Keuangan'),
          expectedImpact: safeText(r.expectedImpact, ''),
        };
      })
    : [];

  const suggestedFollowUps = Array.isArray(obj.suggestedFollowUps)
    ? obj.suggestedFollowUps.map((x) => safeText(x).trim()).filter(Boolean).slice(0, 3)
    : [];

  const headline = safeText(obj.headline).trim();
  const summaryText = safeText(strat.summary).trim();
  if (!headline && !summaryText) return null;

  return {
    headline: headline || 'Ringkasan Analisis Bisnis',
    dataCaveatNotice: safeText(
      obj.dataCaveatNotice,
      'Analisis disusun berdasarkan ringkasan angka yang tersedia pada periode aktif.'
    ),
    strategyAndNumbers: {
      summary: summaryText || 'Ringkasan strategi tersedia berdasarkan angka periode aktif.',
      keyHighlights,
      profitVsCashNote: safeText(
        strat.profitVsCashNote,
        'Pastikan estimasi laba akrual selaras dengan kas riil yang masuk ke laci dan rekening.'
      ),
    },
    priorityActions,
    mentorAndMotivator: {
      appreciation: safeText(mentor.appreciation, ''),
      mentorPerspective: safeText(mentor.mentorPerspective, ''),
      motivationNote: safeText(mentor.motivationNote, ''),
    },
    suggestedFollowUps,
  };
}

function normalizeClientFollowUp(raw: unknown): OwnerNalaFollowUpAnswer | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const answer = safeText(obj.answer).trim();
  if (!answer) return null;
  const keyPoints = Array.isArray(obj.keyPoints)
    ? obj.keyPoints.map((x) => safeText(x).trim()).filter(Boolean)
    : [];
  const cautionNote = safeText(obj.cautionNote).trim();
  return {
    question: safeText(obj.question, 'Pertanyaan lanjutan'),
    answer,
    keyPoints,
    ...(cautionNote ? { cautionNote } : {}),
  };
}

function normalizeClientQuota(raw: unknown): OwnerNalaQuotaSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const dailyLimit = safeRound(obj.dailyLimit, 0);
  if (dailyLimit <= 0) return null;
  return {
    dailyLimit,
    usedToday: Math.max(0, safeRound(obj.usedToday, 0)),
    remainingToday: Math.max(0, safeRound(obj.remainingToday, 0)),
    perMinuteLimit: Math.max(1, safeRound(obj.perMinuteLimit, 3)),
    maxFollowUpsPerSession: Math.max(1, safeRound(obj.maxFollowUpsPerSession, OWNER_NALA_MAX_FOLLOW_UPS_PER_SESSION)),
    resetNote: safeText(obj.resetNote, ''),
  };
}

function buildStableClientHash(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

function readClientSessionCache(cacheKey: string): ClientCachedAnalysisEntry | null {
  try {
    const raw = sessionStorage.getItem(`${SESSION_CACHE_PREFIX}${cacheKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ClientCachedAnalysisEntry>;
    const cleanReport = normalizeClientReport(parsed?.report);
    if (!parsed || typeof parsed !== 'object' || !cleanReport || safeFinite(parsed.expiresAt, 0) <= Date.now()) {
      sessionStorage.removeItem(`${SESSION_CACHE_PREFIX}${cacheKey}`);
      return null;
    }
    const cleanFollowUps = Array.isArray(parsed.followUps)
      ? parsed.followUps
          .map((item) => normalizeClientFollowUp(item))
          .filter((item): item is OwnerNalaFollowUpAnswer => Boolean(item))
      : [];
    return {
      expiresAt: safeFinite(parsed.expiresAt, Date.now()),
      sessionId: safeText(parsed.sessionId, ''),
      generatedAt: safeText(parsed.generatedAt, ''),
      cacheKeyFingerprint: safeText(parsed.cacheKeyFingerprint, ''),
      report: cleanReport,
      followUps: cleanFollowUps,
    };
  } catch {
    return null;
  }
}

function writeClientSessionCache(cacheKey: string, entry: ClientCachedAnalysisEntry) {
  try {
    const fullKey = `${SESSION_CACHE_PREFIX}${cacheKey}`;
    const existingKeys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(SESSION_CACHE_PREFIX)) {
        existingKeys.push(k);
      }
    }
    if (existingKeys.length >= 12) {
      for (const oldKey of existingKeys.slice(0, existingKeys.length - 10)) {
        if (oldKey !== fullKey) {
          sessionStorage.removeItem(oldKey);
        }
      }
    }
    sessionStorage.setItem(fullKey, JSON.stringify(entry));
  } catch {
    // Abaikan jika storage penuh/dibatasi browser
  }
}

function formatTimeWib(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Jakarta',
    });
  } catch {
    return '';
  }
}

// ============================================================================
// ERROR BOUNDARY LOKAL KHUSUS PANEL NALA (MENCEGAH LAYAR BLANK PUTIH GLOBAL)
// ============================================================================
interface OwnerNalaErrorBoundaryProps {
  isOpen: boolean;
  onClose: () => void;
  analystTitle?: string;
  children?: React.ReactNode;
}

interface OwnerNalaErrorBoundaryState {
  hasError: boolean;
}

export class OwnerNalaErrorBoundary extends React.Component<
  OwnerNalaErrorBoundaryProps,
  OwnerNalaErrorBoundaryState
> {
  props!: OwnerNalaErrorBoundaryProps;
  state: OwnerNalaErrorBoundaryState = { hasError: false };
  setState!: (
    updater:
      | Partial<OwnerNalaErrorBoundaryState>
      | ((prev: OwnerNalaErrorBoundaryState) => Partial<OwnerNalaErrorBoundaryState>)
  ) => void;

  constructor(props: OwnerNalaErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): OwnerNalaErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    console.error('[OwnerNalaAnalystModal] Terjadi error render lokal:', error);
  }

  componentDidUpdate(prevProps: OwnerNalaErrorBoundaryProps) {
    if (prevProps.isOpen && !this.props.isOpen && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (!this.props.isOpen) return null;

    if (this.state.hasError) {
      return (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) this.props.onClose();
          }}
        >
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="h-9 w-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <ExclamationTriangleIcon className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Panel {this.props.analystTitle || 'Analistic Inteligent'} Sementara Terganggu
                  </h3>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Terjadi kendala saat menyiapkan tampilan {this.props.analystTitle || 'Analistic Inteligent'}. Seluruh data keuangan dan laporan Anda tetap aman dan tidak berubah.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={this.props.onClose}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                aria-label={`Tutup panel ${this.props.analystTitle || 'Analistic Inteligent'}`}
              >
                <XMarkIcon className="h-5 w-5" />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false })}
                className="px-3 py-1.5 rounded-lg border border-indigo-300 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-semibold"
              >
                Coba Buka Lagi
              </button>
              <button
                type="button"
                onClick={this.props.onClose}
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-white hover:bg-slate-900 text-xs font-semibold"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

const OwnerNalaAnalystModalInner = ({
  isOpen,
  onClose,
  analyticsInput,
  summary,
  scope,
  selectedMonth,
  selectedYear,
  customStartDate,
  customEndDate,
  cumulativeRecap,
  dataSourceLabel,
  monthlyProvisionTotal,
  periodProvisionAmount,
  profitAfterProvision,
  wasteRecords = [],
  activeBranchId = null,
  activeBranchName = 'Cabang Aktif',
  storeName,
  ownerName,
  isTenantOwner = false,
  isDemoMode = false,
  isFullHistoryLoaded = true,
  loadedCutoffYmd = '',
  isHppLimitedTo30Days,
  onLoadFullHistory,
  getAccessToken,
  aiBaseName,
}: OwnerNalaAnalystModalProps) => {
  const aiLabels = useMemo(
    () => deriveTenantAiLabels(aiBaseName || getCachedTenantAiSettings(isDemoMode).baseName),
    [aiBaseName, isDemoMode]
  );
  const safeTodayYmd = useMemo(() => {
    const raw = typeof summary?.todayYmd === 'string' ? summary.todayYmd.trim() : '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    return getBusinessTodayYmd(analyticsInput?.now);
  }, [summary?.todayYmd, analyticsInput?.now]);

  const currentYm = useMemo(() => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(safeTodayYmd)) return safeTodayYmd.slice(0, 7);
    return getBusinessCurrentMonth(analyticsInput?.now);
  }, [safeTodayYmd, analyticsInput?.now]);

  const currentYear = currentYm.slice(0, 4);

  // Pindai seluruh bulan yang benar-benar memiliki aktivitas nyata (server monthly summary + data lokal)
  const { activeMonthsSet, earliestActiveMonth, latestActiveMonth, availableTrendYears } = useMemo(() => {
    const activeSet = new Set<string>();
    const addMonthIfValid = (rawDate: unknown) => {
      if (typeof rawDate !== 'string') return;
      const ym = rawDate.trim().slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(ym) && ym <= currentYm) {
        activeSet.add(ym);
      }
    };

    if (analyticsInput?.serverMonthlySummary?.ok && Array.isArray(analyticsInput.serverMonthlySummary.months)) {
      analyticsInput.serverMonthlySummary.months.forEach((row) => {
        if (!row || typeof row.month !== 'string' || !/^\d{4}-\d{2}$/.test(row.month)) return;
        const hasActivity =
          safeFinite(row.systemRevenue, 0) > 0 ||
          safeFinite(row.legacyRevenue, 0) > 0 ||
          safeFinite(row.orderCount, 0) > 0 ||
          safeFinite(row.otherOperationalExpenses, 0) > 0 ||
          safeFinite(row.lunasMaterialPurchases, 0) > 0 ||
          safeFinite(row.creditSupplierInvoices, 0) > 0 ||
          safeFinite(row.legacyExpense, 0) > 0 ||
          safeFinite(row.cashOrderPayments, 0) > 0;
        if (hasActivity) addMonthIfValid(row.month);
      });
    }

    if (Array.isArray(analyticsInput?.allOrders)) {
      analyticsInput.allOrders.forEach((o) => {
        if (!o) return;
        if (safeFinite(o.totalPrice, 0) > 0) addMonthIfValid(o.orderDate);
      });
    }

    if (Array.isArray(analyticsInput?.expenses)) {
      analyticsInput.expenses.forEach((e) => {
        if (!e) return;
        if (safeFinite(e.amount, 0) > 0) addMonthIfValid(e.date);
      });
    }

    if (Array.isArray(analyticsInput?.legacyMonthlyIncomes)) {
      analyticsInput.legacyMonthlyIncomes.forEach((l) => {
        if (!l) return;
        if (safeFinite(l.amount, 0) > 0) addMonthIfValid(l.month_date);
      });
    }

    if (Array.isArray(analyticsInput?.legacyMonthlyExpenses)) {
      analyticsInput.legacyMonthlyExpenses.forEach((l) => {
        if (!l) return;
        if (safeFinite(l.amount, 0) > 0) addMonthIfValid(l.month_date);
      });
    }

    const sortedMonths = Array.from(activeSet).sort((a, b) => a.localeCompare(b));
    const yearsSet = new Set<string>();
    sortedMonths.forEach((ym) => yearsSet.add(ym.slice(0, 4)));
    const yearsList =
      yearsSet.size > 0
        ? Array.from(yearsSet).sort((a, b) => b.localeCompare(a))
        : [currentYear];

    return {
      activeMonthsSet: activeSet,
      earliestActiveMonth: sortedMonths[0] || undefined,
      latestActiveMonth: sortedMonths[sortedMonths.length - 1] || undefined,
      availableTrendYears: yearsList,
    };
  }, [analyticsInput, currentYm, currentYear]);

  const defaultTrendYear = useMemo(() => {
    if (availableTrendYears.includes(currentYear)) return currentYear;
    return availableTrendYears[0] || currentYear;
  }, [availableTrendYears, currentYear]);

  const [trendPreset, setTrendPreset] = useState<OwnerNalaTrendPreset>('annual');
  const [trendYear, setTrendYear] = useState<string>(() => defaultTrendYear);
  const [statusInfo, setStatusInfo] = useState<OwnerNalaStatusResponse | null>(null);
  const [isLoadingStatus, setIsLoadingStatus] = useState(false);
  const [statusError, setStatusError] = useState('');

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [report, setReport] = useState<OwnerNalaStructuredReport | null>(null);
  const [isFromCache, setIsFromCache] = useState(false);
  const [generatedAt, setGeneratedAt] = useState('');
  const [quota, setQuota] = useState<OwnerNalaQuotaSnapshot | null>(null);

  const [followUps, setFollowUps] = useState<OwnerNalaFollowUpAnswer[]>([]);
  const [followUpInput, setFollowUpInput] = useState('');
  const [isSubmittingFollowUp, setIsSubmittingFollowUp] = useState(false);
  const [followUpError, setFollowUpError] = useState('');

  const [isLoadingFullHistory, setIsLoadingFullHistory] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const analyzeAbortRef = useRef<AbortController | null>(null);
  const analyzeTimeoutRef = useRef<number | null>(null);
  const followUpAbortRef = useRef<AbortController | null>(null);
  const followUpTimeoutRef = useRef<number | null>(null);

  // Pastikan trendYear selalu valid terhadap tahun yang memiliki data
  useEffect(() => {
    if (!availableTrendYears.includes(trendYear)) {
      setTrendYear(defaultTrendYear);
    }
  }, [availableTrendYears, trendYear, defaultTrendYear]);

  const effectiveTrendYear = availableTrendYears.includes(trendYear) ? trendYear : defaultTrendYear;

  // Evaluasi ketersediaan 4 jenis tren untuk tahun terpilih (membedakan kosong 100% vs terisi sebagian)
  const presetAvailabilityMap = useMemo(() => {
    const result = {} as Record<
      OwnerNalaTrendPreset,
      {
        config: ResolvedTrendRangeConfig;
        activeCount: number;
        isAvailable: boolean;
        disabledReason: string;
      }
    >;

    for (const item of TREND_PRESET_LIST) {
      const cfg = resolveTrendRangeConfig(item.id, effectiveTrendYear, currentYm, safeTodayYmd);
      const nonFutureMonths = cfg.monthsList.filter((ym) => ym <= currentYm);
      const activeCount = nonFutureMonths.filter((ym) => activeMonthsSet.has(ym)).length;
      const isAvailable = activeCount > 0;

      let disabledReason = '';
      if (!isAvailable) {
        if (cfg.startYm > currentYm) {
          disabledReason = 'Periode belum dimulai';
        } else if (earliestActiveMonth && cfg.endYm < earliestActiveMonth) {
          disabledReason = `Belum ada data (mulai ${formatYmShortId(earliestActiveMonth)})`;
        } else {
          disabledReason = 'Belum ada data transaksi pada rentang ini';
        }
      }

      result[item.id] = {
        config: cfg,
        activeCount,
        isAvailable,
        disabledReason,
      };
    }

    return result;
  }, [effectiveTrendYear, currentYm, safeTodayYmd, activeMonthsSet, earliestActiveMonth]);

  // Jika preset terpilih kosong 100% pada tahun tersebut, pindah otomatis ke preset pertama yang tersedia
  useEffect(() => {
    const currentAvail = presetAvailabilityMap[trendPreset];
    if (currentAvail && !currentAvail.isAvailable) {
      const fallbackOrder: OwnerNalaTrendPreset[] = ['annual', 'semester_2', 'semester_1', 'biennial'];
      const nextValid = fallbackOrder.find((p) => presetAvailabilityMap[p]?.isAvailable);
      if (nextValid && nextValid !== trendPreset) {
        setTrendPreset(nextValid);
      }
    }
  }, [presetAvailabilityMap, trendPreset]);

  const activePresetInfo = presetAvailabilityMap[trendPreset];
  const selectedTrendConfig = activePresetInfo.config;

  const periodKey = useMemo(() => {
    return `${selectedTrendConfig.preset}_${selectedTrendConfig.year}`;
  }, [selectedTrendConfig.preset, selectedTrendConfig.year]);

  // Hitung ringkasan digest kompak HANYA ketika modal terbuka, selaras dengan jenis tren + tahun terpilih
  const {
    digest,
    clientCacheKey,
    isBreakdownLimitedTo30Days,
    digestBuildError,
    rangeCoverageBanner,
    hasActiveDataInSelectedRange,
  } = useMemo(() => {
    if (!isOpen || !analyticsInput || !summary) {
      return {
        digest: null as OwnerNalaDigestPayload | null,
        clientCacheKey: '',
        isBreakdownLimitedTo30Days: false,
        digestBuildError: '',
        rangeCoverageBanner: '',
        hasActiveDataInSelectedRange: false,
      };
    }

    try {
      const analysis = computeOwnerBusinessAnalysis(analyticsInput, {
        windowMonths: selectedTrendConfig.windowMonths,
        anchorMonth: selectedTrendConfig.anchorMonth,
        includeLegacy: true,
      });

      const monthlySeries = Array.isArray(analysis?.monthlySeries) ? analysis.monthlySeries : [];
      const breakdownLimited =
        !isDemoMode &&
        !isFullHistoryLoaded &&
        (!loadedCutoffYmd || selectedTrendConfig.startYmd < loadedCutoffYmd);

      const closingsList = Array.isArray(analyticsInput.ownerMonthlyClosings)
        ? analyticsInput.ownerMonthlyClosings
        : [];
      const closedMonthsSet = new Set(
        closingsList
          .map((c) => (c && typeof c.month === 'string' ? c.month : ''))
          .filter(Boolean)
      );

      // Kirim seluruh deret bulan dalam rentang tren terpilih (6 / 12 / 24 bulan utuh, tanpa .slice(-12))
      const trendPoints: OwnerNalaTrendPointCompact[] = monthlySeries.slice(-24).map((m) => {
        const ym = safeText(m?.month, '');
        const isFutureMonth = Boolean(ym && ym > currentYm);
        const isPartialOngoingMonth = Boolean(ym && ym === currentYm);
        const hasPointActivity =
          safeFinite(m?.totalRevenue, 0) > 0 ||
          safeFinite(m?.orderCount, 0) > 0 ||
          safeFinite(m?.totalCosts, 0) > 0 ||
          safeFinite(m?.cashInflow, 0) > 0 ||
          safeFinite(m?.cashOutflow, 0) > 0;
        const hasData = !isFutureMonth && (activeMonthsSet.has(ym) || hasPointActivity);

        return {
          month: ym,
          totalRevenue: isFutureMonth ? 0 : safeRound(m?.totalRevenue, 0),
          netProfit: isFutureMonth ? 0 : safeRound(m?.netProfit, 0),
          netMarginPct: isFutureMonth || !hasData ? 0 : safeOneDecimal(m?.netMarginPct, 0),
          netCashFlow: isFutureMonth ? 0 : safeRound(m?.netCashFlow, 0),
          orderCount: isFutureMonth ? 0 : Math.max(0, Math.trunc(safeFinite(m?.orderCount, 0))),
          isClosed: closedMonthsSet.has(ym),
          hasData,
          isPartialOngoingMonth,
          isFutureMonth,
        };
      });

      const nonFutureSeries = monthlySeries.filter((m) => {
        const ym = safeText(m?.month, '');
        return Boolean(ym && ym <= currentYm);
      });

      const nonFutureTrendPoints = trendPoints.filter((p) => !p.isFutureMonth);
      const activePoints = nonFutureTrendPoints.filter((p) => p.hasData);
      const completedActivePoints = activePoints.filter((p) => !p.isPartialOngoingMonth);
      const emptyPoints = nonFutureTrendPoints.filter((p) => !p.hasData);
      const partialPoint = nonFutureTrendPoints.find((p) => p.isPartialOngoingMonth && p.hasData);
      const hasFutureMonthsInRange = trendPoints.some((p) => p.isFutureMonth);
      const isSelectedTrendPartial =
        emptyPoints.length > 0 || hasFutureMonthsInRange || Boolean(partialPoint);

      // Agregasi KPI yang selaras dengan rentang tren + tahun terpilih (dari seri bulanan terhidrasi server)
      let rangeTotalRevenue = 0;
      let rangeSystemRevenue = 0;
      let rangeLegacyRevenue = 0;
      let rangeOrderCount = 0;
      let rangeTotalCosts = 0;
      let rangeMaterialSpendTotal = 0;
      let rangeSystemHpp = 0;
      let rangeHppNormalizedNetProfit = 0;
      let rangeCapexAssetPurchases = 0;
      let rangeEstimatedNetProfit = 0;
      let rangeCashInflow = 0;
      let rangeCashOutflow = 0;
      let rangeNetCashMutation = 0;

      for (const m of nonFutureSeries) {
        rangeTotalRevenue += safeFinite(m?.totalRevenue, 0);
        rangeSystemRevenue += safeFinite(m?.systemRevenue, 0);
        rangeLegacyRevenue += safeFinite(m?.legacyRevenue, 0);
        rangeOrderCount += Math.max(0, Math.trunc(safeFinite(m?.orderCount, 0)));
        rangeTotalCosts += safeFinite(m?.totalCosts, 0);
        rangeMaterialSpendTotal += safeFinite(m?.materialSpendTotal, 0);
        rangeSystemHpp += safeFinite(m?.systemHpp, 0);
        rangeHppNormalizedNetProfit += safeFinite(m?.hppNormalizedNetProfit, 0);
        rangeCapexAssetPurchases += safeFinite(m?.capexAssetPurchases, 0);
        rangeEstimatedNetProfit += safeFinite(m?.netProfit, 0);
        rangeCashInflow += safeFinite(m?.cashInflow, 0);
        rangeCashOutflow += safeFinite(m?.cashOutflow, 0);
        rangeNetCashMutation += safeFinite(m?.netCashFlow, 0);
      }

      const rangeNetMarginPct =
        rangeTotalRevenue > 0 ? (rangeEstimatedNetProfit / rangeTotalRevenue) * 100 : 0;
      const rangeMaterialSpendVsHppDiff = rangeMaterialSpendTotal - rangeSystemHpp;
      const rangeProvisionMonths = activePoints.length;
      const rangePeriodProvisionAmount = safeFinite(monthlyProvisionTotal, 0) * rangeProvisionMonths;
      const rangeProfitAfterProvision = rangeEstimatedNetProfit - rangePeriodProvisionAmount;

      // Hitung pembanding periode sebelumnya HANYA bila periode pembanding benar-benar punya data aktif
      const prevHasActiveData = selectedTrendConfig.prevMonthsList.some(
        (ym) => ym <= currentYm && activeMonthsSet.has(ym)
      );
      let revDeltaPayload = {
        current: safeRound(rangeTotalRevenue, 0),
        previous: null as number | null,
        diff: null as number | null,
        pct: null as number | null,
        available: false,
      };
      let profDeltaPayload = {
        current: safeRound(rangeEstimatedNetProfit, 0),
        previous: null as number | null,
        diff: null as number | null,
        pct: null as number | null,
        available: false,
      };
      let effectiveComparisonLabel: string | undefined = undefined;

      if (prevHasActiveData && activePoints.length > 0) {
        const prevAnalysis = computeOwnerBusinessAnalysis(analyticsInput, {
          windowMonths: selectedTrendConfig.prevWindowMonths,
          anchorMonth: selectedTrendConfig.prevAnchorMonth,
          includeLegacy: true,
        });
        const prevSeries = (Array.isArray(prevAnalysis?.monthlySeries) ? prevAnalysis.monthlySeries : []).filter(
          (m) => {
            const ym = safeText(m?.month, '');
            return Boolean(ym && ym <= currentYm);
          }
        );
        let prevRev = 0;
        let prevProfit = 0;
        for (const m of prevSeries) {
          prevRev += safeFinite(m?.totalRevenue, 0);
          prevProfit += safeFinite(m?.netProfit, 0);
        }
        if (prevRev > 0 || prevProfit !== 0) {
          const revDiff = rangeTotalRevenue - prevRev;
          const revPct = prevRev !== 0 ? (revDiff / Math.abs(prevRev)) * 100 : null;
          const profDiff = rangeEstimatedNetProfit - prevProfit;
          const profPct = prevProfit !== 0 ? (profDiff / Math.abs(prevProfit)) * 100 : null;
          revDeltaPayload = {
            current: safeRound(rangeTotalRevenue, 0),
            previous: safeRound(prevRev, 0),
            diff: safeRound(revDiff, 0),
            pct: safeNullableOneDecimal(revPct),
            available: true,
          };
          profDeltaPayload = {
            current: safeRound(rangeEstimatedNetProfit, 0),
            previous: safeRound(prevProfit, 0),
            diff: safeRound(profDiff, 0),
            pct: safeNullableOneDecimal(profPct),
            available: true,
          };
          effectiveComparisonLabel = `vs ${selectedTrendConfig.prevLabel}`;
        }
      }

      // Hitung ringkasan waste 30 hari terakhir secara aman
      const parsedToday = new Date(`${safeTodayYmd}T00:00:00.000Z`);
      const safeTodayMs = Number.isNaN(parsedToday.getTime()) ? Date.now() : parsedToday.getTime();
      const cutoff30 = new Date(safeTodayMs - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const safeWasteList = Array.isArray(wasteRecords) ? wasteRecords : [];
      let wasteCount30d = 0;
      let wasteValue30d = 0;
      for (const w of safeWasteList) {
        if (w && typeof w.date === 'string' && w.date >= cutoff30) {
          wasteCount30d += 1;
          wasteValue30d += Math.max(0, safeFinite(w.estimatedLoss, 0));
        }
      }

      const closedInRangeCount = activePoints.filter((p) => p.isClosed).length;
      const unclosedCompletedInRangeCount = completedActivePoints.filter((p) => !p.isClosed).length;

      const topProducts = Array.isArray(analysis?.topProducts) ? analysis.topProducts : [];
      const attentionProducts = Array.isArray(analysis?.lowMarginOrMissingHppProducts)
        ? analysis.lowMarginOrMissingHppProducts
        : [];
      const expenseBreakdown = Array.isArray(analysis?.expenseBreakdown) ? analysis.expenseBreakdown : [];
      const insights = Array.isArray(analysis?.insights) ? analysis.insights : [];
      const warnings = Array.isArray(summary.warnings) ? summary.warnings : [];

      const overviewLabel = safeText(summary.period?.label, '');
      const overviewFilterNote = overviewLabel
        ? `Filter tab Ringkasan saat ini: ${overviewLabel}; saldo kas/piutang/hutang mencerminkan posisi live per ${formatYmdShortId(safeTodayYmd)}.`
        : undefined;

      // Rangkai teks 1 baris status cakupan data yang jujur untuk UI modal
      const rangeParts: string[] = [];
      if (activePoints.length === 0) {
        rangeParts.push(
          earliestActiveMonth
            ? `Belum ada data transaksi pada ${selectedTrendConfig.shortRangeLabel} (data mulai ${formatYmShortId(earliestActiveMonth)}).`
            : `Belum ada data transaksi pada ${selectedTrendConfig.shortRangeLabel}.`
        );
      } else {
        const firstActiveInRange = activePoints[0].month;
        const lastActiveInRange = activePoints[activePoints.length - 1].month;
        rangeParts.push(
          `${selectedTrendConfig.shortRangeLabel}: ${activePoints.length}/${selectedTrendConfig.windowMonths} bln aktif (${formatYmShortId(firstActiveInRange)}–${formatYmShortId(lastActiveInRange)})`
        );
        if (emptyPoints.length > 0) {
          rangeParts.push(`${emptyPoints.length} bln kosong tidak dianalisis`);
        }
        if (partialPoint) {
          rangeParts.push(
            `${formatYmShortId(partialPoint.month)} berjalan s/d ${formatYmdShortId(safeTodayYmd)} (dikecualikan dari bulan tersepi)`
          );
        }
      }

      const payload: OwnerNalaDigestPayload = {
        context: {
          branchId: activeBranchId || null,
          branchName: safeText(activeBranchName, 'Cabang Aktif') || 'Cabang Aktif',
          storeName: storeName || undefined,
          ownerName: ownerName || undefined,
          scope,
          periodKey,
          periodLabel: selectedTrendConfig.rangeLabel,
          startYmd: selectedTrendConfig.startYmd,
          endYmd: selectedTrendConfig.endYmd,
          comparisonLabel: effectiveComparisonLabel,
          analysisWindowMonths: selectedTrendConfig.windowMonths,
          trendPreset: selectedTrendConfig.preset,
          trendYear: selectedTrendConfig.year,
          trendRangeLabel: selectedTrendConfig.rangeLabel,
          overviewFilterNote,
          includeLegacy: true,
          dataSourceLabel: dataSourceLabel || undefined,
          todayYmd: safeTodayYmd,
        },
        dataCoverageMeta: {
          isFullHistoryLoaded: Boolean(isFullHistoryLoaded),
          loadedCutoffYmd: loadedCutoffYmd || undefined,
          isHppLimitedTo30Days: Boolean(isHppLimitedTo30Days || breakdownLimited),
          isBreakdownLimitedTo30Days: breakdownLimited,
          hppSnapshotCoveragePct: safeOneDecimal(summary.dataSources?.hppSnapshotCoveragePct, 0),
          missingHppProductCount: Math.max(
            0,
            Math.trunc(safeFinite(summary.dataSources?.missingHppProductCount, 0))
          ),
          closedMonthsCount: closedInRangeCount,
          unclosedCompletedMonthsCount: unclosedCompletedInRangeCount,
          totalCoveredMonths: activePoints.length,
          isUsingServerMonthlySummary: Boolean(
            Array.isArray(analyticsInput.serverMonthlySummary?.months) &&
              analyticsInput.serverMonthlySummary.months.length > 0
          ),
          hasLegacyData: Boolean(
            summary.dataSources?.hasLegacyData || rangeLegacyRevenue > 0
          ),
          hasPartialRangeSkippedLegacy: Boolean(summary.dataSources?.hasPartialRangeSkippedLegacy),
          earliestActiveMonth,
          latestActiveMonth,
          activeMonthsInRangeCount: activePoints.length,
          completedActiveMonthsInRangeCount: completedActivePoints.length,
          emptyMonthsInRangeCount: emptyPoints.length,
          partialOngoingMonth: partialPoint?.month,
          partialOngoingCutoffYmd: partialPoint ? safeTodayYmd : undefined,
          isSelectedTrendPartial,
        },
        executiveKpis: {
          totalRevenue: safeRound(rangeTotalRevenue, 0),
          systemRevenue: safeRound(rangeSystemRevenue, 0),
          legacyRevenue: safeRound(rangeLegacyRevenue, 0),
          orderCount: rangeOrderCount,
          revenueDelta: revDeltaPayload,
          estimatedNetProfit: safeRound(rangeEstimatedNetProfit, 0),
          netMarginPct: safeOneDecimal(rangeNetMarginPct, 0),
          profitDelta: profDeltaPayload,
          totalCosts: safeRound(rangeTotalCosts, 0),
          materialSpendTotal: safeRound(rangeMaterialSpendTotal, 0),
          systemHpp: safeRound(rangeSystemHpp, 0),
          materialSpendVsHppDiff: safeRound(rangeMaterialSpendVsHppDiff, 0),
          hppNormalizedNetProfit: safeRound(rangeHppNormalizedNetProfit, 0),
          capexAssetPurchases: safeRound(rangeCapexAssetPurchases, 0),
          monthlyProvisionTotal: safeRound(monthlyProvisionTotal, 0),
          periodProvisionAmount: safeRound(rangePeriodProvisionAmount, 0),
          profitAfterProvision: safeRound(rangeProfitAfterProvision, 0),
        },
        cashAndWorkingCapital: {
          currentLiquidCash: safeRound(summary.cash?.currentLiquidCash, 0),
          cashDrawerBalance: safeRound(summary.cash?.cashDrawerBalance, 0),
          totalBankBalance: safeRound(summary.cash?.totalBankBalance, 0),
          ownerHoldBalance: safeRound(summary.cash?.ownerHoldBalance, 0),
          periodInflow: safeRound(rangeCashInflow, 0),
          periodOutflow: safeRound(rangeCashOutflow, 0),
          periodNetMutation: safeRound(rangeNetCashMutation, 0),
          activeReceivables: safeRound(summary.receivables?.currentActiveReceivables, 0),
          overdueReceivablesAmount: safeRound(summary.receivables?.overdueAmount, 0),
          overdueReceivablesCount: Math.max(
            0,
            Math.trunc(safeFinite(summary.receivables?.overdueCount, 0))
          ),
          unprocessedOrdersAmount: safeRound(summary.receivables?.unprocessedOrdersAmount, 0),
          unprocessedOrdersCount: Math.max(
            0,
            Math.trunc(safeFinite(summary.receivables?.unprocessedOrdersCount, 0))
          ),
          collectionRatePct: safeOneDecimal(analysis?.receivablesAndDebts?.collectionRatePct, 0),
          currentTotalDebts: safeRound(summary.debts?.currentTotalDebts, 0),
          supplierDebt: safeRound(summary.debts?.supplierDebt, 0),
          bankAndManualDebt: safeRound(summary.debts?.bankAndManualDebt, 0),
          ownerObligations: safeRound(summary.debts?.ownerObligations, 0),
          monthlyBankCommitment: safeRound(summary.debts?.monthlyBankCommitment, 0),
          workingCapitalExclInventory: safeRound(
            analysis?.workingCapital?.workingCapitalExclInventory,
            0
          ),
          ...(cumulativeRecap
            ? {
                netWorth: safeRound(cumulativeRecap.netWorth, 0),
                totalAllAssets: safeRound(cumulativeRecap.totalAllAssets, 0),
                totalCapitalInjected: safeRound(cumulativeRecap.totalCapitalInjected, 0),
                totalOwnerBonusAndPrive: safeRound(cumulativeRecap.totalOwnerBonusAndPrive, 0),
              }
            : {}),
        },
        crossPeriodTrendCompact: trendPoints,
        topOperationalSignals: {
          topProducts: topProducts.slice(0, 5).map((p) => ({
            name: safeText(p?.productName, 'Produk'),
            revenue: safeRound(p?.netRevenue, 0),
            marginPct: safeOneDecimal(p?.marginPct, 0),
            sharePct: safeOneDecimal(p?.revenueSharePct, 0),
            hasMissingHpp: Boolean(p?.hasMissingHpp),
          })),
          attentionProducts: attentionProducts.slice(0, 5).map((p) => ({
            name: safeText(p?.productName, 'Produk'),
            revenue: safeRound(p?.netRevenue, 0),
            marginPct: safeOneDecimal(p?.marginPct, 0),
            sharePct: safeOneDecimal(p?.revenueSharePct, 0),
            hasMissingHpp: Boolean(p?.hasMissingHpp),
          })),
          topExpenseCategories: expenseBreakdown.slice(0, 5).map((e) => ({
            category: safeText(e?.category, 'Biaya Operasional'),
            amount: safeRound(e?.amount, 0),
            shareOfCostPct: safeOneDecimal(e?.shareOfTotalCostPct, 0),
            momPct: safeNullableOneDecimal(e?.momPct),
          })),
          ...(wasteCount30d > 0
            ? { wasteCount30d, wasteValue30d: safeRound(wasteValue30d, 0) }
            : {}),
          existingInsights: insights.slice(0, 5).map((ins) => ({
            severity: safeText(ins?.severity, 'info'),
            title: safeText(ins?.title, ''),
            observation: safeText(ins?.observation, '').slice(0, 160),
          })),
          existingWarnings: warnings.slice(0, 5).map((w) => ({
            severity: safeText(w?.severity, 'info'),
            title: safeText(w?.title, ''),
          })),
        },
      };

      const digestHash = buildStableClientHash(JSON.stringify(payload));
      const key = `${activeBranchId || 'default'}:${selectedTrendConfig.preset}:${selectedTrendConfig.year}:${digestHash}`;
      return {
        digest: payload,
        clientCacheKey: key,
        isBreakdownLimitedTo30Days: breakdownLimited,
        digestBuildError: '',
        rangeCoverageBanner: rangeParts.join(' · '),
        hasActiveDataInSelectedRange: activePoints.length > 0,
      };
    } catch (err: unknown) {
      console.error('[OwnerNalaAnalystModal] Gagal merangkum digest:', err);
      return {
        digest: null as OwnerNalaDigestPayload | null,
        clientCacheKey: '',
        isBreakdownLimitedTo30Days: false,
        digestBuildError: `Ringkasan angka periode ini belum siap dibaca oleh ${aiLabels.baseName}. Coba segarkan rekap lalu buka lagi.`,
        rangeCoverageBanner: '',
        hasActiveDataInSelectedRange: false,
      };
    }
  }, [
    isOpen,
    analyticsInput,
    selectedTrendConfig,
    currentYm,
    activeMonthsSet,
    earliestActiveMonth,
    latestActiveMonth,
    isDemoMode,
    isFullHistoryLoaded,
    loadedCutoffYmd,
    summary,
    safeTodayYmd,
    wasteRecords,
    activeBranchId,
    activeBranchName,
    storeName,
    ownerName,
    scope,
    periodKey,
    dataSourceLabel,
    isHppLimitedTo30Days,
    monthlyProvisionTotal,
    cumulativeRecap,
  ]);

  const resolveBearerToken = async (): Promise<string | null> => {
    if (isDemoMode) return null;
    if (getAccessToken) {
      return await getAccessToken();
    }
    if (!supabase) return null;
    const { data } = await supabase.auth.getSession();
    return data?.session?.access_token || null;
  };

  // Saat modal dibuka: cek cache sesi lokal + status kuota/entitlement ringan (TANPA memanggil Gemini)
  useEffect(() => {
    if (!isOpen) {
      abortRef.current?.abort();
      analyzeAbortRef.current?.abort();
      followUpAbortRef.current?.abort();
      if (analyzeTimeoutRef.current !== null) {
        window.clearTimeout(analyzeTimeoutRef.current);
        analyzeTimeoutRef.current = null;
      }
      if (followUpTimeoutRef.current !== null) {
        window.clearTimeout(followUpTimeoutRef.current);
        followUpTimeoutRef.current = null;
      }
      return;
    }

    setAnalyzeError('');
    setFollowUpError('');

    if (clientCacheKey) {
      const localCached = readClientSessionCache(clientCacheKey);
      if (localCached) {
        setReport(localCached.report);
        setSessionId(localCached.sessionId);
        setGeneratedAt(localCached.generatedAt);
        setFollowUps(localCached.followUps || []);
        setIsFromCache(true);
      } else {
        setReport(null);
        setSessionId('');
        setGeneratedAt('');
        setFollowUps([]);
        setIsFromCache(false);
      }
    }

    if (isDemoMode || !isTenantOwner) {
      setStatusInfo(null);
      setStatusError('');
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;

    const loadStatus = async () => {
      setIsLoadingStatus(true);
      setStatusError('');
      try {
        const token = await resolveBearerToken();
        if (controller.signal.aborted) return;
        if (!token) {
          setStatusError('Sesi login tidak ditemukan. Silakan masuk ulang.');
          return;
        }
        const query = activeBranchId ? `?branchId=${encodeURIComponent(activeBranchId)}` : '';
        const res = await fetch(`/api/owner/ai-analyst/status${query}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        const body = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;
        if (!res.ok) {
          const cleanStatusErr = sanitizeUserFacingErrorText(safeText(body?.error, ''));
          setStatusError(
            cleanStatusErr || 'Tidak dapat memeriksa status layanan saat ini. Silakan buka ulang panel ini.'
          );
          return;
        }
        const typed = body as OwnerNalaStatusResponse;
        setStatusInfo(typed);
        const cleanQuota = normalizeClientQuota(typed?.quota);
        if (cleanQuota) setQuota(cleanQuota);
      } catch (err: unknown) {
        if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
          return;
        }
        setStatusError(
          'Tidak dapat memeriksa status layanan saat ini. Periksa koneksi internet Anda lalu buka ulang panel ini.'
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingStatus(false);
        }
      }
    };

    void loadStatus();
    return () => {
      controller.abort();
    };
  }, [isOpen, clientCacheKey, isDemoMode, isTenantOwner, activeBranchId]);

  // Bersihkan request analisis / tanya lanjutan yang sedang berjalan saat modal unmount
  useEffect(() => {
    return () => {
      analyzeAbortRef.current?.abort();
      followUpAbortRef.current?.abort();
      if (analyzeTimeoutRef.current !== null) {
        window.clearTimeout(analyzeTimeoutRef.current);
        analyzeTimeoutRef.current = null;
      }
      if (followUpTimeoutRef.current !== null) {
        window.clearTimeout(followUpTimeoutRef.current);
        followUpTimeoutRef.current = null;
      }
    };
  }, []);

  if (!isOpen) return null;

  const canRunAnalyze =
    !isDemoMode &&
    isTenantOwner &&
    Boolean(digest) &&
    hasActiveDataInSelectedRange &&
    !digestBuildError &&
    !isAnalyzing &&
    !isSubmittingFollowUp &&
    (statusInfo ? Boolean(statusInfo.canUse) : !isLoadingStatus && !statusError);

  const safeFollowUps = Array.isArray(followUps) ? followUps : [];
  const remainingFollowUps = Math.max(0, OWNER_NALA_MAX_FOLLOW_UPS_PER_SESSION - safeFollowUps.length);

  const handleRunAnalysis = async (forceRefresh = false) => {
    if (isDemoMode || !isTenantOwner || !digest || !hasActiveDataInSelectedRange || isAnalyzing) return;

    if (!forceRefresh && clientCacheKey) {
      const localCached = readClientSessionCache(clientCacheKey);
      if (localCached) {
        setReport(localCached.report);
        setSessionId(localCached.sessionId);
        setGeneratedAt(localCached.generatedAt);
        setFollowUps(localCached.followUps || []);
        setIsFromCache(true);
        setAnalyzeError('');
        return;
      }
    }

    analyzeAbortRef.current?.abort();
    if (analyzeTimeoutRef.current !== null) {
      window.clearTimeout(analyzeTimeoutRef.current);
      analyzeTimeoutRef.current = null;
    }

    const controller = new AbortController();
    analyzeAbortRef.current = controller;
    let didTimeout = false;

    analyzeTimeoutRef.current = window.setTimeout(() => {
      didTimeout = true;
      controller.abort();
    }, ANALYZE_REQUEST_TIMEOUT_MS);

    setIsAnalyzing(true);
    setAnalyzeError('');
    setFollowUpError('');

    try {
      const token = await resolveBearerToken();
      if (controller.signal.aborted) return;
      if (!token) {
        setAnalyzeError('Sesi login tidak ditemukan atau telah berakhir. Silakan muat ulang halaman atau masuk kembali.');
        return;
      }

      const reqBody: OwnerNalaAnalyzeRequest = {
        branchId: activeBranchId || null,
        mode: 'initial',
        forceRefresh,
        digest,
      };

      const res = await fetch('/api/owner/ai-analyst/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(reqBody),
        signal: controller.signal,
      });

      const { body, isJson, status } = await parseJsonResponseSafely(res);
      if (controller.signal.aborted) return;

      const cleanQuota = normalizeClientQuota(body?.quota);
      if (cleanQuota) {
        setQuota(cleanQuota);
      }

      if (!res.ok || !body?.ok) {
        // Pertahankan laporan cache sebelumnya tetap tampil di bawah banner error
        setAnalyzeError(
          formatHttpOrApiErrorMessage({
            status,
            body,
            isJson,
            context: 'initial',
            assistantName: aiLabels.ownerAnalystTitle,
          })
        );
        return;
      }

      const cleanReport = normalizeClientReport(body?.report);
      if (!cleanReport) {
        // Pertahankan laporan tersimpan sebelumnya bila struktur laporan baru tidak lengkap
        setAnalyzeError(
          'Hasil analisis dari layanan belum lengkap saat ini. Hasil sebelumnya tetap aman—silakan coba Analisis Ulang sebentar lagi.'
        );
        return;
      }

      const typed = body as unknown as OwnerNalaAnalyzeResponse;
      const nextSessionId = safeText(typed.sessionId, `nala-${Date.now()}`);
      const nextGeneratedAt = safeText(typed.generatedAt, new Date().toISOString());

      setAnalyzeError('');
      setReport(cleanReport);
      setSessionId(nextSessionId);
      setGeneratedAt(nextGeneratedAt);
      setIsFromCache(Boolean(typed.cached));
      setFollowUps([]);
      setFollowUpInput('');

      if (clientCacheKey) {
        writeClientSessionCache(clientCacheKey, {
          expiresAt: Date.now() + OWNER_NALA_CACHE_TTL_MS,
          sessionId: nextSessionId,
          generatedAt: nextGeneratedAt,
          cacheKeyFingerprint: safeText(typed.cacheKeyFingerprint, ''),
          report: cleanReport,
          followUps: [],
        });
      }
    } catch (err: unknown) {
      const isAbort =
        controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError');
      if (isAbort && !didTimeout) {
        return;
      }
      setAnalyzeError(
        formatNetworkOrTimeoutError(err, didTimeout, 'initial', aiLabels.ownerAnalystTitle)
      );
    } finally {
      if (analyzeTimeoutRef.current !== null) {
        window.clearTimeout(analyzeTimeoutRef.current);
        analyzeTimeoutRef.current = null;
      }
      if (analyzeAbortRef.current === controller) {
        analyzeAbortRef.current = null;
      }
      setIsAnalyzing(false);
    }
  };

  const handleSubmitFollowUp = async (customQuestion?: string) => {
    if (isDemoMode || !isTenantOwner || !digest || !report || !sessionId || isSubmittingFollowUp) return;
    if (remainingFollowUps <= 0) return;

    const cleanQuestion = safeText(customQuestion ?? followUpInput, '')
      .trim()
      .slice(0, OWNER_NALA_MAX_FOLLOW_UP_CHARS);
    if (cleanQuestion.length < 3) {
      setFollowUpError('Tuliskan pertanyaan singkat minimal 3 karakter.');
      return;
    }

    followUpAbortRef.current?.abort();
    if (followUpTimeoutRef.current !== null) {
      window.clearTimeout(followUpTimeoutRef.current);
      followUpTimeoutRef.current = null;
    }

    const controller = new AbortController();
    followUpAbortRef.current = controller;
    let didTimeout = false;

    followUpTimeoutRef.current = window.setTimeout(() => {
      didTimeout = true;
      controller.abort();
    }, ANALYZE_REQUEST_TIMEOUT_MS);

    setIsSubmittingFollowUp(true);
    setFollowUpError('');

    try {
      const token = await resolveBearerToken();
      if (controller.signal.aborted) return;
      if (!token) {
        setFollowUpError('Sesi login tidak ditemukan atau telah berakhir. Silakan muat ulang halaman atau masuk kembali.');
        return;
      }

      const reqBody: OwnerNalaAnalyzeRequest = {
        branchId: activeBranchId || null,
        mode: 'follow_up',
        digest,
        followUp: {
          sessionId,
          question: cleanQuestion,
          previousHeadline: safeText(report.headline, ''),
          previousSummary: safeText(report.strategyAndNumbers?.summary, '').slice(0, 450),
          turnIndex: safeFollowUps.length + 1,
        },
      };

      const res = await fetch('/api/owner/ai-analyst/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(reqBody),
        signal: controller.signal,
      });

      const { body, isJson, status } = await parseJsonResponseSafely(res);
      if (controller.signal.aborted) return;

      const cleanQuota = normalizeClientQuota(body?.quota);
      if (cleanQuota) {
        setQuota(cleanQuota);
      }

      if (!res.ok || !body?.ok) {
        setFollowUpError(
          formatHttpOrApiErrorMessage({
            status,
            body,
            isJson,
            context: 'follow_up',
            assistantName: aiLabels.ownerAnalystTitle,
          })
        );
        return;
      }

      const cleanFollowUp = normalizeClientFollowUp(body?.followUpAnswer);
      if (!cleanFollowUp) {
        setFollowUpError(
          'Jawaban lanjutan dari layanan belum lengkap saat ini. Silakan coba kirim ulang sebentar lagi.'
        );
        return;
      }

      const typed = body as unknown as OwnerNalaAnalyzeResponse;
      const nextFollowUps = [...safeFollowUps, cleanFollowUp];
      setFollowUpError('');
      setFollowUps(nextFollowUps);
      setFollowUpInput('');

      if (clientCacheKey) {
        writeClientSessionCache(clientCacheKey, {
          expiresAt: Date.now() + OWNER_NALA_CACHE_TTL_MS,
          sessionId,
          generatedAt: generatedAt || safeText(typed.generatedAt, new Date().toISOString()),
          cacheKeyFingerprint: safeText(typed.cacheKeyFingerprint, ''),
          report,
          followUps: nextFollowUps,
        });
      }
    } catch (err: unknown) {
      const isAbort =
        controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError');
      if (isAbort && !didTimeout) {
        return;
      }
      setFollowUpError(
        formatNetworkOrTimeoutError(err, didTimeout, 'follow_up', aiLabels.ownerAnalystTitle)
      );
    } finally {
      if (followUpTimeoutRef.current !== null) {
        window.clearTimeout(followUpTimeoutRef.current);
        followUpTimeoutRef.current = null;
      }
      if (followUpAbortRef.current === controller) {
        followUpAbortRef.current = null;
      }
      setIsSubmittingFollowUp(false);
    }
  };

  const handleLoadFullHistoryInsideModal = async () => {
    if (!onLoadFullHistory || isLoadingFullHistory) return;
    setIsLoadingFullHistory(true);
    try {
      await onLoadFullHistory();
    } finally {
      setIsLoadingFullHistory(false);
    }
  };

  const has30DayLimitation = Boolean(isHppLimitedTo30Days || isBreakdownLimitedTo30Days);
  const periodLabelDisplay = selectedTrendConfig.shortRangeLabel;
  const unavailablePresetsSummary = TREND_PRESET_LIST.filter(
    (item) => !presetAvailabilityMap[item.id]?.isAvailable
  )
    .map((item) => `${item.label} ${effectiveTrendYear}: ${presetAvailabilityMap[item.id]?.disabledReason}`)
    .slice(0, 2)
    .join(' · ');

  const safeHighlights = Array.isArray(report?.strategyAndNumbers?.keyHighlights)
    ? report.strategyAndNumbers.keyHighlights
    : [];
  const safePriorityActions = Array.isArray(report?.priorityActions) ? report.priorityActions : [];
  const safeSuggestedFollowUps = Array.isArray(report?.suggestedFollowUps) ? report.suggestedFollowUps : [];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="nala-owner-analyst-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 bg-gradient-to-r from-indigo-50 via-white to-pink-50 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm">
              <SparklesIcon className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 id="nala-owner-analyst-title" className="text-base font-bold text-slate-900">
                  {aiLabels.ownerAnalystTitle}
                </h3>
                <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 text-[11px] font-semibold">
                  Sesuai Permintaan · Hanya Baca
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-0.5">
                Ahli strategi, mentor &amp; motivator bisnis · Cabang{' '}
                <strong className="text-slate-800">{activeBranchName || 'Aktif'}</strong> ·{' '}
                <strong className="text-slate-800">{periodLabelDisplay}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            aria-label={`Tutup panel ${aiLabels.ownerAnalystTitle}`}
          >
            <XMarkIcon className="h-5 w-5" />
          </button>
        </div>

        {/* Body scrollable */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Guardrail Mode Demo */}
          {isDemoMode ? (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
              <LockClosedIcon className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-900 space-y-1">
                <p className="font-bold text-sm">Mode Demo Terisolasi</p>
                <p className="leading-relaxed">
                  {aiLabels.ownerAnalystTitle} dinonaktifkan pada Mode Demo agar sesi simulasi tetap terisolasi penuh dan tidak memakai kuota layanan produksi.
                </p>
              </div>
            </div>
          ) : !isTenantOwner ? (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 flex items-start gap-3">
              <LockClosedIcon className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
              <div className="text-xs text-rose-900 space-y-1">
                <p className="font-bold text-sm">Khusus Akun Owner Utama</p>
                <p className="leading-relaxed">
                  Fitur {aiLabels.ownerAnalystTitle} hanya dapat dijalankan oleh akun Owner utama toko karena membaca ringkasan laba bersih, kas likuid, dan strategi keuangan menyeluruh.
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Bar Kontrol Jenis Tren, Tahun, Status Kuota, & Tombol Aksi */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-white p-0.5">
                      {TREND_PRESET_LIST.map((item) => {
                        const avail = presetAvailabilityMap[item.id];
                        const isSelected = trendPreset === item.id;
                        const isDisabled = isAnalyzing || !avail?.isAvailable;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            disabled={isDisabled}
                            title={
                              avail?.isAvailable
                                ? `${item.label} (${item.subLabel})`
                                : `${item.label} ${effectiveTrendYear} tidak tersedia: ${avail?.disabledReason || 'Belum ada data'}`
                            }
                            onClick={() => setTrendPreset(item.id)}
                            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                              isSelected
                                ? 'bg-indigo-600 text-white'
                                : avail?.isAvailable
                                ? 'text-slate-600 hover:bg-slate-100'
                                : 'text-slate-400 bg-slate-50/70 line-through cursor-not-allowed opacity-65'
                            }`}
                          >
                            {item.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="inline-flex items-center gap-1.5">
                      <label htmlFor="nala-trend-year-select" className="text-xs font-semibold text-slate-600">
                        Tahun:
                      </label>
                      <select
                        id="nala-trend-year-select"
                        value={effectiveTrendYear}
                        disabled={isAnalyzing}
                        onChange={(e) => setTrendYear(e.target.value)}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 disabled:opacity-60"
                      >
                        {availableTrendYears.map((yr) => (
                          <option key={yr} value={yr}>
                            {yr}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {quota && (
                      <span
                        className="px-2.5 py-1 rounded-md bg-white border border-slate-200 text-[11px] font-semibold text-slate-700 tabular-nums"
                        title={quota.resetNote}
                      >
                        Sisa kuota hari ini: {quota.remainingToday}/{quota.dailyLimit}
                      </span>
                    )}
                    {report ? (
                      <button
                        type="button"
                        disabled={!canRunAnalyze}
                        onClick={() => void handleRunAnalysis(true)}
                        className="px-3 py-1.5 rounded-lg border border-indigo-300 bg-white text-indigo-700 hover:bg-indigo-50 text-xs font-semibold disabled:opacity-50 transition-colors"
                      >
                        {isAnalyzing ? 'Menganalisis...' : 'Analisis Ulang'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!canRunAnalyze}
                        onClick={() => void handleRunAnalysis(false)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm disabled:opacity-50 transition-colors"
                      >
                        <SparklesIcon className="h-3.5 w-3.5" />
                        <span>
                          {isAnalyzing ? `${aiLabels.baseName} sedang menganalisis...` : 'Analisis Sekarang'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Strip Kejujuran Cakupan Rentang & Batas 30 Hari */}
                <div className="space-y-1.5 pt-2 border-t border-slate-200/80 text-[11px] text-slate-600">
                  {rangeCoverageBanner && (
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="font-medium text-slate-700">{rangeCoverageBanner}</span>
                      {unavailablePresetsSummary && (
                        <span className="text-[10px] text-slate-500">{unavailablePresetsSummary}</span>
                      )}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <ShieldCheckIcon className="h-4 w-4 text-emerald-600 shrink-0" />
                      <span>
                        {has30DayLimitation
                          ? 'Rekap bulanan & saldo kas live terbaca lintas periode; rincian produk/HPP & kategori biaya mencakup ~30 hari terakhir (Mode Hemat).'
                          : 'Rekap bulanan, posisi kas live, dan rincian produk/biaya terbaca penuh sesuai rentang terpilih.'}
                      </span>
                    </div>
                    {has30DayLimitation && onLoadFullHistory && (
                      <button
                        type="button"
                        disabled={isLoadingFullHistory || isAnalyzing}
                        onClick={handleLoadFullHistoryInsideModal}
                        className="text-indigo-700 hover:text-indigo-900 font-semibold underline whitespace-nowrap disabled:opacity-50"
                      >
                        {isLoadingFullHistory ? 'Memuat riwayat...' : 'Muat Riwayat Penuh'}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {digestBuildError && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
                  <ExclamationTriangleIcon className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>{digestBuildError}</span>
                </div>
              )}

              {/* Status Akses Terkunci (Kill-Switch / Entitlement) */}
              {isLoadingStatus && !statusInfo && (
                <div className="text-xs text-slate-500 px-1">
                  Memeriksa akses &amp; kuota layanan {aiLabels.ownerAnalystTitle}...
                </div>
              )}

              {statusError && (
                <div className="bg-rose-50 border border-rose-200 rounded-xl p-3.5 text-xs text-rose-800 flex items-start gap-2.5">
                  <ExclamationTriangleIcon className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{statusError}</span>
                </div>
              )}

              {statusInfo && !statusInfo.canUse && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
                  <LockClosedIcon className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                  <div className="text-xs text-amber-900 space-y-1">
                    <p className="font-bold text-sm">Akses {aiLabels.ownerAnalystTitle} Belum Aktif</p>
                    <p className="leading-relaxed">{statusInfo.lockMessage}</p>
                  </div>
                </div>
              )}

              {analyzeError && (
                <div className="bg-rose-50 border border-rose-200 rounded-xl p-3.5 text-xs text-rose-800 flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5">
                    <ExclamationTriangleIcon className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{analyzeError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAnalyzeError('')}
                    className="p-0.5 rounded text-rose-500 hover:text-rose-800 hover:bg-rose-100 transition-colors shrink-0"
                    aria-label="Tutup pemberitahuan"
                    title="Tutup pemberitahuan"
                  >
                    <XMarkIcon className="h-4 w-4" />
                  </button>
                </div>
              )}

              {/* Empty State Sebelum Klik Analisis */}
              {!report && !isAnalyzing && !digestBuildError && (!statusInfo || statusInfo.canUse) && (
                <div className="border border-dashed border-slate-300 rounded-xl p-6 text-center space-y-2.5 bg-white">
                  <div className="mx-auto h-11 w-11 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center">
                    <SparklesIcon className="h-6 w-6" />
                  </div>
                  <h4 className="text-sm font-bold text-slate-900">
                    {hasActiveDataInSelectedRange
                      ? `Siap Membaca Ringkasan ${selectedTrendConfig.rangeLabel}`
                      : `Belum Ada Data untuk ${selectedTrendConfig.shortRangeLabel}`}
                  </h4>
                  <p className="text-xs text-slate-600 max-w-lg mx-auto leading-relaxed">
                    {hasActiveDataInSelectedRange
                      ? `${aiLabels.baseName} hanya bekerja saat Anda klik Analisis Sekarang. Hanya ringkasan angka aktual yang tersedia yang dibaca (tanpa mengarang bulan kosong, hemat kuota, otomatis tersimpan selama sesi ini), dan ${aiLabels.baseName} tidak pernah mengubah data atau transaksi secara otomatis.`
                      : `Pilih jenis tren atau tahun yang memiliki rekap transaksi agar ${aiLabels.baseName} dapat menyusun analisis berbasis fakta data.`}
                  </p>
                  <div className="pt-1">
                    <button
                      type="button"
                      disabled={!canRunAnalyze}
                      onClick={() => void handleRunAnalysis(false)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm disabled:opacity-50 transition-colors"
                    >
                      <SparklesIcon className="h-4 w-4" />
                      <span>Analisis Sekarang</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Loading Skeleton saat Analisis Berjalan */}
              {isAnalyzing && (
                <div className="bg-indigo-50/60 border border-indigo-200 rounded-xl p-5 space-y-3 animate-pulse">
                  <div className="flex items-center gap-2 text-xs font-semibold text-indigo-800">
                    <SparklesIcon className="h-4 w-4" />
                    <span>
                      {aiLabels.baseName} sedang menyusun evaluasi {selectedTrendConfig.shortRangeLabel}, prioritas aksi, dan catatan mentor...
                    </span>
                  </div>
                  <div className="h-3 bg-indigo-200/70 rounded w-3/4" />
                  <div className="h-3 bg-indigo-200/60 rounded w-full" />
                  <div className="h-3 bg-indigo-200/50 rounded w-5/6" />
                </div>
              )}

              {/* Hasil 3 Blok Terstruktur */}
              {report && !isAnalyzing && (
                <div className="space-y-4">
                  {/* Headline & Status Cache */}
                  <div className="bg-slate-900 text-white rounded-xl p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-indigo-300 uppercase tracking-wide">
                        Ringkasan Utama {aiLabels.baseName} · {selectedTrendConfig.shortRangeLabel}
                      </span>
                      <div className="flex items-center gap-2">
                        {isFromCache && (
                          <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-200 font-semibold">
                            Tersimpan di Sesi · Hemat Kuota
                          </span>
                        )}
                        {generatedAt && formatTimeWib(generatedAt) && (
                          <span className="text-slate-300">
                            Diperbarui {formatTimeWib(generatedAt)} WIB
                          </span>
                        )}
                      </div>
                    </div>
                    <p className="text-sm sm:text-base font-bold leading-snug">{report.headline}</p>
                    <p className="text-[11px] text-slate-300 leading-relaxed border-t border-slate-700/80 pt-2">
                      Catatan cakupan data: {report.dataCaveatNotice}
                    </p>
                  </div>

                  {/* BLOK 1: STRATEGI & ANGKA */}
                  <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-slate-900">1. Strategi &amp; Angka</h4>
                      <span className="text-[11px] font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded">
                        {selectedTrendConfig.shortRangeLabel}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                      {report.strategyAndNumbers?.summary || ''}
                    </p>
                    {safeHighlights.length > 0 && (
                      <ul className="space-y-1.5 text-xs text-slate-700">
                        {safeHighlights.map((item, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <CheckCircleIcon className="h-4 w-4 text-indigo-600 shrink-0 mt-0.5" />
                            <span className="leading-relaxed">{item}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {report.strategyAndNumbers?.profitVsCashNote && (
                      <div className="bg-cyan-50/70 border border-cyan-200 rounded-lg p-3 text-xs text-cyan-950">
                        <span className="font-bold">Laba Akrual vs Kas Riil: </span>
                        <span className="leading-relaxed">{report.strategyAndNumbers.profitVsCashNote}</span>
                      </div>
                    )}
                  </section>

                  {/* BLOK 2: SARAN AKSI PRIORITAS */}
                  <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-slate-900">2. Saran Aksi Prioritas</h4>
                      <span className="text-[11px] text-slate-500">
                        Keputusan penuh di tangan Owner (tanpa auto-eksekusi)
                      </span>
                    </div>
                    <div className="space-y-2.5">
                      {safePriorityActions.map((act, idx) => (
                        <div
                          key={`${act.priority}-${idx}`}
                          className="border border-slate-200 rounded-lg p-3 bg-slate-50/60 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="h-5 w-5 rounded-md bg-pink-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                                {act.priority || idx + 1}
                              </span>
                              <p className="text-xs sm:text-sm font-bold text-slate-900">{act.title}</p>
                            </div>
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
                              {act.targetArea}
                            </span>
                          </div>
                          {act.rationale && (
                            <p className="text-xs text-slate-700 leading-relaxed pl-7">{act.rationale}</p>
                          )}
                          {act.expectedImpact && (
                            <p className="text-[11px] text-emerald-800 font-medium pl-7">
                              Dampak yang diharapkan: {act.expectedImpact}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* BLOK 3: MENTOR & MOTIVATOR */}
                  <section className="bg-gradient-to-br from-amber-50/80 via-white to-pink-50/70 border border-amber-200 rounded-xl p-4 space-y-2.5">
                    <h4 className="text-sm font-bold text-slate-900">3. Mentor &amp; Motivator</h4>
                    <div className="space-y-2 text-xs text-slate-700 leading-relaxed">
                      {report.mentorAndMotivator?.appreciation && (
                        <p>
                          <strong className="text-slate-900">Apresiasi: </strong>
                          {report.mentorAndMotivator.appreciation}
                        </p>
                      )}
                      {report.mentorAndMotivator?.mentorPerspective && (
                        <p>
                          <strong className="text-slate-900">Sudut Pandang Mentor: </strong>
                          {report.mentorAndMotivator.mentorPerspective}
                        </p>
                      )}
                      {report.mentorAndMotivator?.motivationNote && (
                        <div className="bg-white/90 border border-amber-200/90 rounded-lg p-3 text-slate-800 font-medium italic">
                          &ldquo;{report.mentorAndMotivator.motivationNote}&rdquo;
                        </div>
                      )}
                    </div>
                  </section>

                  {/* OPSI TANYA LANJUTAN SINGKAT */}
                  <section className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                        Tanya Lanjutan Singkat
                      </h4>
                      <span className="text-[11px] font-semibold text-slate-600 tabular-nums">
                        Sisa {remainingFollowUps}/{OWNER_NALA_MAX_FOLLOW_UPS_PER_SESSION} sesi ini
                      </span>
                    </div>

                    {/* Jawaban Lanjutan Sebelumnya */}
                    {safeFollowUps.length > 0 && (
                      <div className="space-y-2.5">
                        {safeFollowUps.map((fu, idx) => {
                          const safeKeyPoints = Array.isArray(fu?.keyPoints) ? fu.keyPoints : [];
                          return (
                            <div key={idx} className="bg-white border border-slate-200 rounded-lg p-3 space-y-2">
                              <p className="text-xs font-bold text-indigo-800">Q: {fu.question}</p>
                              <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-line">
                                {fu.answer}
                              </p>
                              {safeKeyPoints.length > 0 && (
                                <ul className="space-y-1 text-xs text-slate-700 pl-1">
                                  {safeKeyPoints.map((kp, kIdx) => (
                                    <li key={kIdx} className="flex items-start gap-1.5">
                                      <span className="text-indigo-600 font-bold">•</span>
                                      <span>{kp}</span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                              {fu.cautionNote && (
                                <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                                  {fu.cautionNote}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {remainingFollowUps > 0 ? (
                      <>
                        {/* Pilihan Pertanyaan Cepat */}
                        {safeSuggestedFollowUps.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {safeSuggestedFollowUps.map((sug, idx) => (
                              <button
                                key={idx}
                                type="button"
                                disabled={isSubmittingFollowUp}
                                onClick={() => setFollowUpInput(safeText(sug, '').slice(0, OWNER_NALA_MAX_FOLLOW_UP_CHARS))}
                                className="text-left px-2.5 py-1 rounded-md border border-indigo-200 bg-white hover:bg-indigo-50 text-[11px] text-indigo-800 font-medium transition-colors disabled:opacity-50"
                              >
                                {sug}
                              </button>
                            ))}
                          </div>
                        )}

                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleSubmitFollowUp();
                          }}
                          className="space-y-1.5"
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={followUpInput}
                              onChange={(e) => setFollowUpInput(e.target.value.slice(0, OWNER_NALA_MAX_FOLLOW_UP_CHARS))}
                              maxLength={OWNER_NALA_MAX_FOLLOW_UP_CHARS}
                              disabled={isSubmittingFollowUp}
                              placeholder="Tanyakan tindak lanjut singkat dari angka di atas..."
                              className="flex-1 px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 disabled:bg-slate-100"
                            />
                            <button
                              type="submit"
                              disabled={isSubmittingFollowUp || followUpInput.trim().length < 3}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50 transition-colors shrink-0"
                            >
                              <PaperAirplaneIcon className="h-3.5 w-3.5" />
                              <span>{isSubmittingFollowUp ? 'Mengirim...' : 'Tanya'}</span>
                            </button>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-slate-500">
                            <span>
                              {followUpError ? (
                                <span className="text-rose-600">{followUpError}</span>
                              ) : (
                                'Gunakan pertanyaan singkat terkait hasil analisis di atas.'
                              )}
                            </span>
                            <span className="tabular-nums">
                              {followUpInput.length}/{OWNER_NALA_MAX_FOLLOW_UP_CHARS}
                            </span>
                          </div>
                        </form>
                      </>
                    ) : (
                      <p className="text-[11px] text-slate-500">
                        Batas {OWNER_NALA_MAX_FOLLOW_UPS_PER_SESSION} tanya lanjutan untuk sesi ini telah terpakai. Tutup atau jalankan analisis pada periode lain bila perlu.
                      </p>
                    )}
                  </section>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>
            {aiLabels.ownerAnalystTitle} hanya memberikan rekomendasi berbasis ringkasan angka — tidak mengubah data toko.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 text-xs font-semibold"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};

const OwnerNalaAnalystModal = (props: OwnerNalaAnalystModalProps) => {
  if (!props.isOpen) return null;
  const labels = deriveTenantAiLabels(
    props.aiBaseName || getCachedTenantAiSettings(props.isDemoMode).baseName
  );
  return (
    <OwnerNalaErrorBoundary
      isOpen={props.isOpen}
      onClose={props.onClose}
      analystTitle={labels.ownerAnalystTitle}
    >
      <OwnerNalaAnalystModalInner {...props} />
    </OwnerNalaErrorBoundary>
  );
};

export default OwnerNalaAnalystModal;
