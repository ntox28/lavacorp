import crypto from 'crypto';
import { GoogleGenAI, Type } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  evaluateEffectiveAiAccess,
  loadPlatformAiConfig,
  loadTenantAiAddonRecord,
  loadTenantAiEntitlement,
  loadTenantAiSettings,
  resolveEffectiveAiModel,
} from './branchChatAiService.js';
import { deriveTenantAiLabels } from '../../shared/tenantAiTypes.js';
import {
  PRICE_ASSISTANT_CACHE_TTL_MS,
  PRICE_ASSISTANT_DAILY_LIMIT_DEFAULT,
  PRICE_ASSISTANT_PER_MINUTE_LIMIT,
  type PriceAssistantAiReport,
  type PriceAssistantAnalyzeDigest,
  type PriceAssistantAnalyzeRequest,
  type PriceAssistantAnalyzeResponse,
  type PriceAssistantCustomerIntelResponse,
  type PriceAssistantCustomerIntelligence,
  type PriceAssistantCustomerLevel,
  type PriceAssistantFavoriteProduct,
  type PriceAssistantFeasibilityStatus,
  type PriceAssistantPaymentScore,
  type PriceAssistantQuotaSnapshot,
  type PriceAssistantStatusResponse,
} from '../../shared/priceAssistantTypes.js';

const MAX_DIGEST_JSON_BYTES = 24 * 1024;
const MAX_CACHE_ENTRIES = 200;
const PER_MINUTE_WINDOW_MS = 60 * 1000;
const MAX_CUSTOMER_NAME_LEN = 120;
const MAX_HISTORY_ROWS_PER_CUSTOMER = 2000;

const VALID_CUSTOMER_LEVELS = new Set<PriceAssistantCustomerLevel>([
  'End Customer',
  'Retail',
  'Grosir',
  'Reseller',
  'Corporate',
]);

const VALID_FEASIBILITY = new Set<PriceAssistantFeasibilityStatus>(['AMAN', 'TIPIS', 'RUGI']);

interface CachedPriceReportEntry {
  expiresAt: number;
  generatedAt: string;
  report: PriceAssistantAiReport;
}

const priceReportCache = new Map<string, CachedPriceReportEntry>();
const tenantDailyUsageMap = new Map<string, number>(); // key: `${tenantId}::${utcYmd}`
const tenantMinuteBuckets = new Map<string, number[]>(); // key: tenantId -> timestamps ms

function getUtcBusinessYmd(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function getDailyLimitForPriceAssistant(): number {
  const raw = Number(
    process.env.PRICE_ASSISTANT_DAILY_LIMIT || PRICE_ASSISTANT_DAILY_LIMIT_DEFAULT
  );
  if (!Number.isFinite(raw)) return PRICE_ASSISTANT_DAILY_LIMIT_DEFAULT;
  return Math.max(5, Math.min(100, Math.trunc(raw)));
}

function pruneOldDailyCounters(todayYmd: string) {
  if (tenantDailyUsageMap.size <= 300) return;
  for (const key of tenantDailyUsageMap.keys()) {
    if (!key.endsWith(`::${todayYmd}`)) {
      tenantDailyUsageMap.delete(key);
    }
  }
}

function getTenantDailyUsage(tenantId: string, todayYmd: string): number {
  return tenantDailyUsageMap.get(`${tenantId}::${todayYmd}`) || 0;
}

function incrementTenantDailyUsage(tenantId: string, todayYmd: string): number {
  pruneOldDailyCounters(todayYmd);
  const key = `${tenantId}::${todayYmd}`;
  const next = (tenantDailyUsageMap.get(key) || 0) + 1;
  tenantDailyUsageMap.set(key, next);
  return next;
}

function buildQuotaSnapshot(tenantId: string, todayYmd: string): PriceAssistantQuotaSnapshot {
  const dailyLimit = getDailyLimitForPriceAssistant();
  const usedToday = getTenantDailyUsage(tenantId, todayYmd);
  return {
    dailyLimit,
    usedToday,
    remainingToday: Math.max(0, dailyLimit - usedToday),
    perMinuteLimit: PRICE_ASSISTANT_PER_MINUTE_LIMIT,
    resetNote:
      'Kuota analisa AI diperbarui setiap hari (cut-off 07:00 WIB). Simulasi dengan spesifikasi & angka yang sama memakai cache tanpa memotong kuota.',
  };
}

function checkAndRecordMinuteLimit(
  tenantId: string,
  nowMs: number
): { ok: boolean; retryAfterSec: number } {
  const prev = tenantMinuteBuckets.get(tenantId) || [];
  const active = prev.filter((ts) => nowMs - ts < PER_MINUTE_WINDOW_MS);
  if (active.length >= PRICE_ASSISTANT_PER_MINUTE_LIMIT) {
    const oldest = active[0] || nowMs;
    const retryAfterSec = Math.max(5, Math.ceil((PER_MINUTE_WINDOW_MS - (nowMs - oldest)) / 1000));
    tenantMinuteBuckets.set(tenantId, active);
    return { ok: false, retryAfterSec };
  }
  active.push(nowMs);
  tenantMinuteBuckets.set(tenantId, active);
  return { ok: true, retryAfterSec: 0 };
}

function pruneCacheMap(nowMs: number) {
  for (const [k, v] of priceReportCache.entries()) {
    if (v.expiresAt <= nowMs) {
      priceReportCache.delete(k);
    }
  }
  while (priceReportCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = priceReportCache.keys().next().value;
    if (!oldestKey) break;
    priceReportCache.delete(oldestKey);
  }
}

function safeNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(n * 100) / 100;
}

function safeNullableNum(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100) / 100;
}

function formatIdrSimple(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(Number.isFinite(amount) ? amount : 0));
}

