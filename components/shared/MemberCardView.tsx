import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import {
  DEFAULT_ONLINE_STORE_MEMBER_CARD_CONFIG,
  ONLINE_STORE_MEMBER_CARD_PRESET_MAP,
  getOnlineStoreExclusiveTier,
  resolveMemberCardIdentityParts,
  resolveMemberCardQrPayload,
  resolveMemberCardTierAccentHex,
  type OnlineStoreCustomerPriceLevel,
  type OnlineStoreMemberCardConfig,
} from '../../shared/onlineStoreTypes';

type IconProps = { className?: string; style?: React.CSSProperties };

const IconBase: React.FC<IconProps & { children: React.ReactNode }> = ({
  className = 'w-4 h-4',
  style,
  children,
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    style={style}
    aria-hidden="true"
  >
    {children}
  </svg>
);

const Clock: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <circle cx="12" cy="12" r="10" />
    <polyline points="12 6 12 12 16 14" />
  </IconBase>
);

const Download: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="15" x2="12" y2="3" />
  </IconBase>
);

const Eye: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
    <circle cx="12" cy="12" r="3" />
  </IconBase>
);

const EyeOff: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <path d="M10.58 10.58a2 2 0 0 0 2.83 2.83" />
    <path d="M9.88 4.24A10.94 10.94 0 0 1 12 4c6.5 0 10 8 10 8a18.5 18.5 0 0 1-2.16 3.19" />
    <path d="M14.12 19.76A10.94 10.94 0 0 1 12 20c-6.5 0-10-8-10-8a18.5 18.5 0 0 1 5.06-5.94" />
    <line x1="2" y1="2" x2="22" y2="22" />
  </IconBase>
);

const FileDown: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
    <path d="M12 18v-6" />
    <path d="m9 15 3 3 3-3" />
  </IconBase>
);

const Loader2: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <path d="M21 12a9 9 0 1 1-6.219-8.56" />
  </IconBase>
);

const MapPin: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
    <circle cx="12" cy="10" r="3" />
  </IconBase>
);

const MessageCircle: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
  </IconBase>
);

const RotateCw: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
    <path d="M21 3v5h-5" />
  </IconBase>
);

const ShieldCheck: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    <path d="m9 12 2 2 4-4" />
  </IconBase>
);

export interface MemberCardViewProps {
  tenantOrStoreName?: string | null;
  branchName?: string | null;
  /** Dipertahankan opsional untuk kompatibilitas pemanggil, tidak dirender di permukaan kartu depan. */
  logoUrl?: string | null;
  memberName: string;
  memberPhone?: string | null;
  posLevel: OnlineStoreCustomerPriceLevel | string;
  memberIdDisplay: string;
  joinedDateLabel?: string | null;
  /** Dipertahankan opsional untuk kompatibilitas pemanggil, tidak dirender di permukaan kartu depan. */
  statusLabel?: string;
  cardConfig?: OnlineStoreMemberCardConfig | null;
  storeSlug?: string | null;
  whatsappNumber?: string | null;
  pickupAddress?: string | null;
  openHours?: string | null;
  side?: 'front' | 'back';
  onSideChange?: (side: 'front' | 'back') => void;
  showSideToggle?: boolean;
  /** Tooltip internal pada label tier (tidak menambah baris teks POS di permukaan kartu). */
  showPosLevelHint?: boolean;
  canToggleRevealId?: boolean;
  isIdRevealed?: boolean;
  onToggleRevealId?: () => void;
  /**
   * Ekspor PNG & PDF HANYA diaktifkan di sisi Admin/Staf saat modal penyerahan Nomor ID aktif.
   * Di sisi pelanggan (drawer etalase), nilai ini wajib false (view-only).
   */
  enableExport?: boolean;
  exportFilePrefix?: string;
  compact?: boolean;
  className?: string;
}

async function fetchImageAsInlineDataUrl(url: string): Promise<string> {
  const clean = String(url || '').trim();
  if (!clean) return '';
  if (clean.startsWith('data:image/')) return clean;
  try {
    const res = await fetch(clean, { mode: 'cors', credentials: 'omit' });
    if (!res.ok) return '';
    const blob = await res.blob();
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => resolve('');
      reader.readAsDataURL(blob);
    });
  } catch {
    return '';
  }
}