function stripRawHtmlAndControlChars(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/<\s*(script|style)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, ' ')
    .replace(/<\/?[a-z][a-z0-9]*(?:\s+[^<>]*)?\/?>/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizeAiOutputText(raw: unknown, maxLen: number, preserveNewlines = false): string {
  let cleaned = String(raw ?? '')
    .replace(/<\s*(script|style)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, ' ')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|div|li|h[1-6]|tr)\s*>/gi, '\n')
    .replace(/<\/?[a-z][a-z0-9]*(?:\s+[^<>]*)?\/?>/gi, '')
    .replace(/\b(gemini|supabase|postgresql|postgres|sql|api[_\s-]?key|json|rpc|system\s+prompt)\b/gi, '');

  if (preserveNewlines) {
    cleaned = cleaned
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  } else {
    cleaned = cleaned.replace(/\s+/g, ' ').trim();
  }

  return cleaned.slice(0, maxLen);
}

function escapeLikeLiteral(input: string): string {
  return input.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

function normalizeCustomerLevel(raw: unknown): PriceAssistantCustomerLevel {
  const candidate = String(raw || '').trim() as PriceAssistantCustomerLevel;
  return VALID_CUSTOMER_LEVELS.has(candidate) ? candidate : 'End Customer';
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sanitizeServerErrorSnippet(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  return raw
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/key=[A-Za-z0-9._-]+/gi, 'key=[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

function parseAiJsonText(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  try {
    const direct = JSON.parse(trimmed);
    if (direct && typeof direct === 'object' && !Array.isArray(direct)) {
      return direct as Record<string, unknown>;
    }
  } catch {
    // Fallback extract JSON object bounds
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      const extracted = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
      if (extracted && typeof extracted === 'object' && !Array.isArray(extracted)) {
        return extracted as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  return null;
}

function extractFinishReason(response: unknown): string {
  try {
    const candidates = (response as { candidates?: Array<{ finishReason?: unknown }> })?.candidates;
    if (Array.isArray(candidates) && candidates.length > 0) {
      return String(candidates[0]?.finishReason || '').trim().toUpperCase();
    }
  } catch {
    // ignore
  }
  return '';
}

function mapGeminiErrorToUserMessage(err: unknown): { status: number; code: string; error: string } {
  const msg = String(err instanceof Error ? err.message : err || '').toLowerCase();
  if (
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('rate') ||
    msg.includes('quota')
  ) {
    return {
      status: 429,
      code: 'AI_PROVIDER_BUSY',
      error:
        'Layanan NALA AI sedang menerima banyak permintaan saat ini. Tunggu 1 menit lalu silakan coba lagi.',
    };
  }
  if (
    msg.includes('api key') ||
    msg.includes('401') ||
    msg.includes('403') ||
    msg.includes('permission') ||
    msg.includes('unauthenticated')
  ) {
    return {
      status: 503,
      code: 'AI_NOT_CONFIGURED',
      error: 'Layanan NALA AI sedang belum siap digunakan saat ini. Silakan hubungi tim pengelola.',
    };
  }
  if (
    msg.includes('404') ||
    msg.includes('not_found') ||
    (msg.includes('model') &&
      (msg.includes('not found') ||
        msg.includes('unavailable') ||
        msg.includes('unsupported') ||
        msg.includes('does not exist')))
  ) {
    return {
      status: 502,
      code: 'AI_MODEL_UNAVAILABLE',
      error:
        'Layanan analisa NALA AI sedang tidak tersedia sementara. Silakan coba lagi nanti atau hubungi tim pengelola.',
    };
  }
  if (
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('etimedout') ||
    msg.includes('econnreset') ||
    msg.includes('enotfound') ||
    msg.includes('fetch failed') ||
    msg.includes('network') ||
    msg.includes('abort') ||
    msg.includes('deadline_exceeded') ||
    msg.includes('504')
  ) {
    return {
      status: 504,
      code: 'AI_UPSTREAM_TIMEOUT',
      error:
        'Layanan NALA AI membutuhkan waktu terlalu lama untuk merespons. Kalkulasi harga Anda tetap aman—silakan coba lagi.',
    };
  }
  return {
    status: 502,
    code: 'AI_GENERATION_FAILED',
    error:
      'NALA AI belum berhasil menyusun rekomendasi penawaran saat ini. Anda tetap bisa menggunakan kalkulasi deterministik & template WA yang tersedia.',
  };
}

function normalizeAnalyzeDigest(
  raw: unknown,
  resolvedBranch: { id: string; name: string }
): { ok: true; digest: PriceAssistantAnalyzeDigest } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Data simulasi untuk analisa tidak ditemukan.' };
  }

  const rawBytes = Buffer.byteLength(JSON.stringify(raw), 'utf8');
  if (rawBytes > MAX_DIGEST_JSON_BYTES) {
    return {
      ok: false,
      error: 'Ukuran data simulasi melebihi batas aman. Kurangi catatan atau item lalu coba lagi.',
    };
  }

  const obj = raw as Record<string, unknown>;
  const customerMode = obj.customerMode === 'new' ? 'new' : 'registered';
  const customerLevel = normalizeCustomerLevel(obj.customerLevel);
  const rawItems = Array.isArray(obj.itemsCompact) ? obj.itemsCompact : [];

  if (rawItems.length === 0) {
    return {
      ok: false,
      error: 'Minimal harus ada 1 item produk sebelum menjalankan analisa NALA AI.',
    };
  }

  const itemsCompact = rawItems.slice(0, 25).map((item) => {
    const r = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
    return {
      productName: stripRawHtmlAndControlChars(r.productName, 90) || 'Produk',
      categoryName: stripRawHtmlAndControlChars(r.categoryName, 60) || '-',
      description: stripRawHtmlAndControlChars(r.description, 120),
      sizeLabel: stripRawHtmlAndControlChars(r.sizeLabel, 40) || '-',
      qty: Math.max(1, Math.trunc(safeNum(r.qty, 1))),
      finishing: stripRawHtmlAndControlChars(r.finishing, 60) || 'Tanpa Finishing',
      masterLineTotal: Math.max(0, safeNum(r.masterLineTotal, 0)),
      totalHpp: Math.max(0, safeNum(r.totalHpp, 0)),
      hasMissingHpp: Boolean(r.hasMissingHpp),
    };
  });

  const ciRaw =
    obj.customerIntel && typeof obj.customerIntel === 'object'
      ? (obj.customerIntel as Record<string, unknown>)
      : {};
  const favRaw = Array.isArray(ciRaw.favoriteProducts) ? ciRaw.favoriteProducts : [];
  const favoriteProducts: PriceAssistantFavoriteProduct[] = favRaw.slice(0, 3).map((fp) => {
    const r = fp && typeof fp === 'object' ? (fp as Record<string, unknown>) : {};
    return {
      name: stripRawHtmlAndControlChars(r.name, 80) || 'Produk',
      count: Math.max(0, Math.trunc(safeNum(r.count, 0))),
      totalQty: Math.max(0, Math.trunc(safeNum(r.totalQty, 0))),
    };
  });

  const validScores = new Set<PriceAssistantPaymentScore>([
    'Lancar',
    'Perlu Perhatian',
    'Risiko Tinggi',
    'Pelanggan Baru',
  ]);
  const rawScore = String(ciRaw.paymentScore || '') as PriceAssistantPaymentScore;
  const paymentScore: PriceAssistantPaymentScore = validScores.has(rawScore)
    ? rawScore
    : customerMode === 'new'
    ? 'Pelanggan Baru'
    : 'Lancar';

  const paymentNotes = (Array.isArray(ciRaw.paymentNotes) ? ciRaw.paymentNotes : [])
    .slice(0, 4)
    .map((n) => stripRawHtmlAndControlChars(n, 180))
    .filter(Boolean);

  const prRaw =
    obj.pricing && typeof obj.pricing === 'object'
      ? (obj.pricing as Record<string, unknown>)
      : {};

  const rawFeas = String(prRaw.feasibility || 'AMAN') as PriceAssistantFeasibilityStatus;
  const feasibility: PriceAssistantFeasibilityStatus = VALID_FEASIBILITY.has(rawFeas)
    ? rawFeas
    : 'AMAN';

  const rawCompPos = String(prRaw.competitorPosition || '');
  const competitorPosition =
    rawCompPos === 'below_market' || rawCompPos === 'competitive' || rawCompPos === 'premium'
      ? rawCompPos
      : null;

  const digest: PriceAssistantAnalyzeDigest = {
    storeName: stripRawHtmlAndControlChars(obj.storeName, 80) || 'Toko Percetakan',
    branchName: stripRawHtmlAndControlChars(resolvedBranch.name || obj.branchName, 80) || 'Cabang Aktif',
    customerMode,
    customerDisplayName:
      stripRawHtmlAndControlChars(obj.customerDisplayName, MAX_CUSTOMER_NAME_LEN) ||
      `Pelanggan (${customerLevel})`,
    customerLevel,
    customerIntel: {
      mode: customerMode,
      customerName:
        stripRawHtmlAndControlChars(ciRaw.customerName, MAX_CUSTOMER_NAME_LEN) ||
        stripRawHtmlAndControlChars(obj.customerDisplayName, MAX_CUSTOMER_NAME_LEN) ||
        'Pelanggan',
      customerLevel,
      source:
        ciRaw.source === 'server_full'
          ? 'server_full'
          : ciRaw.source === 'local_memory'
          ? 'local_memory'
          : 'new_customer',
      totalOrders: Math.max(0, Math.trunc(safeNum(ciRaw.totalOrders, 0))),
      ordersLast90Days: Math.max(0, Math.trunc(safeNum(ciRaw.ordersLast90Days, 0))),
      totalSpend: Math.max(0, safeNum(ciRaw.totalSpend, 0)),
      avgOrderValue: Math.max(0, safeNum(ciRaw.avgOrderValue, 0)),
      lastOrderDate: stripRawHtmlAndControlChars(ciRaw.lastOrderDate, 20) || null,
      favoriteProducts,
      unpaidReceivablesCount: Math.max(0, Math.trunc(safeNum(ciRaw.unpaidReceivablesCount, 0))),
      unpaidReceivablesTotal: Math.max(0, safeNum(ciRaw.unpaidReceivablesTotal, 0)),
      overdueReceivablesCount: Math.max(0, Math.trunc(safeNum(ciRaw.overdueReceivablesCount, 0))),
      overdueReceivablesTotal: Math.max(0, safeNum(ciRaw.overdueReceivablesTotal, 0)),
      paidOrdersCount: Math.max(0, Math.trunc(safeNum(ciRaw.paidOrdersCount, 0))),
      onTimePaymentRatePct: safeNullableNum(ciRaw.onTimePaymentRatePct),
      avgInitialDpPct: safeNullableNum(ciRaw.avgInitialDpPct),
      paymentScore,
      paymentNotes,
    },
    itemsCompact,
    pricing: {
      masterTotal: Math.max(0, safeNum(prRaw.masterTotal, 0)),
      proposedTotal: safeNullableNum(prRaw.proposedTotal),
      activePriceTotal: Math.max(0, safeNum(prRaw.activePriceTotal, 0)),
      competitorPriceRef: safeNullableNum(prRaw.competitorPriceRef),
      competitorPosition,
      totalHpp: Math.max(0, safeNum(prRaw.totalHpp, 0)),
      hasMissingHpp: Boolean(prRaw.hasMissingHpp),
      grossProfit: safeNum(prRaw.grossProfit, 0),
      grossMarginPct: safeNum(prRaw.grossMarginPct, 0),
      breakEvenTotal: Math.max(0, safeNum(prRaw.breakEvenTotal, 0)),
      targetSafeMarginPct: Math.max(5, Math.min(70, safeNum(prRaw.targetSafeMarginPct, 20))),
      safeMinPrice: Math.max(0, safeNum(prRaw.safeMinPrice, 0)),
      recommendedCounterPrice: Math.max(0, safeNum(prRaw.recommendedCounterPrice, 0)),
      feasibility,
      minDpAmount: Math.max(0, safeNum(prRaw.minDpAmount, 0)),
      minDpPct: Math.max(0, Math.min(100, safeNum(prRaw.minDpPct, 0))),
      minDpReason: stripRawHtmlAndControlChars(prRaw.minDpReason, 220),
    },
  };

  return { ok: true, digest };
}

function computeDigestFingerprint(digest: PriceAssistantAnalyzeDigest): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(digest))
    .digest('hex')
    .slice(0, 20);
}

function buildSystemInstruction(priceTitle: string, assistantDisplayName: string): string {
  return [
    `Kamu adalah "${priceTitle}" (${assistantDisplayName}), konsultan strategi harga, cashflow, dan negosiasi khusus usaha percetakan digital untuk Owner & Admin.`,
    'Tulis dalam bahasa Indonesia yang natural, lugas, sopan, dan praktis untuk langsung dipakai saat menghadapi pelanggan.',
    'ATURAN KEJUJURAN ANGKA MUTLAK (ANTI-HALUSINASI):',
    '1. SEMUA angka HPP, harga master, harga ajuan, batas harga aman (safeMinPrice), rekomendasi banding (recommendedCounterPrice), profit, margin, riwayat pelanggan, dan DP minimal (minDpAmount) SUDAH DIHITUNG secara deterministik di DATA_SIMULASI.',
    '2. DILARANG KERAS mengubah, mengarang, atau menyimpang dari angka-angka di DATA_SIMULASI. Gunakan angka persis dari DATA_SIMULASI.',
    '3. Jika feasibility="RUGI" (harga ajuan di bawah HPP): nyatakan tegas di pricingVerdict bahwa harga ajuan TIDAK BOLEH disetujui karena merugikan modal, dan arahkan ke harga banding aman (recommendedCounterPrice atau minimal safeMinPrice).',
    '4. Jika customerMode="new": tekankan wajib DP minimal >= HPP (minDpAmount) agar toko bebas risiko rugi modal produksi.',
    '5. Jika customerMode="registered": kaitkan strategi negosiasi dengan riwayat order, produk favorit, dan skor pembayaran (Lancar / Perlu Perhatian / Risiko Tinggi + tunggakan bila ada).',
    '6. Pesan WhatsApp (waOfferMessage & waCounterOfferMessage) WAJIB siap salin, ramah, profesional, mencantumkan nama toko, ringkasan item, total harga yang sesuai (waOfferMessage memakai activePriceTotal jika aman/tipis atau safeMinPrice jika rugi; waCounterOfferMessage memakai recommendedCounterPrice), serta DP minimal (minDpAmount), TANPA pernah membocorkan angka HPP atau margin internal toko ke pelanggan!',
    '7. ATURAN HUMAN-IN-THE-LOOP: Kamu hanya membantu analisis dan draf penawaran untuk ditinjau Owner/Admin. DILARANG mengklaim telah menyimpan order, mengubah harga master, atau mengirim pesan otomatis.',
    '8. DILARANG menyebut istilah teknis internal (nama model AI, database, tabel, kueri, token, kuota, kode).',
  ].join('\n');
}

function normalizeAiReport(
  rawObj: unknown,
  digest: PriceAssistantAnalyzeDigest
): PriceAssistantAiReport {
  const obj = rawObj && typeof rawObj === 'object' ? (rawObj as Record<string, unknown>) : {};
  const tipsRaw = Array.isArray(obj.negotiationTips) ? obj.negotiationTips : [];
  const negotiationTips = tipsRaw
    .map((t) => sanitizeAiOutputText(t, 220))
    .filter(Boolean)
    .slice(0, 3);

  const cautionNote = sanitizeAiOutputText(obj.cautionNote, 260);
  const safeOfferPrice =
    digest.pricing.feasibility === 'RUGI'
      ? digest.pricing.safeMinPrice
      : digest.pricing.activePriceTotal;

  const fallbackOfferWa = [
    `Halo Kak ${digest.customerDisplayName}, berikut estimasi penawaran cetak dari *${digest.storeName}*:`,
    ...digest.itemsCompact.map(
      (it, idx) =>
        `${idx + 1}. ${it.productName}${it.sizeLabel !== '-' ? ` (${it.sizeLabel})` : ''} x ${it.qty} pcs${
          it.finishing !== 'Tanpa Finishing' ? `, Finishing: ${it.finishing}` : ''
        }`
    ),
    `*Total Estimasi:* ${formatIdrSimple(safeOfferPrice)}`,
    `*DP Minimal Produksi:* ${formatIdrSimple(digest.pricing.minDpAmount)}`,
    'Silakan konfirmasi jika sudah sesuai agar pesanan segera kami jadwalkan cetak. Terima kasih!',
  ].join('\n');

  const fallbackCounterWa = [
    `Halo Kak ${digest.customerDisplayName}, terima kasih sudah menghubungi *${digest.storeName}*.`,
    `Terkait harga ajuan sebelumnya, mohon maaf belum bisa kami penuhi agar kualitas bahan & hasil cetak tetap terjaga. Kami dapat memberikan harga terbaik di *${formatIdrSimple(
      digest.pricing.recommendedCounterPrice
    )}* dengan *DP minimal ${formatIdrSimple(digest.pricing.minDpAmount)}*.`,
    'Jika berkenan dengan penawaran ini, silakan konfirmasi agar segera kami proses cetak. Terima kasih!',
  ].join('\n');

  return {
    headline:
      sanitizeAiOutputText(obj.headline, 160) ||
      `Analisa Penawaran ${digest.customerDisplayName} (${digest.pricing.feasibility})`,
    pricingVerdict:
      sanitizeAiOutputText(obj.pricingVerdict, 380) ||
      (digest.pricing.feasibility === 'RUGI'
        ? `Harga ajuan berada di bawah HPP. Disarankan mengajukan penawaran balik di ${formatIdrSimple(
            digest.pricing.recommendedCounterPrice
          )} (batas aman minimal ${formatIdrSimple(digest.pricing.safeMinPrice)}).`
        : `Total harga ${formatIdrSimple(
            digest.pricing.activePriceTotal
          )} menghasilkan estimasi margin ${digest.pricing.grossMarginPct}%.`),
    customerStrategyNote:
      sanitizeAiOutputText(obj.customerStrategyNote, 360) ||
      (digest.customerMode === 'new'
        ? 'Pelanggan baru: bangun kepercayaan lewat kejelasan spesifikasi dan terapkan DP minimal menutupi HPP.'
        : `Pelanggan terdaftar (${digest.customerIntel.totalOrders} order, skor pembayaran: ${digest.customerIntel.paymentScore}).`),
    marginAndCashflowNote:
      sanitizeAiOutputText(obj.marginAndCashflowNote, 360) ||
      `Estimasi HPP ${formatIdrSimple(digest.pricing.totalHpp)} dengan DP minimal ${formatIdrSimple(
        digest.pricing.minDpAmount
      )} (${digest.pricing.minDpPct}%).`,
    negotiationTips:
      negotiationTips.length > 0
        ? negotiationTips
        : [
            'Tekankan kualitas bahan, akurasi warna, dan ketepatan waktu produksi daripada menurunkan harga di bawah batas aman.',
            `Pastikan DP minimal ${formatIdrSimple(digest.pricing.minDpAmount)} diterima sebelum naik cetak.`,
          ],
    waOfferMessage: sanitizeAiOutputText(obj.waOfferMessage, 1400, true) || fallbackOfferWa,
    waCounterOfferMessage:
      sanitizeAiOutputText(obj.waCounterOfferMessage, 1400, true) || fallbackCounterWa,
    ...(cautionNote ? { cautionNote } : {}),
  };
}

// ============================================================================
// 1. STATUS & ENTITLEMENT CHECK
// ============================================================================
export async function getPriceAssistantStatus(params: {
  adminClient: SupabaseClient;
  tenantId: string;
  tenantPlan: string;
  tenantStatus?: string | null;
  tenantTrialEndsAt?: string | null;
  tenantCurrentPeriodEnd?: string | null;
  menuOverrides?: Record<string, boolean> | null;
  branch: { id: string; name: string };
}): Promise<PriceAssistantStatusResponse> {
  const [platformConfig, entitlement, tenantAiSettings, aiAddonRecord] = await Promise.all([
    loadPlatformAiConfig(params.adminClient),
    loadTenantAiEntitlement(params.adminClient, params.tenantId),
    loadTenantAiSettings(params.adminClient, params.tenantId),
    loadTenantAiAddonRecord(params.adminClient, params.tenantId),
  ]);

  const labels = deriveTenantAiLabels(tenantAiSettings.baseName);
  const access = evaluateEffectiveAiAccess({
    tenantPlan: params.tenantPlan,
    tenantStatus: params.tenantStatus,
    tenantTrialEndsAt: params.tenantTrialEndsAt,
    tenantCurrentPeriodEnd: params.tenantCurrentPeriodEnd,
    platformConfig,
    entitlement,
    addonRecord: aiAddonRecord,
    menuOverrides: params.menuOverrides,
  });

  const todayYmd = getUtcBusinessYmd();
  const quota = buildQuotaSnapshot(params.tenantId, todayYmd);
  const apiKeyConfigured = Boolean((process.env.GEMINI_API_KEY || '').trim());

  let lockMessage = access.lockMessage;
  if (!access.canUseInteractiveAi && access.lockReason === 'ENTERPRISE_REQUIRED') {
    lockMessage = `${labels.priceAssistantTitle} aktif otomatis di Paket Enterprise atau melalui izin khusus pengembang. Kalkulasi HPP & batas DP deterministik tetap dapat Anda lihat di bawah.`;
  }

  if (access.canUseInteractiveAi && !tenantAiSettings.modules.priceAssistant) {
    return {
      ok: true,
      canUse: false,
      accessSource: 'locked',
      lockReason: 'MODULE_DISABLED_BY_OWNER',
      lockMessage: `${labels.priceAssistantTitle} sedang dinonaktifkan oleh Owner melalui pengaturan Notifikasi -> Tenant Artificial Intelligence Assistant.`,
      branch: params.branch,
      quota,
      apiKeyConfigured,
    };
  }

  return {
    ok: true,
    canUse: access.canUseInteractiveAi && apiKeyConfigured,
    accessSource: access.accessSource,
    lockReason: !access.canUseInteractiveAi
      ? access.lockReason
      : !apiKeyConfigured
      ? 'AI_NOT_CONFIGURED'
      : null,
    lockMessage: !access.canUseInteractiveAi
      ? lockMessage
      : !apiKeyConfigured
      ? `Layanan ${labels.priceAssistantTitle} sedang belum siap digunakan saat ini. Silakan hubungi tim pengelola.`
      : '',
    branch: params.branch,
    quota,
    apiKeyConfigured,
  };
}

// ============================================================================
// 2. CUSTOMER INTELLIGENCE (READ-ONLY FULL HISTORY PER CABANG)
// ============================================================================
export async function getPriceAssistantCustomerIntel(params: {
  adminClient: SupabaseClient;
  tenantId: string;
  branch: { id: string; name: string };
  customerName: string;
}): Promise<
  PriceAssistantCustomerIntelResponse | { ok: false; status: number; code: string; error: string }
> {
  const tenantAiSettings = await loadTenantAiSettings(params.adminClient, params.tenantId);
  const labels = deriveTenantAiLabels(tenantAiSettings.baseName);
  if (!tenantAiSettings.modules.priceAssistant) {
    return {
      ok: false,
      status: 403,
      code: 'MODULE_DISABLED_BY_OWNER',
      error: `${labels.priceAssistantTitle} sedang dinonaktifkan oleh Owner.`,
    };
  }

  const cleanName = stripRawHtmlAndControlChars(params.customerName, MAX_CUSTOMER_NAME_LEN);
  if (!cleanName) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_CUSTOMER_NAME',
      error: 'Nama pelanggan wajib diisi untuk mengambil ringkasan riwayat.',
    };
  }

  const escapedName = escapeLikeLiteral(cleanName);

  const [customerRes, ordersRes, receivablesRes, productsRes] = await Promise.all([
    params.adminClient
      .from('customers')
      .select('id, name, contact, level, joinDate')
      .eq('tenant_id', params.tenantId)
      .eq('branch_id', params.branch.id)
      .ilike('name', escapedName)
      .limit(1),
    params.adminClient
      .from('orders')
      .select('id, customer, orderDate, orderItems, totalPrice')
      .eq('tenant_id', params.tenantId)
      .eq('branch_id', params.branch.id)
      .ilike('customer', escapedName)
      .order('orderDate', { ascending: false })
      .limit(MAX_HISTORY_ROWS_PER_CUSTOMER),
    params.adminClient
      .from('receivables')
      .select('id, customer, amount, due, paymentStatus, payments, discount')
      .eq('tenant_id', params.tenantId)
      .eq('branch_id', params.branch.id)
      .ilike('customer', escapedName)
      .limit(MAX_HISTORY_ROWS_PER_CUSTOMER),
    params.adminClient
      .from('products')
      .select('id, name')
      .eq('tenant_id', params.tenantId)
      .eq('branch_id', params.branch.id)
      .limit(1000),
  ]);

  if (ordersRes.error) {
    console.error('[PriceAssistantIntel] orders query error:', sanitizeServerErrorSnippet(ordersRes.error));
    return {
      ok: false,
      status: 500,
      code: 'CUSTOMER_INTEL_QUERY_ERROR',
      error: 'Gagal membaca riwayat transaksi pelanggan.',
    };
  }

  if (receivablesRes.error) {
    console.error(
      '[PriceAssistantIntel] receivables query error:',
      sanitizeServerErrorSnippet(receivablesRes.error)
    );
    return {
      ok: false,
      status: 500,
      code: 'CUSTOMER_INTEL_QUERY_ERROR',
      error: 'Gagal membaca riwayat piutang pelanggan.',
    };
  }

  const customerRow =
    !customerRes.error && Array.isArray(customerRes.data) && customerRes.data.length > 0
      ? (customerRes.data[0] as {
          name?: string;
          contact?: string;
          level?: string;
          joinDate?: string;
        })
      : null;

  const productNameById = new Map<number, string>();
  if (!productsRes.error && Array.isArray(productsRes.data)) {
    for (const p of productsRes.data as Array<{ id: number; name: string }>) {
      if (typeof p.id === 'number' && p.name) {
        productNameById.set(p.id, p.name);
      }
    }
  }

  const todayYmd = getUtcBusinessYmd();
  const ninetyDaysAgo = new Date(`${todayYmd}T00:00:00Z`);
  ninetyDaysAgo.setUTCDate(ninetyDaysAgo.getUTCDate() - 90);
  const cutoff90Ymd = ninetyDaysAgo.toISOString().slice(0, 10);

  const orders = Array.isArray(ordersRes.data) ? ordersRes.data : [];
  const receivables = Array.isArray(receivablesRes.data) ? receivablesRes.data : [];

  let totalSpend = 0;
  let ordersLast90Days = 0;
  let lastOrderDate: string | null = null;
  const productCounts = new Map<string, { count: number; totalQty: number }>();

  for (const row of orders as Array<{
    orderDate?: string;
    totalPrice?: number;
    orderItems?: Array<{ productId?: number | null; qty?: number }>;
  }>) {
    totalSpend += Math.max(0, Number(row.totalPrice || 0));
    const oDate = String(row.orderDate || '').slice(0, 10);
    if (oDate && oDate >= cutoff90Ymd) {
      ordersLast90Days += 1;
    }
    if (oDate && (!lastOrderDate || oDate > lastOrderDate)) {
      lastOrderDate = oDate;
    }
    const items = Array.isArray(row.orderItems) ? row.orderItems : [];
    for (const item of items) {
      const pid = typeof item?.productId === 'number' ? item.productId : null;
      const pName = (pid !== null ? productNameById.get(pid) : undefined) || 'Produk Lainnya';
      const prev = productCounts.get(pName) || { count: 0, totalQty: 0 };
      prev.count += 1;
      prev.totalQty += Math.max(1, Number(item?.qty || 1));
      productCounts.set(pName, prev);
    }
  }

  const favoriteProducts: PriceAssistantFavoriteProduct[] = Array.from(productCounts.entries())
    .map(([name, stat]) => ({ name, count: stat.count, totalQty: stat.totalQty }))
    .sort((a, b) => b.count - a.count || b.totalQty - a.totalQty)
    .slice(0, 3);

  let unpaidReceivablesCount = 0;
  let unpaidReceivablesTotal = 0;
  let overdueReceivablesCount = 0;
  let overdueReceivablesTotal = 0;
  let paidOrdersCount = 0;
  let onTimePaidCount = 0;
  let evaluablePaidCount = 0;
  let dpRatioSum = 0;
  let dpRatioCount = 0;

  for (const rec of receivables as Array<{
    amount?: number;
    discount?: number | null;
    due?: string;
    paymentStatus?: string;
    payments?: Array<{ amount?: number; date?: string }>;
  }>) {
    const amount = Math.max(0, Number(rec.amount || 0));
    const discount = Math.max(0, Number(rec.discount || 0));
    const netAmount = Math.max(0, amount - discount);
    const payments = Array.isArray(rec.payments) ? rec.payments : [];
    const totalPaid = payments.reduce((sum, p) => sum + Math.max(0, Number(p?.amount || 0)), 0);
    const remaining = Math.max(0, netAmount - totalPaid);
    const dueYmd = String(rec.due || '').slice(0, 10);

    if (netAmount > 0 && payments.length > 0) {
      const firstPay = Math.max(0, Number(payments[0]?.amount || 0));
      dpRatioSum += Math.min(100, (firstPay / netAmount) * 100);
      dpRatioCount += 1;
    }

    if (rec.paymentStatus === 'Lunas' || remaining <= 0) {
      paidOrdersCount += 1;
      if (dueYmd && payments.length > 0) {
        const lastPayDate = payments
          .map((p) => String(p?.date || '').slice(0, 10))
          .filter(Boolean)
          .sort()
          .pop();
        if (lastPayDate) {
          evaluablePaidCount += 1;
          if (lastPayDate <= dueYmd) {
            onTimePaidCount += 1;
          }
        }
      }
    } else {
      unpaidReceivablesCount += 1;
      unpaidReceivablesTotal += remaining;
      if (dueYmd && dueYmd < todayYmd) {
        overdueReceivablesCount += 1;
        overdueReceivablesTotal += remaining;
      }
    }
  }

  const totalOrders = orders.length;
  const avgOrderValue = totalOrders > 0 ? Math.round(totalSpend / totalOrders) : 0;
  const onTimePaymentRatePct =
    evaluablePaidCount > 0 ? Math.round((onTimePaidCount / evaluablePaidCount) * 100) : null;
  const avgInitialDpPct = dpRatioCount > 0 ? Math.round(dpRatioSum / dpRatioCount) : null;

  let paymentScore: PriceAssistantPaymentScore = 'Lancar';
  const paymentNotes: string[] = [];

  if (overdueReceivablesCount > 0) {
    paymentScore = 'Risiko Tinggi';
    paymentNotes.push(
      `Memiliki ${overdueReceivablesCount} nota jatuh tempo senilai ${formatIdrSimple(
        overdueReceivablesTotal
      )}.`
    );
  } else if (
    unpaidReceivablesCount >= 3 ||
    (onTimePaymentRatePct !== null && onTimePaymentRatePct < 70)
  ) {
    paymentScore = 'Perlu Perhatian';
    if (unpaidReceivablesCount > 0) {
      paymentNotes.push(
        `Masih ada ${unpaidReceivablesCount} piutang aktif sebesar ${formatIdrSimple(
          unpaidReceivablesTotal
        )}.`
      );
    }
    if (onTimePaymentRatePct !== null && onTimePaymentRatePct < 70) {
      paymentNotes.push(`Ketepatan pelunasan sebelum jatuh tempo sekitar ${onTimePaymentRatePct}%.`);
    }
  } else if (totalOrders === 0) {
    paymentScore = 'Perlu Perhatian';
    paymentNotes.push('Terdaftar di master pelanggan, namun belum tercatat riwayat order di cabang ini.');
  } else {
    paymentScore = 'Lancar';
    paymentNotes.push(
      `Riwayat pembayaran baik (${paidOrdersCount} nota lunas, tanpa tunggakan jatuh tempo).`
    );
  }

  if (avgInitialDpPct !== null) {
    paymentNotes.push(`Rata-rata pembayaran awal/DP historis sekitar ${avgInitialDpPct}%.`);
  }

  const intelligence: PriceAssistantCustomerIntelligence = {
    mode: 'registered',
    customerName: customerRow?.name || cleanName,
    customerLevel: normalizeCustomerLevel(customerRow?.level),
    customerContact: customerRow?.contact || undefined,
    joinDate: customerRow?.joinDate || undefined,
    source: 'server_full',
    totalOrders,
    ordersLast90Days,
    totalSpend: Math.round(totalSpend),
    avgOrderValue,
    lastOrderDate,
    favoriteProducts,
    unpaidReceivablesCount,
    unpaidReceivablesTotal: Math.round(unpaidReceivablesTotal),
    overdueReceivablesCount,
    overdueReceivablesTotal: Math.round(overdueReceivablesTotal),
    paidOrdersCount,
    onTimePaymentRatePct,
    avgInitialDpPct,
    paymentScore,
    paymentNotes,
  };

  return {
    ok: true,
    branch: params.branch,
    intelligence,
  };
}

// ============================================================================
// 3. ON-DEMAND AI QUOTATION & PRICING STRATEGY ANALYSIS
// ============================================================================
export async function runPriceAssistantAnalysis(params: {
  adminClient: SupabaseClient;
  tenantId: string;
  tenantPlan: string;
  tenantStatus?: string | null;
  tenantTrialEndsAt?: string | null;
  tenantCurrentPeriodEnd?: string | null;
  menuOverrides?: Record<string, boolean> | null;
  branch: { id: string; name: string };
  requestBody: PriceAssistantAnalyzeRequest;
}): Promise<
  | PriceAssistantAnalyzeResponse
  | {
      ok: false;
      status: number;
      code: string;
      error: string;
      quota?: PriceAssistantQuotaSnapshot;
    }
> {
  const [platformConfig, entitlement, tenantAiSettings, aiAddonRecord] = await Promise.all([
    loadPlatformAiConfig(params.adminClient),
    loadTenantAiEntitlement(params.adminClient, params.tenantId),
    loadTenantAiSettings(params.adminClient, params.tenantId),
    loadTenantAiAddonRecord(params.adminClient, params.tenantId),
  ]);

  const labels = deriveTenantAiLabels(tenantAiSettings.baseName);
  const access = evaluateEffectiveAiAccess({
    tenantPlan: params.tenantPlan,
    tenantStatus: params.tenantStatus,
    tenantTrialEndsAt: params.tenantTrialEndsAt,
    tenantCurrentPeriodEnd: params.tenantCurrentPeriodEnd,
    platformConfig,
    entitlement,
    addonRecord: aiAddonRecord,
    menuOverrides: params.menuOverrides,
  });

  const now = new Date();
  const nowMs = now.getTime();
  const todayYmd = getUtcBusinessYmd(now);

  if (!access.canUseInteractiveAi) {
    const lockMsg =
      access.lockReason === 'ENTERPRISE_REQUIRED'
        ? `${labels.priceAssistantTitle} aktif otomatis untuk Paket Enterprise atau izin khusus pengembang.`
        : access.lockMessage || `Akses ${labels.priceAssistantTitle} sedang dinonaktifkan.`;
    return {
      ok: false,
      status: 403,
      code: access.lockReason || 'AI_ACCESS_LOCKED',
      error: lockMsg,
      quota: buildQuotaSnapshot(params.tenantId, todayYmd),
    };
  }

  if (!tenantAiSettings.modules.priceAssistant) {
    return {
      ok: false,
      status: 403,
      code: 'MODULE_DISABLED_BY_OWNER',
      error: `${labels.priceAssistantTitle} sedang dinonaktifkan oleh Owner.`,
      quota: buildQuotaSnapshot(params.tenantId, todayYmd),
    };
  }

  const normalized = normalizeAnalyzeDigest(params.requestBody?.digest, params.branch);
  if (normalized.ok === false) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_DIGEST',
      error: normalized.error,
      quota: buildQuotaSnapshot(params.tenantId, todayYmd),
    };
  }

  const digest = normalized.digest;
  const forceRefresh = Boolean(params.requestBody?.forceRefresh);
  const fingerprint = computeDigestFingerprint(digest);
  const cacheKey = `${params.tenantId}::${params.branch.id}::price_assistant::${fingerprint}`;

  pruneCacheMap(nowMs);

  if (!forceRefresh) {
    const cached = priceReportCache.get(cacheKey);
    if (cached && cached.expiresAt > nowMs) {
      return {
        ok: true,
        branch: params.branch,
        cached: true,
        generatedAt: cached.generatedAt,
        cacheKeyFingerprint: fingerprint,
        report: cached.report,
        quota: buildQuotaSnapshot(params.tenantId, todayYmd),
      };
    }
  }

  const quotaBefore = buildQuotaSnapshot(params.tenantId, todayYmd);
  if (quotaBefore.remainingToday <= 0) {
    return {
      ok: false,
      status: 429,
      code: 'DAILY_QUOTA_EXCEEDED',
      error: `Batas ${quotaBefore.dailyLimit} analisa AI Price Assistant hari ini telah tercapai. Anda tetap dapat memakai kalkulasi deterministik & pesan WA otomatis, atau coba lagi besok.`,
      quota: quotaBefore,
    };
  }

  const minuteCheck = checkAndRecordMinuteLimit(params.tenantId, nowMs);
  if (!minuteCheck.ok) {
    return {
      ok: false,
      status: 429,
      code: 'RATE_LIMITED_MINUTE',
      error: `Permintaan terlalu cepat (maks. ${PRICE_ASSISTANT_PER_MINUTE_LIMIT} kali/menit). Tunggu sekitar ${minuteCheck.retryAfterSec} detik lalu coba lagi.`,
      quota: quotaBefore,
    };
  }

  const ai = getGeminiClient();
  if (!ai) {
    return {
      ok: false,
      status: 503,
      code: 'AI_NOT_CONFIGURED',
      error: `Layanan ${labels.priceAssistantTitle} sedang belum siap digunakan saat ini. Silakan hubungi tim pengelola.`,
      quota: quotaBefore,
    };
  }

  const modelName = resolveEffectiveAiModel({ platformConfig, entitlement });

  try {
    const response = await ai.models.generateContent({
      model: modelName,
      contents: [
        `Susun rekomendasi strategi harga, penilaian profil pelanggan, dan draf pesan WhatsApp penawaran untuk ${digest.customerDisplayName} (Mode: ${digest.customerMode}, Level: ${digest.customerLevel}, Kelayakan: ${digest.pricing.feasibility}).`,
        'Pastikan seluruh angka di analisis dan pesan WhatsApp persis mengikuti DATA_SIMULASI, serta JANGAN pernah menampilkan HPP/modal atau persentase margin di dalam waOfferMessage maupun waCounterOfferMessage.',
        `DATA_SIMULASI:\n${JSON.stringify(digest)}`,
      ].join('\n\n'),
      config: {
        systemInstruction: buildSystemInstruction(
          labels.priceAssistantTitle,
          labels.assistantDisplayName
        ),
        maxOutputTokens: 1400,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            headline: { type: Type.STRING },
            pricingVerdict: { type: Type.STRING },
            customerStrategyNote: { type: Type.STRING },
            marginAndCashflowNote: { type: Type.STRING },
            negotiationTips: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            waOfferMessage: { type: Type.STRING },
            waCounterOfferMessage: { type: Type.STRING },
            cautionNote: { type: Type.STRING },
          },
          required: [
            'headline',
            'pricingVerdict',
            'customerStrategyNote',
            'marginAndCashflowNote',
            'negotiationTips',
            'waOfferMessage',
            'waCounterOfferMessage',
          ],
        },
      },
    });

    const rawText = (response.text || '').trim();
    const finishReason = extractFinishReason(response);
    const parsed = parseAiJsonText(rawText);

    if (!parsed) {
      console.error('[PriceAssistantAi]', {
        tenantId: params.tenantId,
        branchId: params.branch.id,
        modelName,
        code: 'AI_INVALID_FORMAT',
        finishReason: finishReason || 'UNKNOWN',
        rawTextLength: rawText.length,
      });
      return {
        ok: false,
        status: 502,
        code: finishReason === 'MAX_TOKENS' ? 'AI_RESPONSE_TRUNCATED' : 'AI_INVALID_FORMAT',
        error:
          'Hasil analisa NALA AI belum terbaca utuh saat ini. Silakan klik Analisa Ulang sebentar lagi.',
        quota: quotaBefore,
      };
    }

    const report = normalizeAiReport(parsed, digest);
    const generatedAt = new Date().toISOString();

    incrementTenantDailyUsage(params.tenantId, todayYmd);
    priceReportCache.set(cacheKey, {
      expiresAt: nowMs + PRICE_ASSISTANT_CACHE_TTL_MS,
      generatedAt,
      report,
    });

    return {
      ok: true,
      branch: params.branch,
      cached: false,
      generatedAt,
      cacheKeyFingerprint: fingerprint,
      report,
      quota: buildQuotaSnapshot(params.tenantId, todayYmd),
    };
  } catch (err: unknown) {
    const mapped = mapGeminiErrorToUserMessage(err);
    console.error('[PriceAssistantAi]', {
      tenantId: params.tenantId,
      branchId: params.branch.id,
      modelName,
      code: mapped.code,
      status: mapped.status,
      detail: sanitizeServerErrorSnippet(err),
    });
    return {
      ok: false,
      status: mapped.status,
      code: mapped.code,
      error: mapped.error,
      quota: quotaBefore,
    };
  }
}