function sanitizeExportSlug(raw: string): string {
  const cleaned = String(raw || 'kartu-member')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'kartu-member';
}

interface CardFaceInternalProps {
  mode: 'preview' | 'export';
  side: 'front' | 'back';
  primaryName: string;
  branchLabel: string | null;
  memberName: string;
  posLevelLabel: string;
  tierLabel: string;
  tierAccentHex: string;
  tierBackHeaderBg: string;
  gradientCss: string;
  bgUrl: string;
  overlayOpacity: number;
  memberIdDisplay: string;
  joinedDateLabel: string;
  showPosLevelHint: boolean;
  canToggleRevealId: boolean;
  isIdRevealed: boolean;
  onToggleRevealId?: () => void;
  qrDataUrl: string;
  qrCaption: string;
  pickupAddress: string;
  openHours: string;
  whatsappNumber: string;
  securityNote: string;
  compact?: boolean;
  onBgError?: () => void;
}

const CardFaceRenderer: React.FC<CardFaceInternalProps> = ({
  mode,
  side,
  primaryName,
  branchLabel,
  memberName,
  posLevelLabel,
  tierLabel,
  tierAccentHex,
  tierBackHeaderBg,
  gradientCss,
  bgUrl,
  overlayOpacity,
  memberIdDisplay,
  joinedDateLabel,
  showPosLevelHint,
  canToggleRevealId,
  isIdRevealed,
  onToggleRevealId,
  qrDataUrl,
  qrCaption,
  pickupAddress,
  openHours,
  whatsappNumber,
  securityNote,
  compact,
  onBgError,
}) => {
  const isExport = mode === 'export';
  const scrimAlpha = bgUrl
    ? Math.max(0.35, Math.min(0.85, overlayOpacity / 100))
    : 0.12;
  const backScrimAlpha = bgUrl
    ? Math.max(0.58, Math.min(0.88, (overlayOpacity + 14) / 100))
    : 0.16;

  if (side === 'front') {
    return (
      <div
        className={`relative w-full overflow-hidden rounded-2xl text-white select-none border border-white/15 shadow-lg ${
          isExport
            ? 'h-[340px] w-[540px]'
            : compact
              ? 'aspect-[1.586/1] min-h-[196px]'
              : 'aspect-[1.586/1] min-h-[214px]'
        }`}
        style={{ backgroundImage: gradientCss }}
      >
        {bgUrl ? (
          <img
            src={bgUrl}
            alt=""
            crossOrigin="anonymous"
            onError={onBgError}
            className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none"
          />
        ) : null}

        {/* Dynamic contrast scrim — guarantees readable typography on any custom background */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: bgUrl
              ? `linear-gradient(135deg, rgba(2,6,23,${scrimAlpha}) 0%, rgba(2,6,23,${Math.min(
                  0.92,
                  scrimAlpha + 0.14
                )}) 100%)`
              : `radial-gradient(circle at 88% 12%, ${tierAccentHex}2e 0%, rgba(2,6,23,0) 48%), linear-gradient(160deg, rgba(255,255,255,0.06) 0%, rgba(2,6,23,0.28) 100%)`,
          }}
        />

        {/* Metallic accent hairline */}
        <div
          className="absolute inset-x-0 top-0 h-[3px] pointer-events-none"
          style={{ backgroundColor: tierAccentHex }}
        />

        <div
          className={`relative z-10 h-full flex flex-col justify-between ${
            isExport ? 'p-7' : compact ? 'p-4' : 'p-5'
          }`}
        >
          {/* Header Row: Tenant + Branch (left) & Metallic Tier Display (right) — no logo box, no Status: Aktif */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              {primaryName ? (
                <div
                  className={`${
                    isExport ? 'text-[21px]' : compact ? 'text-[15px]' : 'text-base sm:text-[17px]'
                  } font-extrabold tracking-tight text-white leading-tight truncate drop-shadow-xs`}
                >
                  {primaryName}
                </div>
              ) : null}
              {branchLabel ? (
                <div
                  className={`${
                    isExport ? 'text-xs' : 'text-[11px]'
                  } text-white/75 font-medium truncate mt-0.5 leading-snug`}
                >
                  {branchLabel}
                </div>
              ) : null}
            </div>

            <div className="shrink-0 flex flex-col items-end justify-center self-stretch">
              <div
                className={`${
                  isExport ? 'text-[19px]' : compact ? 'text-[13px]' : 'text-sm sm:text-[15px]'
                } font-black uppercase tracking-[0.22em] leading-none`}
                style={{
                  color: tierAccentHex,
                  textShadow: '0 1px 10px rgba(2, 6, 23, 0.72), 0 0 1px rgba(255, 255, 255, 0.28)',
                }}
                title={showPosLevelHint ? `Level POS: ${posLevelLabel}` : undefined}
              >
                {tierLabel}
              </div>
              <div
                className="mt-1.5 h-[2px] w-full rounded-full opacity-80"
                style={{
                  background: `linear-gradient(90deg, transparent 0%, ${tierAccentHex} 100%)`,
                }}
              />
            </div>
          </div>

          {/* Center Row: 12-Digit Member ID */}
          <div className="my-auto py-1">
            <div className="text-[10px] uppercase tracking-[0.18em] text-white/65 font-semibold">
              Nomor ID Member
            </div>
            <div className="mt-1 flex items-center justify-between gap-2">
              <div
                className={`font-mono font-bold tracking-[0.14em] tabular-nums text-white drop-shadow-sm ${
                  isExport ? 'text-[23px]' : compact ? 'text-base sm:text-lg' : 'text-lg sm:text-[20px]'
                }`}
              >
                {memberIdDisplay}
              </div>
              {!isExport && canToggleRevealId && onToggleRevealId ? (
                <button
                  type="button"
                  onClick={onToggleRevealId}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white/90 text-[10px] font-semibold transition-colors border border-white/15 shrink-0"
                  title={isIdRevealed ? 'Sembunyikan Nomor ID' : 'Tampilkan Nomor ID'}
                >
                  {isIdRevealed ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  <span>{isIdRevealed ? 'Samarkan' : 'Tampilkan'}</span>
                </button>
              ) : null}
            </div>
          </div>

          {/* Footer Row: Member Name Only (no POS level line) & Join Date */}
          <div className="flex items-end justify-between gap-3 pt-2.5 border-t border-white/15">
            <div className="min-w-0 flex-1">
              <div className="text-[9px] uppercase tracking-[0.16em] text-white/60 font-medium">
                Nama Member
              </div>
              <div
                className={`${
                  isExport ? 'text-[19px]' : compact ? 'text-[15px]' : 'text-[15px] sm:text-[16px]'
                } font-bold tracking-tight text-white leading-tight truncate mt-0.5`}
              >
                {memberName}
              </div>
            </div>

            {joinedDateLabel ? (
              <div className="text-right shrink-0">
                <div className="text-[9px] uppercase tracking-[0.16em] text-white/60 font-medium">
                  Bergabung
                </div>
                <div
                  className={`${
                    isExport ? 'text-xs' : 'text-[11px]'
                  } font-semibold text-white/95 tabular-nums mt-0.5`}
                >
                  {joinedDateLabel}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  // BACK FACE: Centered Tenant Name Only in Tier-Colored Header Band + Service Info + Security Note + Optional Non-Sensitive QR
  return (
    <div
      className={`relative w-full overflow-hidden rounded-2xl text-white select-none border border-white/15 shadow-lg flex flex-col ${
        isExport
          ? 'h-[340px] w-[540px]'
          : compact
            ? 'aspect-[1.586/1] min-h-[196px]'
            : 'aspect-[1.586/1] min-h-[214px]'
      }`}
      style={{ backgroundImage: gradientCss }}
    >
      {bgUrl ? (
        <img
          src={bgUrl}
          alt=""
          crossOrigin="anonymous"
          onError={onBgError}
          className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none"
        />
      ) : null}

      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: bgUrl
            ? `linear-gradient(180deg, rgba(2,6,23,${backScrimAlpha}) 0%, rgba(2,6,23,${Math.min(
                0.94,
                backScrimAlpha + 0.08
              )}) 100%)`
            : 'linear-gradient(180deg, rgba(2,6,23,0.18) 0%, rgba(2,6,23,0.45) 100%)',
        }}
      />

      {/* Tier-Colored Header Band — Centered Tenant Name Only (no branch, no separator/dot, no tier label) */}
      <div
        className={`relative z-10 flex items-center justify-center shrink-0 ${
          isExport ? 'px-7 py-3' : 'px-4 py-2.5'
        }`}
        style={{
          backgroundColor: tierBackHeaderBg,
          borderBottom: `2px solid ${tierAccentHex}`,
        }}
      >
        <span
          className={`${
            isExport ? 'text-sm' : 'text-xs'
          } font-bold tracking-wide text-white text-center truncate max-w-full`}
        >
          {primaryName}
        </span>
      </div>

      {/* Body: Store Contact + Security Note (left) & Optional Non-Sensitive QR (right) */}
      <div
        className={`relative z-10 flex-1 flex items-center justify-between gap-4 min-h-0 ${
          isExport ? 'px-7 py-5' : compact ? 'px-4 py-3' : 'px-5 py-3.5'
        }`}
      >
        <div className="flex-1 min-w-0 flex flex-col justify-between h-full gap-2">
          <div className="space-y-1.5">
            <div className="text-[9px] uppercase tracking-[0.16em] text-white/60 font-semibold">
              Informasi Layanan Toko
            </div>
            {pickupAddress ? (
              <div className="flex items-start gap-1.5 text-[11px] text-white/90 leading-snug">
                <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-white/70" />
                <span className="line-clamp-2">{pickupAddress}</span>
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-white/85">
              {openHours ? (
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3 h-3 text-white/70 shrink-0" />
                  <span className="truncate">{openHours}</span>
                </span>
              ) : null}
              {whatsappNumber ? (
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <MessageCircle className="w-3 h-3 text-white/70 shrink-0" />
                  <span>{whatsappNumber}</span>
                </span>
              ) : null}
            </div>
          </div>

          <div className="pt-2 border-t border-white/15 flex items-start gap-1.5">
            <ShieldCheck
              className="w-3.5 h-3.5 shrink-0 mt-0.5"
              style={{ color: tierAccentHex }}
            />
            <p
              className={`${
                isExport ? 'text-[11px]' : 'text-[10px]'
              } text-white/80 leading-relaxed line-clamp-3`}
            >
              {securityNote}
            </p>
          </div>
        </div>

        {qrDataUrl ? (
          <div className="shrink-0 flex flex-col items-center">
            <div className="bg-white p-1.5 rounded-xl shadow-md">
              <img
                src={qrDataUrl}
                alt={qrCaption || 'QR Code Toko'}
                className={
                  isExport ? 'w-24 h-24 block' : compact ? 'w-16 h-16 block' : 'w-[76px] h-[76px] block'
                }
              />
            </div>
            {qrCaption ? (
              <div
                className={`mt-1.5 text-center text-white/75 font-medium leading-tight ${
                  isExport ? 'text-[9px] max-w-[104px]' : 'text-[8.5px] max-w-[84px]'
                }`}
              >
                {qrCaption}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
};

export const MemberCardView: React.FC<MemberCardViewProps> = ({
  tenantOrStoreName,
  branchName,
  memberName,
  posLevel,
  memberIdDisplay,
  joinedDateLabel = '',
  cardConfig,
  storeSlug,
  whatsappNumber,
  pickupAddress,
  openHours,
  side: controlledSide,
  onSideChange,
  showSideToggle = true,
  showPosLevelHint = false,
  canToggleRevealId = false,
  isIdRevealed = false,
  onToggleRevealId,
  enableExport = false,
  exportFilePrefix,
  compact = false,
  className = '',
}) => {
  const [internalSide, setInternalSide] = useState<'front' | 'back'>('front');
  const activeSide = controlledSide ?? internalSide;
  const setSide = (next: 'front' | 'back') => {
    if (onSideChange) onSideChange(next);
    else setInternalSide(next);
  };

  const [frontBgFailed, setFrontBgFailed] = useState(false);
  const [backBgFailed, setBackBgFailed] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [exportingMode, setExportingMode] = useState<null | 'png-front' | 'png-back' | 'pdf'>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  // Inline Data URLs for CORS-safe PNG/PDF export
  const [exportInlineAssets, setExportInlineAssets] = useState<{
    frontBg: string;
    backBg: string;
  }>({ frontBg: '', backBg: '' });

  const exportFrontRef = useRef<HTMLDivElement | null>(null);
  const exportBackRef = useRef<HTMLDivElement | null>(null);

  const cfg = cardConfig || DEFAULT_ONLINE_STORE_MEMBER_CARD_CONFIG;
  const tier = useMemo(() => getOnlineStoreExclusiveTier(posLevel), [posLevel]);
  const resolvedTierAccentHex = useMemo(
    () => resolveMemberCardTierAccentHex(posLevel, cfg),
    [posLevel, cfg]
  );
  const identity = useMemo(
    () =>
      resolveMemberCardIdentityParts({
        tenantOrStoreName,
        branchName,
      }),
    [tenantOrStoreName, branchName]
  );

  // Reset image error flags when URLs change
  useEffect(() => {
    setFrontBgFailed(false);
  }, [cfg.frontBgUrl]);
  useEffect(() => {
    setBackBgFailed(false);
  }, [cfg.backBgUrl]);

  const qrPayload = useMemo(
    () =>
      resolveMemberCardQrPayload({
        qrEnabled: cfg.qrEnabled,
        qrTarget: cfg.qrTarget,
        storeSlug,
        whatsappNumber,
      }),
    [cfg.qrEnabled, cfg.qrTarget, storeSlug, whatsappNumber]
  );

  useEffect(() => {
    let cancelled = false;
    if (!qrPayload?.url) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(qrPayload.url, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 240,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [qrPayload?.url]);

  const gradientCss = useMemo(() => {
    if (cfg.presetId === 'tier-adaptive') {
      return `linear-gradient(135deg, ${tier.gradientFrom} 0%, ${tier.gradientVia} 52%, ${tier.gradientTo} 100%)`;
    }
    const preset =
      ONLINE_STORE_MEMBER_CARD_PRESET_MAP[cfg.presetId] ||
      ONLINE_STORE_MEMBER_CARD_PRESET_MAP['obsidian'];
    return `linear-gradient(135deg, ${preset.gradientFrom} 0%, ${preset.gradientVia} 52%, ${preset.gradientTo} 100%)`;
  }, [cfg.presetId, tier]);

  const effectiveFrontBg = !frontBgFailed && cfg.frontBgUrl ? cfg.frontBgUrl : '';
  const effectiveBackBg = !backBgFailed && cfg.backBgUrl ? cfg.backBgUrl : '';

  const prepareExportAssets = async () => {
    const [frontBg, backBg] = await Promise.all([
      effectiveFrontBg ? fetchImageAsInlineDataUrl(effectiveFrontBg) : Promise.resolve(''),
      effectiveBackBg ? fetchImageAsInlineDataUrl(effectiveBackBg) : Promise.resolve(''),
    ]);
    setExportInlineAssets({ frontBg, backBg });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  };

  const triggerDownload = (dataUrl: string, filename: string) => {
    const link = document.createElement('a');
    link.download = filename;
    link.href = dataUrl;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleExportPng = async (targetSide: 'front' | 'back') => {
    if (!enableExport || exportingMode) return;
    setExportError(null);
    setExportingMode(targetSide === 'front' ? 'png-front' : 'png-back');
    try {
      await prepareExportAssets();
      const node = targetSide === 'front' ? exportFrontRef.current : exportBackRef.current;
      if (!node) throw new Error('Kanvas kartu belum siap.');
      const pngDataUrl = await toPng(node, {
        pixelRatio: 2.5,
        cacheBust: true,
      });
      const prefix = sanitizeExportSlug(exportFilePrefix || `${identity.primaryName}-${memberName}`);
      triggerDownload(pngDataUrl, `${prefix}-${targetSide === 'front' ? 'depan' : 'belakang'}.png`);
    } catch {
      setExportError('Gagal mengekspor PNG. Coba ulangi beberapa saat lagi.');
    } finally {
      setExportingMode(null);
    }
  };

  const handleExportPdf = async () => {
    if (!enableExport || exportingMode) return;
    setExportError(null);
    setExportingMode('pdf');
    try {
      await prepareExportAssets();
      if (!exportFrontRef.current || !exportBackRef.current) {
        throw new Error('Kanvas kartu belum siap.');
      }
      const [frontPng, backPng] = await Promise.all([
        toPng(exportFrontRef.current, { pixelRatio: 2.5, cacheBust: true }),
        toPng(exportBackRef.current, { pixelRatio: 2.5, cacheBust: true }),
      ]);
      // Standard CR80 ID-1 card size: 85.6mm x 54mm (2 pages: front & back)
      const pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: [85.6, 54],
      });
      pdf.addImage(frontPng, 'PNG', 0, 0, 85.6, 54);
      pdf.addPage([85.6, 54], 'landscape');
      pdf.addImage(backPng, 'PNG', 0, 0, 85.6, 54);
      const prefix = sanitizeExportSlug(exportFilePrefix || `${identity.primaryName}-${memberName}`);
      pdf.save(`${prefix}-kartu-member-2sisi.pdf`);
    } catch {
      setExportError('Gagal membuat file PDF 2 sisi. Coba ulangi beberapa saat lagi.');
    } finally {
      setExportingMode(null);
    }
  };

  const sharedFaceProps = {
    primaryName: identity.primaryName,
    branchLabel: identity.branchLabel,
    memberName,
    posLevelLabel: tier.posLevel,
    tierLabel: tier.label,
    tierAccentHex: resolvedTierAccentHex,
    tierBackHeaderBg: tier.backHeaderBg,
    gradientCss,
    overlayOpacity: cfg.overlayOpacity,
    memberIdDisplay,
    joinedDateLabel: joinedDateLabel || '',
    showPosLevelHint,
    canToggleRevealId,
    isIdRevealed,
    onToggleRevealId,
    qrDataUrl,
    qrCaption: qrPayload?.caption || '',
    pickupAddress: String(pickupAddress || '').trim(),
    openHours: String(openHours || '').trim(),
    whatsappNumber: String(whatsappNumber || '').trim(),
    securityNote: cfg.securityNote,
    compact,
  };

  return (
    <div className={`space-y-2.5 ${className}`}>
      {showSideToggle ? (
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            Kartu Member Digital
          </span>
          <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/80 p-0.5 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setSide('front')}
              className={`px-2.5 py-1 rounded-md transition-colors ${
                activeSide === 'front'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              Depan
            </button>
            <button
              type="button"
              onClick={() => setSide('back')}
              className={`px-2.5 py-1 rounded-md transition-colors inline-flex items-center gap-1 ${
                activeSide === 'back'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <RotateCw className="w-3 h-3" />
              Belakang
            </button>
          </div>
        </div>
      ) : null}

      <CardFaceRenderer
        {...sharedFaceProps}
        mode="preview"
        side={activeSide}
        bgUrl={activeSide === 'front' ? effectiveFrontBg : effectiveBackBg}
        onBgError={() => {
          if (activeSide === 'front') setFrontBgFailed(true);
          else setBackBgFailed(true);
        }}
      />

      {enableExport ? (
        <div className="space-y-1.5 pt-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={Boolean(exportingMode)}
              onClick={() => void handleExportPng('front')}
              className="flex-1 min-w-[120px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors disabled:opacity-50"
            >
              {exportingMode === 'png-front' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>PNG Depan</span>
            </button>
            <button
              type="button"
              disabled={Boolean(exportingMode)}
              onClick={() => void handleExportPng('back')}
              className="flex-1 min-w-[120px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors disabled:opacity-50"
            >
              {exportingMode === 'png-back' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>PNG Belakang</span>
            </button>
            <button
              type="button"
              disabled={Boolean(exportingMode)}
              onClick={() => void handleExportPdf()}
              className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 text-white text-xs font-semibold transition-colors disabled:opacity-50"
            >
              {exportingMode === 'pdf' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileDown className="w-3.5 h-3.5" />
              )}
              <span>PDF (2 Sisi)</span>
            </button>
          </div>
          {exportError ? (
            <p className="text-[11px] text-rose-600 dark:text-rose-400">{exportError}</p>
          ) : null}

          {/* Dedicated clean off-screen nodes for pixel-accurate CR80 PNG/PDF capture */}
          <div
            aria-hidden="true"
            className="fixed -left-[9999px] top-0 pointer-events-none opacity-100 flex flex-col gap-4"
          >
            <div ref={exportFrontRef}>
              <CardFaceRenderer
                {...sharedFaceProps}
                mode="export"
                side="front"
                bgUrl={exportInlineAssets.frontBg}
                showPosLevelHint={false}
                canToggleRevealId={false}
              />
            </div>
            <div ref={exportBackRef}>
              <CardFaceRenderer
                {...sharedFaceProps}
                mode="export"
                side="back"
                bgUrl={exportInlineAssets.backBg}
                showPosLevelHint={false}
                canToggleRevealId={false}
              />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
