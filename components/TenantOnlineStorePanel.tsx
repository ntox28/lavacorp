import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import QRCode from 'qrcode';
import type { BranchItem } from '../types';
import {
  BUILTIN_ONLINE_STORE_TEMPLATES,
  DEFAULT_ONLINE_STORE_MEMBER_CARD_CONFIG,
  DEFAULT_ONLINE_STORE_MEMBER_CARD_SECURITY_NOTE,
  ONLINE_STORE_BACKUP_CHUNK_SIZE,
  ONLINE_STORE_BACKUP_FORMAT,
  ONLINE_STORE_CUSTOMER_PRICE_LEVELS,
  ONLINE_STORE_MAX_MEMBER_CARD_BG_BYTES,
  ONLINE_STORE_MEMBER_CARD_PRESETS,
  ONLINE_STORE_THEME_PRESETS,
  buildOnlineStorePublicUrl,
  formatOnlineStoreMemberId,
  getOnlineStoreExclusiveTier,
  isCategoryAreaBased,
  resolveMemberCardTierAccentHex,
  type OnlineStoreAssetCategory,
  type OnlineStoreBackupPayload,
  type OnlineStoreCustomerPriceLevel,
  type OnlineStoreMemberCardConfig,
  type OnlineStoreMemberCardPresetId,
  type OnlineStoreMemberCardQrTarget,
  type OnlineStoreRestoreAssetStatus,
  type OnlineStoreRestorePreviewResult,
  type OnlineStoreStorageAssetItem,
  type OnlineStoreTemplateCode,
  type OnlineStoreTemplateMeta,
  type OnlineStoreThemePresetId,
  type TenantOnlineStoreConfig,
  type TenantOnlineStoreProductAdminRow,
} from '../shared/onlineStoreTypes';
import { MemberCardView } from './shared/MemberCardView';
import type { AddonCode, EffectiveAddonAccess } from '../shared/tenantAiTypes';
import type { TenantAddonsSnapshotState } from './TenantAddonsHubPanel';
import { getPlatformOrderDomain } from '../shared/platformDomainConfig';
import {
  buildWorkspaceCacheKey,
  getWorkspaceSessionCache,
  invalidateWorkspaceCacheByPrefix,
  setWorkspaceSessionCache,
} from '../src/utils/workspaceSessionCache';

interface CachedOnlineStoreConfigPayload {
  schemaNotReady: boolean;
  access: EffectiveAddonAccess | null;
  store: TenantOnlineStoreConfig | null;
  templates: OnlineStoreTemplateMeta[];
  catalogRows: TenantOnlineStoreProductAdminRow[];
}

interface TenantOnlineStorePanelProps {
  tenantId?: string | null;
  addonAccessSnapshot?: EffectiveAddonAccess | null;
  addonsSnapshot?: TenantAddonsSnapshotState | null;
  onAddonsSnapshotUpdated?: (next: TenantAddonsSnapshotState) => void;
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
  onAddonStatusChanged?: () => void;
}

const MAX_UPLOAD_BYTES_LOGO = 250 * 1024;
const MAX_UPLOAD_BYTES_BANNER = 500 * 1024;
const MAX_UPLOAD_BYTES_PRODUCT = 250 * 1024;

async function compressImageToDataUrl(
  file: File,
  maxWidth: number,
  maxHeight: number,
  maxBytes: number,
  preferAlpha = false
): Promise<{ dataUrl: string; sizeBytes: number }> {
  const allowedMimes = ['image/png', 'image/jpeg', 'image/webp'];
  if (!allowedMimes.includes(file.type)) {
    throw new Error('Format file harus PNG, JPG, atau WebP (SVG/GIF/PDF tidak diizinkan).');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Ukuran file sumber terlalu besar (maks. 15 MB sebelum kompresi).');
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca gambar. Pastikan file tidak rusak.'));
      el.src = bitmapUrl;
    });

    const scale = Math.min(1, maxWidth / (img.width || 1), maxHeight / (img.height || 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Browser tidak mendukung kompresi gambar.');
    ctx.drawImage(img, 0, 0, width, height);

    const qualities = [0.85, 0.72, 0.58, 0.45];
    const mimeCandidates: ('image/webp' | 'image/png' | 'image/jpeg')[] = preferAlpha
      ? ['image/webp', 'image/png', 'image/jpeg']
      : ['image/webp', 'image/jpeg'];

    for (const mime of mimeCandidates) {
      const attempts = mime === 'image/png' ? [1] : qualities;
      for (const quality of attempts) {
        const dataUrl = canvas.toDataURL(mime, quality);
        if (!dataUrl.startsWith(`data:${mime};base64,`)) continue;
        const base64Len = dataUrl.split(',')[1]?.length || 0;
        const approxBytes = Math.floor((base64Len * 3) / 4);
        if (approxBytes > 0 && approxBytes <= maxBytes) {
          return { dataUrl, sizeBytes: approxBytes };
        }
      }
    }

    throw new Error(
      `Ukuran gambar setelah kompresi masih melebihi batas ${Math.round(maxBytes / 1024)} KB. Gunakan gambar beresolusi lebih kecil.`
    );
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

const formatExpiryDate = (iso: string | null | undefined): string => {
  if (!iso) return 'Tanpa batas waktu';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
};

const TenantOnlineStorePanel: React.FC<TenantOnlineStorePanelProps> = ({
  tenantId,
  addonAccessSnapshot = null,
  addonsSnapshot = null,
  onAddonsSnapshotUpdated,
  branches,
  storeName,
  storePhone = '',
  storeAddress = '',
  storeOpenHours = '',
  tenantFallbackLogoUrl = '',
  isTenantOwner,
  currentUserLevel,
  isDemoMode,
  getAccessToken,
  supportContact,
  onAddonStatusChanged,
}) => {
  const canManageMemberCard = isTenantOwner || currentUserLevel === 'Admin';
  const configCacheKey = useMemo(
    () => buildWorkspaceCacheKey(tenantId, 'global', 'onlineStore:config', 'default'),
    [tenantId]
  );
  const initialCachedConfig = !isDemoMode
    ? getWorkspaceSessionCache<CachedOnlineStoreConfigPayload>(configCacheKey)
    : null;
  const initialStore = initialCachedConfig?.store ?? null;

  const [isLoading, setIsLoading] = useState(() => !isDemoMode && !initialCachedConfig);
  const [schemaNotReady, setSchemaNotReady] = useState(
    () => initialCachedConfig?.schemaNotReady ?? false
  );
  const [access, setAccess] = useState<EffectiveAddonAccess | null>(
    () => addonAccessSnapshot ?? initialCachedConfig?.access ?? null
  );
  const [store, setStore] = useState<TenantOnlineStoreConfig | null>(() => initialStore);
  const [templates, setTemplates] = useState<OnlineStoreTemplateMeta[]>(() =>
    initialCachedConfig?.templates && initialCachedConfig.templates.length > 0
      ? initialCachedConfig.templates
      : [...BUILTIN_ONLINE_STORE_TEMPLATES]
  );
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(
    null
  );
  const hasHydratedConfigRef = useRef(Boolean(initialCachedConfig));
  const hasHydratedFormRef = useRef(Boolean(initialStore));
  const ownerToggleSeqRef = useRef(0);

  // Initialize state
  const defaultBranchId = useMemo(() => {
    const def = branches.find((b) => b.isDefault) || branches[0];
    return def?.id || '';
  }, [branches]);
  const [initBranchId, setInitBranchId] = useState<string>(defaultBranchId);
  const [isInitializing, setIsInitializing] = useState(false);

  // Owner add-on self-toggle
  const [isTogglingOwnerAddon, setIsTogglingOwnerAddon] = useState(false);

  // Form state for store settings
  const [displayName, setDisplayName] = useState(
    () => initialStore?.storeDisplayName || storeName || ''
  );
  const [tagline, setTagline] = useState(() => initialStore?.tagline || '');
  const [targetBranchId, setTargetBranchId] = useState(
    () => initialStore?.targetBranchId || defaultBranchId
  );
  const [templateCode, setTemplateCode] = useState<OnlineStoreTemplateCode>(
    () => initialStore?.templateCode || 'katalog-bersih'
  );
  const [themePreset, setThemePreset] = useState<OnlineStoreThemePresetId>(
    () => initialStore?.themePreset || 'slate'
  );
  const [logoUrl, setLogoUrl] = useState(() => initialStore?.logoUrl || '');
  const [logoStoragePath, setLogoStoragePath] = useState<string | null>(
    () => initialStore?.logoStoragePath || null
  );
  const [bannerUrl, setBannerUrl] = useState(() => initialStore?.bannerUrl || '');
  const [bannerStoragePath, setBannerStoragePath] = useState<string | null>(
    () => initialStore?.bannerStoragePath || null
  );
  const [whatsappNumber, setWhatsappNumber] = useState(
    () => initialStore?.whatsappNumber || storePhone || ''
  );
  const [pickupAddress, setPickupAddress] = useState(
    () => initialStore?.pickupAddress || storeAddress || ''
  );
  const [openHours, setOpenHours] = useState(
    () => initialStore?.openHours || storeOpenHours || ''
  );
  const [allowPickup, setAllowPickup] = useState(() => initialStore?.allowPickup !== false);
  const [allowDelivery, setAllowDelivery] = useState(() => initialStore?.allowDelivery !== false);
  const [customerAccountsEnabled, setCustomerAccountsEnabled] = useState(
    () => initialStore?.customerAccountsEnabled === true
  );
  const [checkoutNote, setCheckoutNote] = useState(() => initialStore?.checkoutNote || '');
  const [isPublished, setIsPublished] = useState(() => Boolean(initialStore?.isPublished));
  const [isOpen, setIsOpen] = useState(() => initialStore?.isOpen !== false);
  const [closedMessage, setClosedMessage] = useState(
    () =>
      initialStore?.closedMessage ||
      'Toko sedang tutup sementara. Silakan hubungi WhatsApp kami.'
  );
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [uploadingAsset, setUploadingAsset] = useState<'logo' | 'banner' | number | null>(null);
  const [mediaFeedback, setMediaFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // QR Code & Copy feedback
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Curated Catalog state
  const [catalogRows, setCatalogRows] = useState<TenantOnlineStoreProductAdminRow[]>(
    () => initialCachedConfig?.catalogRows ?? []
  );
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(false);
  const [isSavingCatalog, setIsSavingCatalog] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogFilter, setCatalogFilter] = useState<'all' | 'published' | 'hidden'>('all');
  const [expandedProductId, setExpandedProductId] = useState<number | null>(null);
  const [activeSubSection, setActiveSubSection] = useState<
    'setup' | 'catalog' | 'member-card' | 'backup'
  >('setup');

  // Digital Member Card state (lazy-loaded ONLY when sub-tab 'member-card' is opened)
  const [memberCardConfig, setMemberCardConfig] = useState<OnlineStoreMemberCardConfig>(
    () => ({ ...DEFAULT_ONLINE_STORE_MEMBER_CARD_CONFIG })
  );
  const [memberCardLoadedStoreId, setMemberCardLoadedStoreId] = useState<string | null>(null);
  const [isLoadingMemberCard, setIsLoadingMemberCard] = useState(false);
  const [isSavingMemberCard, setIsSavingMemberCard] = useState(false);
  const [uploadingCardBg, setUploadingCardBg] = useState<'card_front' | 'card_back' | null>(null);
  const [memberCardFeedback, setMemberCardFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [memberCardPreviewSide, setMemberCardPreviewSide] = useState<'front' | 'back'>('front');
  const [memberCardPreviewPosLevel, setMemberCardPreviewPosLevel] =
    useState<OnlineStoreCustomerPriceLevel>('Reseller');
  const [memberCardVerifiedBranchName, setMemberCardVerifiedBranchName] = useState<string>('');
  const [memberCardVerifiedStoreName, setMemberCardVerifiedStoreName] = useState<string>('');

  const [productPhotoNotice, setProductPhotoNotice] = useState<{
    productId: number;
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Online Store JSON Backup & Restore state (terisolasi dari Restore POS / Aplikasi Lama)
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);
  const [isExportingBackup, setIsExportingBackup] = useState(false);
  const [backupFileName, setBackupFileName] = useState('');
  const [parsedBackupJson, setParsedBackupJson] = useState<OnlineStoreBackupPayload | null>(null);
  const [isPreviewingRestore, setIsPreviewingRestore] = useState(false);
  const [restorePreview, setRestorePreview] = useState<OnlineStoreRestorePreviewResult | null>(null);
  const [restoreApplyConfig, setRestoreApplyConfig] = useState(true);
  const [restoreApplyProducts, setRestoreApplyProducts] = useState(true);
  const [restoreReplaceCuration, setRestoreReplaceCuration] = useState(false);
  const [restoreConfirmed, setRestoreConfirmed] = useState(false);
  const [isExecutingRestore, setIsExecutingRestore] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState<{
    currentBatch: number;
    totalBatches: number;
    savedCount: number;
    totalTarget: number;
  } | null>(null);
  const [backupFeedback, setBackupFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  // Storage Asset Manager & Safe Delete Confirmation Modal state
  const [assetLibraryTarget, setAssetLibraryTarget] = useState<
    'logo' | 'banner' | { productId: number } | 'manage' | null
  >(null);
  const [assetLibraryCategory, setAssetLibraryCategory] = useState<
    'all' | OnlineStoreAssetCategory | 'unused'
  >('all');
  const [storageAssets, setStorageAssets] = useState<OnlineStoreStorageAssetItem[]>([]);
  const [isLoadingAssets, setIsLoadingAssets] = useState(false);
  const [assetLibraryFeedback, setAssetLibraryFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [deletingAssetPath, setDeletingAssetPath] = useState<string | null>(null);
  const [confirmDeleteStoragePath, setConfirmDeleteStoragePath] = useState<string | null>(null);
  const [removeAssetConfirm, setRemoveAssetConfirm] = useState<
    | { kind: 'logo'; storagePath: string | null }
    | { kind: 'banner'; storagePath: string | null }
    | { kind: 'product'; productId: number; productName: string; storagePath: string | null }
    | null
  >(null);
  const [isProcessingRemoveAsset, setIsProcessingRemoveAsset] = useState(false);

  useEffect(() => {
    if (!initBranchId && defaultBranchId) {
      setInitBranchId(defaultBranchId);
    }
  }, [defaultBranchId, initBranchId]);

  const hydrateStoreForm = useCallback(
    (cfg: TenantOnlineStoreConfig | null) => {
      if (!cfg) return;
      setDisplayName(cfg.storeDisplayName || storeName || '');
      setTagline(cfg.tagline || '');
      setTargetBranchId(cfg.targetBranchId || defaultBranchId);
      setTemplateCode(cfg.templateCode || 'katalog-bersih');
      setThemePreset(cfg.themePreset || 'slate');
      setLogoUrl(cfg.logoUrl || '');
      setLogoStoragePath(cfg.logoStoragePath || null);
      setBannerUrl(cfg.bannerUrl || '');
      setBannerStoragePath(cfg.bannerStoragePath || null);
      setWhatsappNumber(cfg.whatsappNumber || storePhone || '');
      setPickupAddress(cfg.pickupAddress || storeAddress || '');
      setOpenHours(cfg.openHours || storeOpenHours || '');
      setAllowPickup(cfg.allowPickup !== false);
      setAllowDelivery(cfg.allowDelivery !== false);
      setCustomerAccountsEnabled(cfg.customerAccountsEnabled === true);
      setCheckoutNote(cfg.checkoutNote || '');
      setIsPublished(Boolean(cfg.isPublished));
      setIsOpen(cfg.isOpen !== false);
      setClosedMessage(
        cfg.closedMessage || 'Toko sedang tutup sementara. Silakan hubungi WhatsApp kami.'
      );
    },
    [defaultBranchId, storeAddress, storeName, storeOpenHours, storePhone]
  );

  const invalidateRelatedOnlineStoreCaches = useCallback(() => {
    invalidateWorkspaceCacheByPrefix(
      buildWorkspaceCacheKey(tenantId, 'global', 'onlineStore:config', '')
    );
    invalidateWorkspaceCacheByPrefix(
      buildWorkspaceCacheKey(tenantId, 'global', 'addons:status', '')
    );
    if (tenantId) {
      const prefix = `${tenantId.trim()}::`;
      for (const branch of branches) {
        invalidateWorkspaceCacheByPrefix(`${prefix}${branch.id}::onlineStore:summary::`);
        invalidateWorkspaceCacheByPrefix(`${prefix}${branch.id}::onlineStore:customers::`);
      }
      invalidateWorkspaceCacheByPrefix(`${prefix}default-branch::onlineStore:summary::`);
      invalidateWorkspaceCacheByPrefix(`${prefix}default-branch::onlineStore:customers::`);
    }
  }, [branches, tenantId]);

  const loadCatalog = useCallback(
    async (branchOverride?: string) => {
      if (isDemoMode) return;
      setIsLoadingCatalog(true);
      try {
        const token = await getAccessToken();
        if (!token) return;
        const query = branchOverride ? `?branchId=${encodeURIComponent(branchOverride)}` : '';
        const res = await fetch(`/api/tenant/online-store/products${query}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.ok) {
          const nextRows: TenantOnlineStoreProductAdminRow[] = Array.isArray(data.products)
            ? data.products
            : [];
          setCatalogRows(nextRows);
          const existing = getWorkspaceSessionCache<CachedOnlineStoreConfigPayload>(configCacheKey);
          if (existing) {
            setWorkspaceSessionCache(configCacheKey, {
              ...existing,
              catalogRows: nextRows,
            });
          }
        }
      } catch {
        // Non-blocking
      } finally {
        setIsLoadingCatalog(false);
      }
    },
    [configCacheKey, getAccessToken, isDemoMode]
  );

  const loadConfig = useCallback(
    async (opts?: { fresh?: boolean; silent?: boolean; forceHydrateForm?: boolean }) => {
      if (isDemoMode) {
        setIsLoading(false);
        setSchemaNotReady(false);
        setAccess({
          addonCode: 'online_store',
          canAccess: false,
          isEnabled: false,
          revokedByDeveloper: false,
          disabledByOwner: false,
          tenantActive: true,
          tenantStatus: 'active',
          tenantExpiry: null,
          startsAt: null,
          expiresAt: null,
          effectiveExpiry: null,
          lockReason: 'ADDON_DISABLED',
          lockMessage:
            'Mode Demo hanya menampilkan pratinjau struktur Online Store tanpa membuat domain publik.',
          deactivationReason: '',
          agreementNote: '',
        });
        setStore(null);
        setTemplates([...BUILTIN_ONLINE_STORE_TEMPLATES]);
        return;
      }

      const silent = Boolean(opts?.silent) || hasHydratedConfigRef.current;
      const forceFresh = Boolean(opts?.fresh);
      if (!silent) {
        setIsLoading(true);
        setIsLoadingCatalog(true);
      }
      try {
        const token = await getAccessToken();
        if (!token) {
          setFeedback({ type: 'error', text: 'Sesi login tidak ditemukan. Muat ulang halaman.' });
          return;
        }
        const configUrl = forceFresh
          ? '/api/tenant/online-store/config?fresh=1'
          : '/api/tenant/online-store/config';
        const [configRes, productsRes] = await Promise.all([
          fetch(configUrl, {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
          }),
          fetch('/api/tenant/online-store/products', {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
          }).catch(() => null),
        ]);
        const data = await configRes.json().catch(() => ({}));
        if (!configRes.ok || !data?.ok) {
          setFeedback({
            type: 'error',
            text: data?.error || 'Gagal memuat pengaturan Online Store.',
          });
          return;
        }
        const nextSchemaNotReady = Boolean(data.schemaNotReady);
        const nextAccess = (data.addonAccess || data.access || null) as EffectiveAddonAccess | null;
        const nextStore = (data.store || null) as TenantOnlineStoreConfig | null;
        const nextTemplates: OnlineStoreTemplateMeta[] =
          Array.isArray(data.templates) && data.templates.length > 0
            ? data.templates
            : [...BUILTIN_ONLINE_STORE_TEMPLATES];

        setSchemaNotReady(nextSchemaNotReady);
        setAccess(nextAccess);
        setStore(nextStore);
        setTemplates(nextTemplates);

        let resolvedCatalogRows: TenantOnlineStoreProductAdminRow[] =
          getWorkspaceSessionCache<CachedOnlineStoreConfigPayload>(configCacheKey)?.catalogRows ?? [];

        if (nextStore) {
          if (!hasHydratedFormRef.current || opts?.forceHydrateForm) {
            hydrateStoreForm(nextStore);
            hasHydratedFormRef.current = true;
          }
          if (productsRes && productsRes.ok) {
            const prodData = await productsRes.json().catch(() => ({}));
            if (prodData?.ok && Array.isArray(prodData.products)) {
              resolvedCatalogRows = prodData.products;
              setCatalogRows(prodData.products);
            } else {
              void loadCatalog(nextStore.targetBranchId);
            }
          } else {
            void loadCatalog(nextStore.targetBranchId);
          }
        }

        hasHydratedConfigRef.current = true;
        setWorkspaceSessionCache<CachedOnlineStoreConfigPayload>(configCacheKey, {
          schemaNotReady: nextSchemaNotReady,
          access: nextAccess,
          store: nextStore,
          templates: nextTemplates,
          catalogRows: resolvedCatalogRows,
        });
      } catch (err: any) {
        setFeedback({ type: 'error', text: err?.message || 'Koneksi ke server bermasalah.' });
      } finally {
        setIsLoading(false);
        setIsLoadingCatalog(false);
      }
    },
    [configCacheKey, getAccessToken, hydrateStoreForm, isDemoMode, loadCatalog]
  );

  useEffect(() => {
    void loadConfig({ fresh: false, silent: hasHydratedConfigRef.current });
  }, [loadConfig]);

  // Generate QR code whenever store slug is available
  useEffect(() => {
    if (!store?.slug) {
      setQrDataUrl('');
      return;
    }
    const url = buildOnlineStorePublicUrl(store.slug);
    let cancelled = false;
    QRCode.toDataURL(url, { width: 220, margin: 2, color: { dark: '#0f172a', light: '#ffffff' } })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [store?.slug]);

  useEffect(() => {
    if (isDemoMode || !addonAccessSnapshot || isTogglingOwnerAddon) return;
    setAccess(addonAccessSnapshot);
  }, [addonAccessSnapshot, isDemoMode, isTogglingOwnerAddon]);

  const handleToggleOwnerAddon = async (nextEnabled: boolean) => {
    if (!isTenantOwner || isDemoMode || isTogglingOwnerAddon) return;
    const currentAccess = access;
    if (!currentAccess || (!currentAccess.canAccess && currentAccess.lockReason !== 'DISABLED_BY_OWNER')) {
      return;
    }

    const seq = ++ownerToggleSeqRef.current;
    const previousAccess = currentAccess;
    const previousConfigCache =
      getWorkspaceSessionCache<CachedOnlineStoreConfigPayload>(configCacheKey);
    const previousAddonsSnapshot: TenantAddonsSnapshotState | null = addonsSnapshot
      ? {
          ...addonsSnapshot,
          addons: { ...addonsSnapshot.addons },
        }
      : null;

    // Optimistic UI update seketika (<16ms) termasuk saklar menu Sidebar/MobileNav
    const optimisticAccess: EffectiveAddonAccess = {
      ...currentAccess,
      disabledByOwner: !nextEnabled,
      canAccess: nextEnabled,
      lockReason: nextEnabled ? null : 'DISABLED_BY_OWNER',
      lockMessage: nextEnabled
        ? ''
        : 'Online Store sedang dinonaktifkan sementara oleh Owner.',
    };
    setAccess(optimisticAccess);
    if (previousConfigCache) {
      setWorkspaceSessionCache(configCacheKey, {
        ...previousConfigCache,
        access: optimisticAccess,
      });
    }
    if (previousAddonsSnapshot && onAddonsSnapshotUpdated) {
      onAddonsSnapshotUpdated({
        ...previousAddonsSnapshot,
        addons: {
          ...previousAddonsSnapshot.addons,
          online_store: optimisticAccess,
        },
        fetchedAt: Date.now(),
        isDirty: false,
      });
    }

    setIsTogglingOwnerAddon(true);
    setFeedback(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        if (seq === ownerToggleSeqRef.current) {
          setAccess(previousAccess);
          if (previousConfigCache) {
            setWorkspaceSessionCache(configCacheKey, previousConfigCache);
          }
          if (previousAddonsSnapshot && onAddonsSnapshotUpdated) {
            onAddonsSnapshotUpdated(previousAddonsSnapshot);
          }
        }
        setFeedback({
          type: 'error',
          text: 'Sesi login tidak ditemukan. Perubahan saklar dibatalkan.',
        });
        return;
      }
      const res = await fetch('/api/tenant/addons/online_store/owner-toggle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      const data = await res.json().catch(() => ({}));
      if (seq !== ownerToggleSeqRef.current) return;

      if (!res.ok || !data?.ok) {
        // Rollback ke status otoritatif dari server (jika dikembalikan) atau ke snapshot sebelumnya
        const serverAccess = (data?.access || null) as EffectiveAddonAccess | null;
        const rollbackAccess = serverAccess || previousAccess;
        setAccess(rollbackAccess);
        if (previousConfigCache) {
          setWorkspaceSessionCache(configCacheKey, {
            ...previousConfigCache,
            access: rollbackAccess,
          });
        }
        if (data?.addons && typeof data.addons === 'object' && onAddonsSnapshotUpdated && tenantId) {
          onAddonsSnapshotUpdated({
            tenantId,
            addons: data.addons as Partial<Record<AddonCode, EffectiveAddonAccess>>,
            version: typeof data.version === 'string' ? data.version : previousAddonsSnapshot?.version ?? null,
            etag: res.headers.get('ETag') || (typeof data.etag === 'string' ? data.etag : previousAddonsSnapshot?.etag ?? null),
            fetchedAt: Date.now(),
            isDirty: false,
          });
        } else if (previousAddonsSnapshot && onAddonsSnapshotUpdated) {
          onAddonsSnapshotUpdated(previousAddonsSnapshot);
        }
        setFeedback({
          type: 'error',
          text:
            data?.error ||
            'Gagal memperbarui saklar add-on. Status dikembalikan ke kondisi semula.',
        });
        return;
      }

      // Commit langsung dari respons otoritatif server (tanpa double-fetch /addons/status maupun /config)
      const authoritativeAccess = (data.access || optimisticAccess) as EffectiveAddonAccess;
      setAccess(authoritativeAccess);
      invalidateRelatedOnlineStoreCaches();
      setWorkspaceSessionCache<CachedOnlineStoreConfigPayload>(configCacheKey, {
        schemaNotReady,
        access: authoritativeAccess,
        store,
        templates,
        catalogRows,
      });

      if (data.addons && typeof data.addons === 'object' && onAddonsSnapshotUpdated && tenantId) {
        onAddonsSnapshotUpdated({
          tenantId,
          addons: data.addons as Partial<Record<AddonCode, EffectiveAddonAccess>>,
          version: typeof data.version === 'string' ? data.version : null,
          etag: res.headers.get('ETag') || (typeof data.etag === 'string' ? data.etag : null),
          fetchedAt: Date.now(),
          isDirty: false,
        });
      } else {
        onAddonStatusChanged?.();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('nalamedia:online-store-addon-changed'));
        }
      }

      setFeedback({
        type: 'success',
        text: nextEnabled
          ? 'Add-on Online Store diaktifkan kembali oleh Owner.'
          : 'Add-on Online Store dinonaktifkan sementara oleh Owner (toko publik otomatis berhenti tayang).',
      });
    } catch (err: any) {
      if (seq === ownerToggleSeqRef.current) {
        setAccess(previousAccess);
        if (previousConfigCache) {
          setWorkspaceSessionCache(configCacheKey, previousConfigCache);
        }
        if (previousAddonsSnapshot && onAddonsSnapshotUpdated) {
          onAddonsSnapshotUpdated(previousAddonsSnapshot);
        }
      }
      setFeedback({
        type: 'error',
        text:
          err?.message
            ? `${err.message} Status dikembalikan ke kondisi semula.`
            : 'Gagal menghubungi server. Status dikembalikan ke kondisi semula.',
      });
    } finally {
      if (seq === ownerToggleSeqRef.current) {
        setIsTogglingOwnerAddon(false);
      }
    }
  };

  const handleInitializeStore = async () => {
    if (!isTenantOwner || isDemoMode) return;
    setIsInitializing(true);
    setFeedback(null);
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch('/api/tenant/online-store/initialize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ targetBranchId: initBranchId || defaultBranchId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setFeedback({ type: 'error', text: data?.error || 'Gagal menginisialisasi Online Store.' });
        return;
      }
      setStore(data.store);
      hydrateStoreForm(data.store);
      hasHydratedFormRef.current = true;
      invalidateRelatedOnlineStoreCaches();
      setWorkspaceSessionCache<CachedOnlineStoreConfigPayload>(configCacheKey, {
        schemaNotReady,
        access,
        store: data.store,
        templates,
        catalogRows,
      });
      setFeedback({
        type: 'success',
        text: `Link toko online berhasil dibuat: ${buildOnlineStorePublicUrl(data.store.slug)}. Pilih template & produk katalog lalu publikasikan.`,
      });
      void loadCatalog(data.store.targetBranchId);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Gagal menginisialisasi toko.' });
    } finally {
      setIsInitializing(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isTenantOwner || !store || isDemoMode) return;
    setIsSavingConfig(true);
    setFeedback(null);
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch('/api/tenant/online-store/config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          storeDisplayName: displayName,
          tagline,
          targetBranchId,
          templateCode,
          themePreset,
          logoUrl,
          logoStoragePath,
          bannerUrl,
          bannerStoragePath,
          whatsappNumber,
          pickupAddress,
          openHours,
          allowPickup,
          allowDelivery,
          customerAccountsEnabled,
          checkoutNote,
          isPublished,
          isOpen,
          closedMessage,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setFeedback({ type: 'error', text: data?.error || 'Gagal menyimpan pengaturan toko.' });
        return;
      }
      const prevBranchId = store.targetBranchId;
      setStore(data.store);
      hydrateStoreForm(data.store);
      hasHydratedFormRef.current = true;
      invalidateRelatedOnlineStoreCaches();
      setWorkspaceSessionCache<CachedOnlineStoreConfigPayload>(configCacheKey, {
        schemaNotReady,
        access,
        store: data.store,
        templates,
        catalogRows,
      });
      setFeedback({
        type: 'success',
        text: data.store.isPublished
          ? 'Pengaturan Online Store disimpan dan toko aktif tayang di publik.'
          : 'Pengaturan Online Store disimpan (status masih Draft / belum dipublikasikan).',
      });
      if (data.store.targetBranchId !== prevBranchId) {
        void loadCatalog(data.store.targetBranchId);
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Gagal menyimpan konfigurasi.' });
    } finally {
      setIsSavingConfig(false);
    }
  };

  const persistCatalogItemsBatch = useCallback(
    async (
      rowsToSave: TenantOnlineStoreProductAdminRow[]
    ): Promise<{ ok: true; publishedCount: number } | { ok: false; error: string }> => {
      const token = await getAccessToken();
      if (!token) {
        return { ok: false, error: 'Sesi login tidak ditemukan. Muat ulang halaman.' };
      }
      const chunkSize = 400;
      let latestPublishedCount = 0;
      for (let i = 0; i < rowsToSave.length; i += chunkSize) {
        const chunk = rowsToSave.slice(i, i + chunkSize).map((row) => ({
          productId: row.productId,
          isPublished: row.isPublished,
          displayOrder: row.displayOrder,
          publicTitle: row.publicTitle,
          publicDescription: row.publicDescription,
          imageUrl: row.imageUrl,
          imageStoragePath: row.imageStoragePath,
          allowCustomSize: row.allowCustomSize,
          minQty: row.minQty,
        }));
        const res = await fetch('/api/tenant/online-store/products', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ items: chunk }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          return { ok: false, error: data?.error || 'Gagal menyimpan katalog publik.' };
        }
        if (typeof data.publishedCount === 'number') {
          latestPublishedCount = data.publishedCount;
        }
      }
      return { ok: true, publishedCount: latestPublishedCount };
    },
    [getAccessToken]
  );

  const loadMemberCardConfig = useCallback(async () => {
    if (isDemoMode || !store?.id) return;
    setIsLoadingMemberCard(true);
    setMemberCardFeedback(null);
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch('/api/tenant/online-store/member-card-config', {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok && data.config) {
        setMemberCardConfig(data.config as OnlineStoreMemberCardConfig);
        setMemberCardVerifiedStoreName(String(data.storeDisplayName || '').trim());
        setMemberCardVerifiedBranchName(String(data.branchName || '').trim());
        setMemberCardLoadedStoreId(store.id);
      } else if (res.status === 403) {
        setMemberCardFeedback({
          type: 'error',
          text: data?.error || 'Hanya Owner atau Admin yang dapat mengelola desain kartu member.',
        });
      }
    } catch {
      setMemberCardFeedback({
        type: 'error',
        text: 'Gagal memuat konfigurasi kartu member. Coba muat ulang.',
      });
    } finally {
      setIsLoadingMemberCard(false);
    }
  }, [getAccessToken, isDemoMode, store?.id]);

  useEffect(() => {
    if (
      activeSubSection === 'member-card' &&
      store?.id &&
      !isDemoMode &&
      memberCardLoadedStoreId !== store.id &&
      !isLoadingMemberCard
    ) {
      void loadMemberCardConfig();
    }
  }, [activeSubSection, isDemoMode, isLoadingMemberCard, loadMemberCardConfig, memberCardLoadedStoreId, store?.id]);

  const handleUploadMemberCardBg = async (
    file: File | null,
    assetKind: 'card_front' | 'card_back'
  ) => {
    if (!file || !canManageMemberCard || !store || isDemoMode) return;
    setUploadingCardBg(assetKind);
    setMemberCardFeedback(null);
    try {
      const compressed = await compressImageToDataUrl(
        file,
        1080,
        680,
        ONLINE_STORE_MAX_MEMBER_CARD_BG_BYTES,
        false
      );
      const token = await getAccessToken();
      if (!token) {
        setMemberCardFeedback({
          type: 'error',
          text: 'Sesi login tidak ditemukan. Muat ulang halaman lalu coba kembali.',
        });
        return;
      }

      const res = await fetch('/api/tenant/online-store/assets/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          assetKind,
          dataUrl: compressed.dataUrl,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setMemberCardFeedback({
          type: 'error',
          text: data?.error || `Gagal mengunggah gambar background kartu (HTTP ${res.status}).`,
        });
        return;
      }

      const sizeKb = Math.max(1, Math.round(compressed.sizeBytes / 1024));
      if (assetKind === 'card_front') {
        setMemberCardConfig((prev) => ({
          ...prev,
          frontBgUrl: String(data.publicUrl || ''),
          frontBgStoragePath: String(data.storagePath || '') || null,
        }));
        setMemberCardPreviewSide('front');
        setMemberCardFeedback({
          type: 'success',
          text: `Background sisi depan (${sizeKb} KB) berhasil diunggah. Klik "Simpan Desain Kartu" untuk menerapkan.`,
        });
      } else {
        setMemberCardConfig((prev) => ({
          ...prev,
          backBgUrl: String(data.publicUrl || ''),
          backBgStoragePath: String(data.storagePath || '') || null,
        }));
        setMemberCardPreviewSide('back');
        setMemberCardFeedback({
          type: 'success',
          text: `Background sisi belakang (${sizeKb} KB) berhasil diunggah. Klik "Simpan Desain Kartu" untuk menerapkan.`,
        });
      }
    } catch (err: unknown) {
      setMemberCardFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memproses gambar background kartu.',
      });
    } finally {
      setUploadingCardBg(null);
    }
  };

  const handleSaveMemberCardConfig = async () => {
    if (!canManageMemberCard || !store || isDemoMode || isSavingMemberCard) return;
    setIsSavingMemberCard(true);
    setMemberCardFeedback(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        setMemberCardFeedback({
          type: 'error',
          text: 'Sesi login tidak ditemukan. Muat ulang halaman lalu coba kembali.',
        });
        return;
      }
      const res = await fetch('/api/tenant/online-store/member-card-config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          presetId: memberCardConfig.presetId,
          frontBgStoragePath: memberCardConfig.frontBgStoragePath,
          backBgStoragePath: memberCardConfig.backBgStoragePath,
          overlayOpacity: memberCardConfig.overlayOpacity,
          qrEnabled: memberCardConfig.qrEnabled && memberCardConfig.qrTarget !== 'off',
          qrTarget: memberCardConfig.qrEnabled ? memberCardConfig.qrTarget : 'off',
          securityNote: memberCardConfig.securityNote,
          tierColors: memberCardConfig.tierColors || {},
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setMemberCardFeedback({
          type: 'error',
          text: data?.error || `Gagal menyimpan desain kartu member (HTTP ${res.status}).`,
        });
        return;
      }
      if (data.config) {
        setMemberCardConfig(data.config as OnlineStoreMemberCardConfig);
      }
      setMemberCardFeedback({
        type: 'success',
        text: 'Desain Kartu Member Digital berhasil disimpan untuk seluruh member toko ini.',
      });
    } catch {
      setMemberCardFeedback({
        type: 'error',
        text: 'Koneksi gagal saat menyimpan konfigurasi kartu member.',
      });
    } finally {
      setIsSavingMemberCard(false);
    }
  };

  const handleAssetUpload = async (
    file: File | null,
    assetKind: 'logo' | 'banner' | 'product',
    productId?: number
  ) => {
    if (!file || !isTenantOwner || !store || isDemoMode) return;
    setUploadingAsset(assetKind === 'product' ? productId ?? null : assetKind);
    setFeedback(null);
    if (assetKind === 'logo' || assetKind === 'banner') {
      setMediaFeedback(null);
    } else if (typeof productId === 'number') {
      setProductPhotoNotice(null);
    }
    try {
      const maxWidth = assetKind === 'banner' ? 1400 : 800;
      const maxHeight = assetKind === 'banner' ? 800 : 800;
      const maxBytes =
        assetKind === 'banner'
          ? MAX_UPLOAD_BYTES_BANNER
          : assetKind === 'logo'
            ? MAX_UPLOAD_BYTES_LOGO
            : MAX_UPLOAD_BYTES_PRODUCT;

      const compressed = await compressImageToDataUrl(
        file,
        maxWidth,
        maxHeight,
        maxBytes,
        assetKind === 'logo'
      );
      const token = await getAccessToken();
      if (!token) {
        const msg = 'Sesi login tidak ditemukan. Muat ulang halaman lalu coba unggah kembali.';
        setFeedback({ type: 'error', text: msg });
        if (assetKind !== 'product') setMediaFeedback({ type: 'error', text: msg });
        return;
      }

      const res = await fetch('/api/tenant/online-store/assets/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          assetKind,
          dataUrl: compressed.dataUrl,
          productId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        const errMsg =
          data?.error ||
          `Gagal mengunggah ${
            assetKind === 'banner' ? 'banner' : assetKind === 'logo' ? 'logo' : 'foto produk'
          } (HTTP ${res.status}).`;
        setFeedback({ type: 'error', text: errMsg });
        if (assetKind !== 'product') setMediaFeedback({ type: 'error', text: errMsg });
        else if (typeof productId === 'number') {
          setProductPhotoNotice({ productId, type: 'error', text: errMsg });
        }
        return;
      }

      const sizeKb = Math.max(1, Math.round(compressed.sizeBytes / 1024));
      if (assetKind === 'logo') {
        setLogoUrl(data.publicUrl);
        setLogoStoragePath(data.storagePath);
        const okMsg = `Logo khusus Online Store (${sizeKb} KB) berhasil diunggah. Klik "Simpan Pengaturan Toko" untuk menerapkan.`;
        setFeedback({ type: 'success', text: okMsg });
        setMediaFeedback({ type: 'success', text: okMsg });
      } else if (assetKind === 'banner') {
        setBannerUrl(data.publicUrl);
        setBannerStoragePath(data.storagePath);
        const okMsg = `Banner Toko Online (${sizeKb} KB) berhasil diunggah. Klik "Simpan Pengaturan Toko" untuk menerapkan.`;
        setFeedback({ type: 'success', text: okMsg });
        setMediaFeedback({ type: 'success', text: okMsg });
      } else if (assetKind === 'product' && typeof productId === 'number') {
        const existingRow = catalogRows.find((row) => row.productId === productId);
        const updatedRow: TenantOnlineStoreProductAdminRow | null = existingRow
          ? {
              ...existingRow,
              imageUrl: data.publicUrl,
              imageStoragePath: data.storagePath,
            }
          : null;

        setCatalogRows((prev) =>
          prev.map((row) =>
            row.productId === productId
              ? {
                  ...row,
                  imageUrl: data.publicUrl,
                  imageStoragePath: data.storagePath,
                }
              : row
          )
        );

        if (updatedRow) {
          const saveRes = await persistCatalogItemsBatch([updatedRow]);
          if (saveRes.ok) {
            const okMsg = `Foto produk (${sizeKb} KB) berhasil diunggah & otomatis tersimpan ke katalog publik.`;
            setFeedback({ type: 'success', text: okMsg });
            setProductPhotoNotice({ productId, type: 'success', text: okMsg });
          } else {
            const warnMsg = `Foto terunggah (${sizeKb} KB), tetapi gagal simpan otomatis (${saveRes.error}). Klik "Simpan Katalog Publik".`;
            setFeedback({ type: 'error', text: warnMsg });
            setProductPhotoNotice({ productId, type: 'error', text: warnMsg });
          }
        } else {
          setFeedback({
            type: 'success',
            text: `Foto produk (${sizeKb} KB) berhasil diunggah. Klik "Simpan Katalog Publik" untuk menyimpan perubahan.`,
          });
        }
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Gagal memproses gambar.';
      setFeedback({ type: 'error', text: errMsg });
      if (assetKind !== 'product') setMediaFeedback({ type: 'error', text: errMsg });
      else if (typeof productId === 'number') {
        setProductPhotoNotice({ productId, type: 'error', text: errMsg });
      }
    } finally {
      setUploadingAsset(null);
    }
  };

  const fetchStorageAssets = useCallback(async () => {
    if (!isTenantOwner || !store || isDemoMode) return;
    setIsLoadingAssets(true);
    setAssetLibraryFeedback(null);
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch('/api/tenant/online-store/assets', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setAssetLibraryFeedback({
          type: 'error',
          text: data?.error || 'Gagal memuat daftar aset tersimpan di storage.',
        });
        return;
      }
      setStorageAssets(Array.isArray(data.assets) ? data.assets : []);
    } catch (err: unknown) {
      setAssetLibraryFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghubungi server storage.',
      });
    } finally {
      setIsLoadingAssets(false);
    }
  }, [getAccessToken, isDemoMode, isTenantOwner, store]);

  const openAssetLibrary = (
    target: 'logo' | 'banner' | { productId: number } | 'manage'
  ) => {
    setAssetLibraryTarget(target);
    setConfirmDeleteStoragePath(null);
    setAssetLibraryFeedback(null);
    if (target === 'logo') setAssetLibraryCategory('logo');
    else if (target === 'banner') setAssetLibraryCategory('banner');
    else if (target === 'manage') setAssetLibraryCategory('all');
    else setAssetLibraryCategory('product');
    void fetchStorageAssets();
  };

  const handleSelectSavedAsset = async (asset: OnlineStoreStorageAssetItem) => {
    if (!assetLibraryTarget || assetLibraryTarget === 'manage') return;
    if (assetLibraryTarget === 'logo') {
      setLogoUrl(asset.signedUrl);
      setLogoStoragePath(asset.storagePath);
      const msg = `Logo dipilih dari galeri aset (${asset.fileName}). Klik "Simpan Pengaturan Toko" untuk menerapkan.`;
      setMediaFeedback({ type: 'success', text: msg });
      setFeedback({ type: 'success', text: msg });
    } else if (assetLibraryTarget === 'banner') {
      setBannerUrl(asset.signedUrl);
      setBannerStoragePath(asset.storagePath);
      const msg = `Banner dipilih dari galeri aset (${asset.fileName}). Klik "Simpan Pengaturan Toko" untuk menerapkan.`;
      setMediaFeedback({ type: 'success', text: msg });
      setFeedback({ type: 'success', text: msg });
    } else if (typeof assetLibraryTarget === 'object') {
      const pid = assetLibraryTarget.productId;
      const existingRow = catalogRows.find((row) => row.productId === pid);
      const updatedRow: TenantOnlineStoreProductAdminRow | null = existingRow
        ? {
            ...existingRow,
            imageUrl: asset.signedUrl,
            imageStoragePath: asset.storagePath,
          }
        : null;

      setCatalogRows((prev) =>
        prev.map((row) =>
          row.productId === pid
            ? {
                ...row,
                imageUrl: asset.signedUrl,
                imageStoragePath: asset.storagePath,
              }
            : row
        )
      );
      setAssetLibraryTarget(null);

      if (updatedRow) {
        const saveRes = await persistCatalogItemsBatch([updatedRow]);
        if (saveRes.ok) {
          const okMsg = `Foto produk dipilih (${asset.fileName}) & otomatis tersimpan ke katalog publik.`;
          setFeedback({ type: 'success', text: okMsg });
          setProductPhotoNotice({ productId: pid, type: 'success', text: okMsg });
        } else {
          const warnMsg = `Foto dipilih (${asset.fileName}), tetapi gagal simpan otomatis (${saveRes.error}). Klik "Simpan Katalog Publik".`;
          setFeedback({ type: 'error', text: warnMsg });
          setProductPhotoNotice({ productId: pid, type: 'error', text: warnMsg });
        }
      }
      return;
    }
    setAssetLibraryTarget(null);
  };

  const handleDeleteStorageAssetPermanent = async (storagePath: string) => {
    if (!isTenantOwner || !store || isDemoMode) return;
    setDeletingAssetPath(storagePath);
    setAssetLibraryFeedback(null);
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch('/api/tenant/online-store/assets', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ storagePath }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setAssetLibraryFeedback({
          type: 'error',
          text: data?.error || 'Gagal menghapus file dari storage.',
        });
        return;
      }
      setConfirmDeleteStoragePath(null);
      setStorageAssets((prev) => prev.filter((item) => item.storagePath !== storagePath));
      setAssetLibraryFeedback({
        type: 'success',
        text: 'File berhasil dihapus permanen dari storage Online Store.',
      });
    } catch (err: unknown) {
      setAssetLibraryFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus file.',
      });
    } finally {
      setDeletingAssetPath(null);
    }
  };

  const handleConfirmRemoveAsset = async (alsoDeleteFromStorage: boolean) => {
    if (!removeAssetConfirm || !isTenantOwner || !store || isDemoMode) return;
    setIsProcessingRemoveAsset(true);
    try {
      if (removeAssetConfirm.kind === 'logo' || removeAssetConfirm.kind === 'banner') {
        const isLogo = removeAssetConfirm.kind === 'logo';
        if (alsoDeleteFromStorage) {
          const token = await getAccessToken();
          if (!token) return;
          const res = await fetch('/api/tenant/online-store/config', {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              storeDisplayName: displayName,
              tagline,
              targetBranchId,
              templateCode,
              themePreset,
              logoUrl: isLogo ? '' : logoUrl,
              logoStoragePath: isLogo ? null : logoStoragePath,
              bannerUrl: isLogo ? bannerUrl : '',
              bannerStoragePath: isLogo ? bannerStoragePath : null,
              deletePreviousLogoFile: isLogo,
              deletePreviousBannerFile: !isLogo,
              whatsappNumber,
              pickupAddress,
              openHours,
              allowPickup,
              allowDelivery,
              customerAccountsEnabled,
              checkoutNote,
              isPublished,
              isOpen,
              closedMessage,
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data?.ok) {
            const errMsg = data?.error || 'Gagal menghapus aset dari pengaturan toko.';
            setMediaFeedback({ type: 'error', text: errMsg });
            setFeedback({ type: 'error', text: errMsg });
            return;
          }
          // If the removed storagePath was unsaved/uploaded in this session, try cleaning it too
          if (
            removeAssetConfirm.storagePath &&
            removeAssetConfirm.storagePath !==
              (isLogo ? store.logoStoragePath : store.bannerStoragePath)
          ) {
            await fetch('/api/tenant/online-store/assets', {
              method: 'DELETE',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ storagePath: removeAssetConfirm.storagePath }),
            }).catch(() => {});
          }
          setStore(data.store);
          hydrateStoreForm(data.store);
          const msg = isLogo
            ? 'Logo khusus Online Store dilepas dan file fisik dihapus dari storage (bila tidak dipakai di tempat lain).'
            : 'Banner Toko Online dilepas dan file fisik dihapus dari storage (bila tidak dipakai di tempat lain).';
          setMediaFeedback({ type: 'success', text: msg });
          setFeedback({ type: 'success', text: msg });
        } else {
          if (isLogo) {
            setLogoUrl('');
            setLogoStoragePath(null);
          } else {
            setBannerUrl('');
            setBannerStoragePath(null);
          }
          const msg = isLogo
            ? 'Logo khusus dilepas dari tampilan (file tetap tersimpan di Galeri Aset). Klik "Simpan Pengaturan Toko" untuk menerapkan.'
            : 'Banner dilepas dari tampilan (file tetap tersimpan di Galeri Aset). Klik "Simpan Pengaturan Toko" untuk menerapkan.';
          setMediaFeedback({ type: 'success', text: msg });
        }
      } else if (removeAssetConfirm.kind === 'product') {
        const pid = removeAssetConfirm.productId;
        const nextRows = catalogRows.map((item) =>
          item.productId === pid ? { ...item, imageUrl: '', imageStoragePath: null } : item
        );
        setCatalogRows(nextRows);
        if (alsoDeleteFromStorage) {
          const token = await getAccessToken();
          if (token) {
            // Save catalog first so DB reference is released before physical deletion
            const items = nextRows.map((row) => ({
              productId: row.productId,
              isPublished: row.isPublished,
              displayOrder: row.displayOrder,
              publicTitle: row.publicTitle,
              publicDescription: row.publicDescription,
              imageUrl: row.imageUrl,
              imageStoragePath: row.imageStoragePath,
              allowCustomSize: row.allowCustomSize,
              minQty: row.minQty,
            }));
            const saveRes = await fetch('/api/tenant/online-store/products', {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ items }),
            });
            if (saveRes.ok && removeAssetConfirm.storagePath) {
              const delRes = await fetch('/api/tenant/online-store/assets', {
                method: 'DELETE',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({ storagePath: removeAssetConfirm.storagePath }),
              });
              const delData = await delRes.json().catch(() => ({}));
              setFeedback({
                type: 'success',
                text: delRes.ok
                  ? `Foto produk "${removeAssetConfirm.productName}" dilepas dan file fisik dihapus dari storage.`
                  : `Foto produk dilepas dari katalog. (${delData?.error || 'File masih dipakai di item lain sehingga tidak dihapus.'})`,
              });
            }
          }
        } else {
          setFeedback({
            type: 'info',
            text: `Foto produk "${removeAssetConfirm.productName}" dilepas (file tetap tersimpan di Galeri Aset). Klik "Simpan Katalog Publik" untuk menyimpan.`,
          });
        }
      }
      setRemoveAssetConfirm(null);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memproses penghapusan aset.',
      });
    } finally {
      setIsProcessingRemoveAsset(false);
    }
  };

  const handleSaveCatalog = async () => {
    if (!isTenantOwner || !store || isDemoMode) return;
    setIsSavingCatalog(true);
    setFeedback(null);
    try {
      const saveRes = await persistCatalogItemsBatch(catalogRows);
      if (saveRes.ok === false) {
        setFeedback({ type: 'error', text: saveRes.error });
        return;
      }
      invalidateRelatedOnlineStoreCaches();
      setWorkspaceSessionCache<CachedOnlineStoreConfigPayload>(configCacheKey, {
        schemaNotReady,
        access,
        store,
        templates,
        catalogRows,
      });
      setFeedback({
        type: 'success',
        text: `Katalog publik diperbarui (${saveRes.publishedCount} produk tampil di toko online).`,
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Gagal menyimpan katalog.' });
    } finally {
      setIsSavingCatalog(false);
    }
  };

  const formatAssetStatusLabel = (status: OnlineStoreRestoreAssetStatus): string => {
    switch (status) {
      case 'verified_storage':
        return 'Terverifikasi di Storage';
      case 'missing_storage':
        return 'File tidak ada di Storage (akan dikosongkan)';
      case 'invalid_storage_path':
        return 'Path lintas toko (ditolak aman)';
      case 'external_url':
        return 'URL eksternal aman';
      default:
        return 'Kosong / tidak dipasang';
    }
  };

  const handleExportOnlineStoreBackup = async () => {
    if (isDemoMode || isExportingBackup || !store) return;
    setIsExportingBackup(true);
    setBackupFeedback(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        setBackupFeedback({ type: 'error', text: 'Sesi login berakhir. Silakan muat ulang halaman.' });
        return;
      }
      const res = await fetch('/api/tenant/online-store/backup/export', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.backup) {
        setBackupFeedback({
          type: 'error',
          text: data?.error || 'Gagal mengunduh backup Online Store.',
        });
        return;
      }
      const jsonText = JSON.stringify(data.backup, null, 2);
      const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = String(data.fileName || `Backup_OnlineStore_${store.slug}.json`);
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      const curatedCount = Number(data.backup?.meta?.curatedCount || 0);
      setBackupFeedback({
        type: 'success',
        text: `Backup Online Store berhasil diunduh (${curatedCount.toLocaleString('id-ID')} produk terkurasi + pengaturan etalase).`,
      });
    } catch (err: unknown) {
      setBackupFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghubungi server untuk ekspor backup.',
      });
    } finally {
      setIsExportingBackup(false);
    }
  };

  const handleSelectBackupJsonFile = async (file: File | null) => {
    setBackupFeedback(null);
    setRestorePreview(null);
    setParsedBackupJson(null);
    setRestoreConfirmed(false);
    setRestoreProgress(null);
    setBackupFileName(file ? file.name : '');

    if (!file) return;
    if (!/\.json$/i.test(file.name)) {
      setBackupFeedback({
        type: 'error',
        text: 'Format file harus .json hasil ekspor dari Backup Online Store.',
      });
      return;
    }
    if (file.size > 3.5 * 1024 * 1024) {
      setBackupFeedback({
        type: 'error',
        text: 'Ukuran file JSON terlalu besar (maks. 3,5 MB).',
      });
      return;
    }

    setIsPreviewingRestore(true);
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        setBackupFeedback({
          type: 'error',
          text: 'Isi file JSON tidak valid atau rusak. Pastikan file tidak dimodifikasi secara tidak sah.',
        });
        return;
      }

      if (
        !parsed ||
        typeof parsed !== 'object' ||
        (parsed as { format?: unknown }).format !== ONLINE_STORE_BACKUP_FORMAT
      ) {
        setBackupFeedback({
          type: 'error',
          text: 'File ini bukan file backup khusus Online Store NalaMedia.',
        });
        return;
      }

      const token = await getAccessToken();
      if (!token) {
        setBackupFeedback({ type: 'error', text: 'Sesi login berakhir. Silakan muat ulang halaman.' });
        return;
      }

      const res = await fetch('/api/tenant/online-store/backup/preview', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ backup: parsed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setBackupFeedback({
          type: 'error',
          text: data?.error || 'Gagal memvalidasi file backup Online Store.',
        });
        return;
      }

      const previewResult = data as OnlineStoreRestorePreviewResult;
      setParsedBackupJson(parsed as OnlineStoreBackupPayload);
      setRestorePreview(previewResult);
      setRestoreApplyConfig(previewResult.configPreview.hasConfig);
      setRestoreApplyProducts(previewResult.summary.matchedCount > 0);
      setRestoreReplaceCuration(false);
    } catch (err: unknown) {
      setBackupFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membaca & memvalidasi file backup.',
      });
    } finally {
      setIsPreviewingRestore(false);
    }
  };

  const handleExecuteOnlineStoreRestore = async () => {
    if (
      !isTenantOwner ||
      !restorePreview ||
      !parsedBackupJson ||
      !restoreConfirmed ||
      isExecutingRestore
    ) {
      return;
    }
    const itemsToSend = restoreApplyProducts ? restorePreview.readyItems : [];
    const shouldApplyConfig = restoreApplyConfig && restorePreview.configPreview.hasConfig;
    if (!shouldApplyConfig && itemsToSend.length === 0) {
      setBackupFeedback({
        type: 'error',
        text: 'Pilih minimal pengaturan etalase atau kurasi produk yang cocok untuk dipulihkan.',
      });
      return;
    }

    setIsExecutingRestore(true);
    setBackupFeedback(null);

    const chunks: typeof itemsToSend[] = [];
    for (let i = 0; i < itemsToSend.length; i += ONLINE_STORE_BACKUP_CHUNK_SIZE) {
      chunks.push(itemsToSend.slice(i, i + ONLINE_STORE_BACKUP_CHUNK_SIZE));
    }
    const totalBatches = Math.max(1, chunks.length);
    setRestoreProgress({
      currentBatch: 0,
      totalBatches,
      savedCount: 0,
      totalTarget: itemsToSend.length,
    });

    let totalSaved = 0;
    let totalSkippedProducts = 0;
    let totalSkippedAssets = 0;
    let configWasUpdated = false;
    let lastPublishedCount = 0;

    try {
      for (let batchIdx = 0; batchIdx < totalBatches; batchIdx += 1) {
        const token = await getAccessToken();
        if (!token) {
          setBackupFeedback({
            type: 'error',
            text: 'Sesi login berakhir di tengah proses pemulihan. Silakan muat ulang halaman.',
          });
          return;
        }

        const chunkItems = chunks[batchIdx] || [];
        const res = await fetch('/api/tenant/online-store/backup/restore', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            chunkIndex: batchIdx,
            applyConfig: batchIdx === 0 && shouldApplyConfig,
            config: batchIdx === 0 && shouldApplyConfig ? parsedBackupJson.config : null,
            replaceExistingCuration:
              batchIdx === 0 &&
              restoreApplyProducts &&
              restoreReplaceCuration &&
              itemsToSend.length > 0,
            items: chunkItems.map((item) => ({
              matchedProductId: item.matchedProductId,
              isPublished: item.isPublished,
              displayOrder: item.displayOrder,
              publicTitle: item.publicTitle,
              publicDescription: item.publicDescription,
              allowCustomSize: item.allowCustomSize,
              minQty: item.minQty,
              imageStoragePath: item.imageStoragePath,
              imageExternalUrl: item.imageExternalUrl,
            })),
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          setBackupFeedback({
            type: 'error',
            text:
              data?.error ||
              `Pemulihan terhenti pada batch ${batchIdx + 1}/${totalBatches}. (${totalSaved} produk sempat tersimpan).`,
          });
          return;
        }

        totalSaved += Number(data.savedCount || 0);
        totalSkippedProducts += Number(data.skippedInvalidProducts || 0);
        totalSkippedAssets += Number(data.skippedInvalidAssets || 0);
        if (data.configUpdated) configWasUpdated = true;
        if (typeof data.publishedCount === 'number') lastPublishedCount = data.publishedCount;

        setRestoreProgress({
          currentBatch: batchIdx + 1,
          totalBatches,
          savedCount: totalSaved,
          totalTarget: itemsToSend.length,
        });
      }

      const parts: string[] = [];
      if (configWasUpdated) parts.push('pengaturan etalase diperbarui');
      if (itemsToSend.length > 0) {
        parts.push(
          `${totalSaved.toLocaleString('id-ID')} kurasi produk dipulihkan (${lastPublishedCount.toLocaleString('id-ID')} tampil di etalase)`
        );
      }
      if (totalSkippedProducts > 0) {
        parts.push(`${totalSkippedProducts} item tidak cocok dilewati`);
      }
      if (totalSkippedAssets > 0) {
        parts.push(`${totalSkippedAssets} tautan foto tidak tersedia dikosongkan aman`);
      }

      setBackupFeedback({
        type: 'success',
        text: `Pemulihan Online Store selesai: ${parts.join(' · ')}. Slug & cabang target tetap terkunci aman.`,
      });
      setRestorePreview(null);
      setParsedBackupJson(null);
      setRestoreConfirmed(false);
      setBackupFileName('');
      if (backupFileInputRef.current) backupFileInputRef.current.value = '';

      invalidateRelatedOnlineStoreCaches();
      await loadConfig({ fresh: true, silent: true, forceHydrateForm: true });
    } catch (err: unknown) {
      setBackupFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Koneksi terputus saat memulihkan backup Online Store.',
      });
    } finally {
      setIsExecutingRestore(false);
    }
  };

  const handleCopyPublicUrl = async () => {
    if (!store?.slug) return;
    const url = buildOnlineStorePublicUrl(store.slug);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      setFeedback({ type: 'info', text: `Salin manual link toko: ${url}` });
    }
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl || !store?.slug) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = `QR-Toko-${store.slug}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const publishedCount = useMemo(
    () => catalogRows.filter((row) => row.isPublished).length,
    [catalogRows]
  );

  const filteredCatalogRows = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return catalogRows.filter((row) => {
      if (catalogFilter === 'published' && !row.isPublished) return false;
      if (catalogFilter === 'hidden' && row.isPublished) return false;
      if (!q) return true;
      return (
        row.productName.toLowerCase().includes(q) ||
        row.category.toLowerCase().includes(q) ||
        row.publicTitle.toLowerCase().includes(q)
      );
    });
  }, [catalogFilter, catalogRows, catalogSearch]);

  if (isLoading) {
    return (
      <div className="bg-white border border-gray-200 rounded-xl p-6 text-sm text-gray-500">
        Memuat konfigurasi Online Store...
      </div>
    );
  }

  const publicUrl = store?.slug ? buildOnlineStorePublicUrl(store.slug) : '';
  const localPreviewHref = store?.slug ? `/store/${store.slug}?preview=1` : '';
  const isUnlocked = Boolean(access?.canAccess);
  const canOwnerToggleAddon = Boolean(
    isTenantOwner &&
      !isDemoMode &&
      access &&
      (access.canAccess || access.lockReason === 'DISABLED_BY_OWNER')
  );
  const isExpiredLock =
    access?.lockReason === 'ADDON_EXPIRED' ||
    access?.lockReason === 'TENANT_EXPIRED' ||
    access?.lockReason === 'TENANT_PAST_DUE';

  return (
    <div className="space-y-5">
      {/* Header & Entitlement Status */}
      <div className="bg-white border border-gray-200 rounded-xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-lg font-bold text-gray-900">
              Online Store — Etalase Web Publik
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Website katalog publik khusus toko Anda di{' '}
              <span className="font-mono text-gray-700">{getPlatformOrderDomain()}/&lt;nama-toko&gt;-xxxx</span>{' '}
              menggunakan template resmi yang ringan & cepat di HP pelanggan.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {access?.canAccess ? (
              <span className="text-xs font-semibold px-2.5 py-1 rounded-md border bg-emerald-50 text-emerald-800 border-emerald-200">
                Lisensi Aktif · {formatExpiryDate(access.effectiveExpiry || access.expiresAt)}
              </span>
            ) : access?.lockReason === 'DISABLED_BY_OWNER' ? (
              <span className="text-xs font-semibold px-2.5 py-1 rounded-md border bg-gray-100 text-gray-700 border-gray-200">
                Nonaktif Sementara (Owner)
              </span>
            ) : isExpiredLock ? (
              <span className="text-xs font-semibold px-2.5 py-1 rounded-md border bg-amber-50 text-amber-800 border-amber-200">
                Masa Aktif Habis
              </span>
            ) : access?.lockReason === 'REVOKED_BY_DEVELOPER' ? (
              <span className="text-xs font-semibold px-2.5 py-1 rounded-md border bg-rose-50 text-rose-700 border-rose-200">
                Dicabut Developer
              </span>
            ) : (
              <span className="text-xs font-semibold px-2.5 py-1 rounded-md border bg-gray-100 text-gray-700 border-gray-200">
                Belum Diaktifkan Developer
              </span>
            )}
          </div>
        </div>

        {/* Owner self-toggle when developer enabled */}
        {canOwnerToggleAddon && access && (
          <div className="mt-4 pt-3.5 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-gray-800">
                Saklar Add-on Online Store (Kontrol Owner)
              </p>
              <p className="text-[11px] text-gray-500">
                Matikan sementara jika ingin menonaktifkan seluruh akses etalase publik tanpa menghapus pengaturan.
              </p>
            </div>
            <button
              type="button"
              disabled={isTogglingOwnerAddon}
              onClick={() => void handleToggleOwnerAddon(access.disabledByOwner)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                !access.disabledByOwner
                  ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                  : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
              } disabled:opacity-50`}
            >
              {isTogglingOwnerAddon
                ? 'Menyimpan...'
                : !access.disabledByOwner
                  ? 'Aktif (Klik untuk Nonaktifkan)'
                  : 'Nonaktif (Klik untuk Aktifkan)'}
            </button>
          </div>
        )}
      </div>

      {/* Notices */}
      {schemaNotReady && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <strong>Migrasi Database Belum Dijalankan:</strong> Tabel Online Store belum tersedia di
          Supabase. Jalankan file{' '}
          <code className="font-mono bg-white px-1 py-0.5 rounded border border-amber-200">
            supabase_stage3_26_online_store_addon.sql
          </code>{' '}
          di Supabase SQL Editor. Fitur POS dan kasir tetap berjalan normal.
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : feedback.type === 'info'
                ? 'border-blue-200 bg-blue-50 text-blue-800'
                : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Locked / Demo / Non-owner Gate */}
      {!isUnlocked && (
        <div className="bg-white border border-gray-200 rounded-xl p-6 space-y-3">
          <h4 className="text-sm font-bold text-gray-900">
            {isDemoMode
              ? 'Pratinjau Add-on Online Store (Mode Demo)'
              : access?.lockReason === 'DISABLED_BY_OWNER'
                ? 'Online Store Sedang Dinonaktifkan oleh Owner'
                : isExpiredLock
                  ? 'Masa Aktif Add-on Online Store Berakhir'
                  : 'Add-on Online Store Belum Aktif'}
          </h4>
          <p className="text-xs text-gray-600 leading-relaxed">
            {access?.lockMessage ||
              'Hubungi Developer NalaMedia untuk mengaktifkan Add-on Online Store pada akun toko Anda.'}
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
            <div className="rounded-lg border border-gray-100 bg-gray-50 p-3">
              <p className="text-xs font-semibold text-gray-800">URL Unik & Stabil</p>
              <p className="text-[11px] text-gray-500 mt-1">
                Format <span className="font-mono">{getPlatformOrderDomain()}/nama-toko-xxxx</span> dibuat otomatis dengan kode acak unik.
              </p>
            </div>
            <div className="rounded-lg border border-gray-100 bg-gray-50 p-3">
              <p className="text-xs font-semibold text-gray-800">Template Resmi Ringan</p>
              <p className="text-[11px] text-gray-500 mt-1">
                Cepat dibuka di HP pelanggan, pilihan preset warna rapi, tanpa perlu repot desain manual.
              </p>
            </div>
            <div className="rounded-lg border border-gray-100 bg-gray-50 p-3">
              <p className="text-xs font-semibold text-gray-800">Masuk Inbox POS</p>
              <p className="text-[11px] text-gray-500 mt-1">
                Pesanan pelanggan masuk ke Inbox Pesanan Online di menu Penjualan tanpa mengubah kas & nota otomatis.
              </p>
            </div>
          </div>
          {supportContact && (
            <p className="text-xs text-gray-500 pt-1">
              Kontak aktivasi Developer: <strong className="text-gray-800">{supportContact}</strong>
            </p>
          )}
        </div>
      )}

      {/* Unlocked but Store Not Initialized Yet */}
      {isUnlocked && !schemaNotReady && !store && (
        <div className="bg-white border border-indigo-200 rounded-xl p-6 space-y-4">
          <div>
            <h4 className="text-base font-bold text-gray-900">
              Inisialisasi Link Toko Online Anda
            </h4>
            <p className="text-xs text-gray-600 mt-1 leading-relaxed">
              Sistem akan membuat alamat publik unik{' '}
              <span className="font-mono text-gray-800">
                {getPlatformOrderDomain()}/&lt;nama-toko&gt;-xxxx
              </span>{' '}
              secara otomatis. Link ini bersifat permanen agar QR Code yang sudah dicetak pada nota,
              banner, atau bio media sosial tidak pernah rusak.
            </p>
          </div>

          {!isTenantOwner ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              Hanya <strong>Owner Toko</strong> yang dapat menginisialisasi dan mengubah pengaturan
              Online Store.
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1 max-w-sm">
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Cabang Sumber Katalog & Penerima Pesanan
                </label>
                <select
                  value={initBranchId}
                  onChange={(e) => setInitBranchId(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm bg-white focus:border-indigo-500 focus:ring-indigo-500"
                >
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name} {branch.isDefault ? '(Cabang Pusat)' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                disabled={isInitializing || !initBranchId}
                onClick={() => void handleInitializeStore()}
                className="px-5 py-2.5 rounded-lg bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 transition-colors"
              >
                {isInitializing ? 'Membuat Link Toko...' : 'Buat Link Toko Online'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Store Initialized — Full Self-Service Dashboard */}
      {isUnlocked && !schemaNotReady && store && (
        <>
          {/* Link & QR Code Card */}
          <div className="bg-white border border-gray-200 rounded-xl p-5">
            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-5 items-center">
              <div className="space-y-3 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`text-xs font-semibold px-2.5 py-0.5 rounded-md border ${
                      store.isPublished
                        ? store.isOpen
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-gray-100 text-gray-700 border-gray-200'
                    }`}
                  >
                    {!store.isPublished
                      ? 'Draft · Belum Dipublikasikan'
                      : store.isOpen
                        ? 'Tayang Publik · Toko Buka'
                        : 'Tayang Publik · Toko Tutup Sementara'}
                  </span>
                  <span className="text-xs text-gray-500">
                    Katalog Publik: <strong className="text-gray-800 tabular-nums">{publishedCount}</strong> produk
                  </span>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-gray-500 mb-1">
                    Alamat Toko Online Permanen
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="flex-1 min-w-[220px] px-3 py-2 rounded-lg bg-gray-50 border border-gray-200 text-xs sm:text-sm font-mono text-gray-900 truncate">
                      {publicUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopyPublicUrl()}
                      className="px-3.5 py-2 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 whitespace-nowrap"
                    >
                      {copiedUrl ? 'Tersalin!' : 'Salin Link'}
                    </button>
                    <a
                      href={localPreviewHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3.5 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800 whitespace-nowrap"
                    >
                      Pratinjau Toko
                    </a>
                  </div>
                  <p className="text-[11px] text-gray-500 mt-1.5">
                    Slug <span className="font-mono">{store.slug}</span> dikunci otomatis agar link &
                    QR Code promosi tidak pernah berubah.
                  </p>
                </div>
              </div>

              {qrDataUrl && (
                <div className="flex flex-col items-center gap-2 border border-gray-200 rounded-xl p-3 bg-gray-50/70">
                  <img
                    src={qrDataUrl}
                    alt={`QR Code ${store.storeDisplayName}`}
                    className="w-28 h-28 rounded-lg bg-white p-1 border border-gray-200"
                  />
                  <button
                    type="button"
                    onClick={handleDownloadQr}
                    className="text-xs font-semibold text-indigo-700 hover:text-indigo-800"
                  >
                    Unduh QR (PNG)
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Sub-section Tabs: Setup vs Curated Catalog vs Backup & Restore */}
          <div className="flex flex-wrap items-center gap-2 border-b border-gray-200">
            <button
              type="button"
              onClick={() => setActiveSubSection('setup')}
              className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
                activeSubSection === 'setup'
                  ? 'border-indigo-600 text-indigo-700'
                  : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}
            >
              1. Template, Profil & Status Toko
            </button>
            <button
              type="button"
              onClick={() => setActiveSubSection('catalog')}
              className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
                activeSubSection === 'catalog'
                  ? 'border-indigo-600 text-indigo-700'
                  : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}
            >
              2. Katalog Produk Publik ({publishedCount}/{catalogRows.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSubSection('member-card')}
              className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
                activeSubSection === 'member-card'
                  ? 'border-indigo-600 text-indigo-700'
                  : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}
            >
              3. Kartu Member Digital
            </button>
            <button
              type="button"
              onClick={() => setActiveSubSection('backup')}
              className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
                activeSubSection === 'backup'
                  ? 'border-indigo-600 text-indigo-700'
                  : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}
            >
              4. Backup &amp; Restore (JSON)
            </button>
          </div>

          {!isTenantOwner && activeSubSection !== 'member-card' && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
              Mode Baca Saja: Pengaturan Online Store & publikasi katalog dikelola oleh{' '}
              <strong>Owner Toko</strong>.
            </div>
          )}

          {/* SUB-SECTION 1: Template, Branding, Contact & Publish */}
          {activeSubSection === 'setup' && (
            <form onSubmit={handleSaveConfig} className="space-y-5">
              {/* Official Lightweight Templates */}
              <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
                <div>
                  <h4 className="text-sm font-bold text-gray-900">
                    Pilih Template Resmi Developer (Ringan & Mobile-Ready)
                  </h4>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Seluruh template dirancang ringan agar cepat dibuka di browser HP tanpa custom CSS.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {templates
                    .filter((tpl) => tpl.isActive)
                    .map((tpl) => {
                      const selected = templateCode === tpl.code;
                      return (
                        <button
                          key={tpl.code}
                          type="button"
                          disabled={!isTenantOwner}
                          onClick={() => setTemplateCode(tpl.code)}
                          className={`text-left rounded-xl border p-4 transition-all ${
                            selected
                              ? 'border-indigo-600 bg-indigo-50/50 ring-2 ring-indigo-600/20'
                              : 'border-gray-200 bg-white hover:border-gray-300'
                          } disabled:opacity-70`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <span className="text-sm font-bold text-gray-900">{tpl.name}</span>
                            {selected && (
                              <span className="text-[11px] font-semibold text-indigo-700">
                                Dipilih
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] font-medium text-indigo-700/90 uppercase tracking-wide mb-1.5">
                            {tpl.category} · v{tpl.version}
                          </p>
                          <p className="text-xs text-gray-600 leading-relaxed">{tpl.description}</p>
                        </button>
                      );
                    })}
                </div>

                {/* Curated Color Presets */}
                <div className="pt-2 border-t border-gray-100">
                  <label className="block text-xs font-semibold text-gray-800 mb-2">
                    Preset Warna Resmi (Kontras Tinggi & Ramah Mata)
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                    {ONLINE_STORE_THEME_PRESETS.map((preset) => {
                      const selected = themePreset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          disabled={!isTenantOwner}
                          onClick={() => setThemePreset(preset.id)}
                          className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-all ${
                            selected
                              ? 'border-gray-900 bg-gray-50 ring-2 ring-gray-900/15'
                              : 'border-gray-200 bg-white hover:border-gray-300'
                          }`}
                        >
                          <span
                            className="w-5 h-5 rounded-full flex-shrink-0 border border-black/10"
                            style={{ backgroundColor: preset.accentHex }}
                          />
                          <span className="text-xs font-semibold text-gray-800 truncate">
                            {preset.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Store Identity, Media & Contact */}
              <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
                <h4 className="text-sm font-bold text-gray-900">
                  Identitas, Media & Kontak Pemesanan
                </h4>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Nama Toko di Etalase *
                    </label>
                    <input
                      type="text"
                      required
                      disabled={!isTenantOwner}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      maxLength={80}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm disabled:bg-gray-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Cabang Sumber Produk & Inbox Order
                    </label>
                    <select
                      disabled={!isTenantOwner}
                      value={targetBranchId}
                      onChange={(e) => setTargetBranchId(e.target.value)}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm bg-white disabled:bg-gray-100"
                    >
                      {branches.map((branch) => (
                        <option key={branch.id} value={branch.id}>
                          {branch.name} {branch.isDefault ? '(Cabang Pusat)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Tagline Singkat (Opsional)
                    </label>
                    <input
                      type="text"
                      disabled={!isTenantOwner}
                      value={tagline}
                      onChange={(e) => setTagline(e.target.value)}
                      maxLength={140}
                      placeholder="Contoh: Cetak Cepat Banner, Stiker & Brosur — Bisa Ambil Hari Ini"
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm disabled:bg-gray-100"
                    />
                  </div>

                  {/* Aset Khusus Online Store: Logo Toko Online & Banner Etalase */}
                  <div className="md:col-span-2 space-y-2.5 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-bold text-gray-800">
                          Aset Visual Khusus Online Store
                        </span>
                        <p className="text-[11px] text-gray-500">
                          Terpisah dari Logo Utama POS/Nota · Format PNG, JPG, atau WebP (dikompresi otomatis)
                        </p>
                      </div>
                      {isTenantOwner && (
                        <button
                          type="button"
                          onClick={() => openAssetLibrary('manage')}
                          className="px-3 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 whitespace-nowrap"
                        >
                          Kelola Aset Storage
                        </button>
                      )}
                    </div>

                    {mediaFeedback && (
                      <div
                        className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                          mediaFeedback.type === 'success'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-red-200 bg-red-50 text-red-700'
                        }`}
                      >
                        {mediaFeedback.text}
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Logo Khusus Toko Online (dengan fallback logo utama tenant) */}
                      <div className="rounded-lg border border-gray-200 p-3.5 space-y-2.5 bg-gray-50/40">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="text-xs font-semibold text-gray-900">
                              Logo Toko Online (≤ 250 KB)
                            </span>
                            <p className="text-[11px] text-gray-500">
                              {logoUrl
                                ? 'Tampil di bagian atas toko online dan ikon kecil di tab browser pembeli (tidak mengubah logo POS/nota).'
                                : tenantFallbackLogoUrl
                                  ? 'Otomatis memakai Logo Utama Toko di bagian atas toko online dan ikon kecil di tab browser pembeli.'
                                  : 'Opsional · Tampil di bagian atas halaman toko online dan ikon kecil di tab browser pembeli.'}
                            </p>
                          </div>
                          {logoUrl && isTenantOwner && (
                            <button
                              type="button"
                              onClick={() =>
                                setRemoveAssetConfirm({
                                  kind: 'logo',
                                  storagePath: logoStoragePath,
                                })
                              }
                              className="text-[11px] font-semibold text-red-600 hover:underline whitespace-nowrap"
                            >
                              {tenantFallbackLogoUrl ? 'Pakai Logo Utama' : 'Hapus'}
                            </button>
                          )}
                        </div>
                        <div className="flex items-center gap-3">
                          <div className="w-14 h-14 rounded-lg border border-gray-200 bg-white flex items-center justify-center overflow-hidden flex-shrink-0">
                            {logoUrl ? (
                              <img
                                src={logoUrl}
                                alt="Logo Khusus Online Store"
                                className="w-full h-full object-contain p-0.5"
                              />
                            ) : tenantFallbackLogoUrl ? (
                              <img
                                src={tenantFallbackLogoUrl}
                                alt="Fallback Logo Utama Tenant"
                                className="w-full h-full object-contain p-0.5 opacity-85"
                              />
                            ) : (
                              <span className="text-[10px] text-gray-400">Logo</span>
                            )}
                          </div>
                          <div className="space-y-1.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <label className="cursor-pointer inline-flex items-center px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50">
                                {uploadingAsset === 'logo'
                                  ? 'Mengunggah...'
                                  : logoUrl
                                    ? 'Ganti Logo'
                                    : 'Unggah Logo'}
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp"
                                  disabled={!isTenantOwner || uploadingAsset !== null}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0] || null;
                                    e.target.value = '';
                                    void handleAssetUpload(f, 'logo');
                                  }}
                                  className="hidden"
                                />
                              </label>
                              {isTenantOwner && (
                                <button
                                  type="button"
                                  onClick={() => openAssetLibrary('logo')}
                                  className="px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-medium text-indigo-700 hover:bg-indigo-50"
                                >
                                  Pilih dari Aset
                                </button>
                              )}
                            </div>
                            <p className="text-[10px] text-gray-500">
                              Logo POS/nota utama di tab Toko & Tema Warna tidak berubah.
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* Banner Khusus Toko Online */}
                      <div className="rounded-lg border border-gray-200 p-3.5 space-y-2.5 bg-gray-50/40">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="text-xs font-semibold text-gray-900">
                              Banner Toko Online (16:9 · ≤ 500 KB)
                            </span>
                            <p className="text-[11px] text-gray-500">
                              {bannerUrl
                                ? 'Banner aktif tampil di header template etalase.'
                                : 'Opsional · Tampil pada template Katalog Bersih & Studio Cetak.'}
                            </p>
                          </div>
                          {bannerUrl && isTenantOwner && (
                            <button
                              type="button"
                              onClick={() =>
                                setRemoveAssetConfirm({
                                  kind: 'banner',
                                  storagePath: bannerStoragePath,
                                })
                              }
                              className="text-[11px] font-semibold text-red-600 hover:underline whitespace-nowrap"
                            >
                              Hapus
                            </button>
                          )}
                        </div>
                        <div className="flex items-center gap-3">
                          <div className="w-24 h-14 rounded-lg border border-gray-200 bg-white flex items-center justify-center overflow-hidden flex-shrink-0">
                            {bannerUrl ? (
                              <img
                                src={bannerUrl}
                                alt="Banner Toko Online"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-[10px] text-gray-400">Banner 16:9</span>
                            )}
                          </div>
                          <div className="space-y-1.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <label className="cursor-pointer inline-flex items-center px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50">
                                {uploadingAsset === 'banner'
                                  ? 'Mengunggah...'
                                  : bannerUrl
                                    ? 'Ganti Banner'
                                    : 'Unggah Banner'}
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp"
                                  disabled={!isTenantOwner || uploadingAsset !== null}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0] || null;
                                    e.target.value = '';
                                    void handleAssetUpload(f, 'banner');
                                  }}
                                  className="hidden"
                                />
                              </label>
                              {isTenantOwner && (
                                <button
                                  type="button"
                                  onClick={() => openAssetLibrary('banner')}
                                  className="px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-medium text-indigo-700 hover:bg-indigo-50"
                                >
                                  Pilih dari Aset
                                </button>
                              )}
                            </div>
                            <p className="text-[10px] text-gray-500">
                              Rekomendasi rasio lebar 16:9 (mis. 1280×720 px).
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Nomor WhatsApp Konfirmasi Pesanan
                    </label>
                    <input
                      type="text"
                      disabled={!isTenantOwner}
                      value={whatsappNumber}
                      onChange={(e) => setWhatsappNumber(e.target.value)}
                      placeholder="Contoh: 081234567890"
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm disabled:bg-gray-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Jam Operasional
                    </label>
                    <input
                      type="text"
                      disabled={!isTenantOwner}
                      value={openHours}
                      onChange={(e) => setOpenHours(e.target.value)}
                      placeholder="Contoh: Senin–Sabtu 08.30–17.30"
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm disabled:bg-gray-100"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Alamat Workshop / Pengambilan
                    </label>
                    <input
                      type="text"
                      disabled={!isTenantOwner}
                      value={pickupAddress}
                      onChange={(e) => setPickupAddress(e.target.value)}
                      maxLength={240}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm disabled:bg-gray-100"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Catatan Checkout untuk Pembeli (Opsional)
                    </label>
                    <textarea
                      rows={2}
                      disabled={!isTenantOwner}
                      value={checkoutNote}
                      onChange={(e) => setCheckoutNote(e.target.value)}
                      maxLength={280}
                      placeholder="Contoh: File cetak resolusi tinggi bisa dilampirkan lewat Google Drive atau dikirim via WhatsApp setelah checkout."
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm disabled:bg-gray-100"
                    />
                  </div>
                </div>

                {/* Delivery Options & Publish/Open Toggles */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-gray-100">
                  <div className="space-y-2.5">
                    <p className="text-xs font-semibold text-gray-800">Opsi Pengambilan & Pengiriman</p>
                    <label className="flex items-center gap-2 text-xs text-gray-700">
                      <input
                        type="checkbox"
                        disabled={!isTenantOwner}
                        checked={allowPickup}
                        onChange={(e) => setAllowPickup(e.target.checked)}
                        className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      Bisa Ambil di Workshop (Pickup)
                    </label>
                    <label className="flex items-center gap-2 text-xs text-gray-700">
                      <input
                        type="checkbox"
                        disabled={!isTenantOwner}
                        checked={allowDelivery}
                        onChange={(e) => setAllowDelivery(e.target.checked)}
                        className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      Bisa Kirim Kurir / Ekspedisi
                    </label>
                    <div className="pt-2 border-t border-gray-100 space-y-1">
                      <label className="flex items-center gap-2 text-xs text-gray-800">
                        <input
                          type="checkbox"
                          disabled={!isTenantOwner}
                          checked={customerAccountsEnabled}
                          onChange={(e) => setCustomerAccountsEnabled(e.target.checked)}
                          className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <strong>Mode Khusus Member (Nomor ID)</strong>
                      </label>
                      <p className="text-[11px] text-gray-500 pl-6">
                        Etalase publik tampil sebagai katalog read-only; hanya member terdaftar dengan Nomor ID dari Admin yang dapat memesan sesuai level POS.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <p className="text-xs font-semibold text-gray-800">Status Publikasi & Buka/Tutup</p>
                    <label className="flex items-center gap-2 text-xs text-gray-700">
                      <input
                        type="checkbox"
                        disabled={!isTenantOwner}
                        checked={isPublished}
                        onChange={(e) => setIsPublished(e.target.checked)}
                        className="rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      <strong>Publikasikan Toko</strong> (dapat diakses pelanggan di link publik)
                    </label>
                    <label className="flex items-center gap-2 text-xs text-gray-700">
                      <input
                        type="checkbox"
                        disabled={!isTenantOwner}
                        checked={isOpen}
                        onChange={(e) => setIsOpen(e.target.checked)}
                        className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <strong>Toko Buka</strong> (menerima pesanan baru)
                    </label>
                    {!isOpen && (
                      <input
                        type="text"
                        disabled={!isTenantOwner}
                        value={closedMessage}
                        onChange={(e) => setClosedMessage(e.target.value)}
                        maxLength={200}
                        placeholder="Pesan saat toko tutup sementara..."
                        className="w-full rounded-lg border border-amber-300 bg-amber-50/40 px-3 py-1.5 text-xs"
                      />
                    )}
                  </div>
                </div>

                {isTenantOwner && (
                  <div className="flex justify-end pt-3 border-t border-gray-100">
                    <button
                      type="submit"
                      disabled={isSavingConfig}
                      className="px-5 py-2.5 rounded-lg bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 transition-colors"
                    >
                      {isSavingConfig ? 'Menyimpan...' : 'Simpan Pengaturan Toko'}
                    </button>
                  </div>
                )}
              </div>
            </form>
          )}

          {/* SUB-SECTION 2: Curated Public Product Catalog */}
          {activeSubSection === 'catalog' && (
            <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h4 className="text-sm font-bold text-gray-900">
                    Kurasi Produk & Jasa untuk Katalog Publik
                  </h4>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Secara default seluruh produk tersembunyi. Centang produk yang ingin ditampilkan.
                    Harga yang tampil di publik selalu menggunakan harga <strong>End Customer</strong>{' '}
                    (harga Reseller/HPP tidak pernah terekspos).
                  </p>
                </div>
                {isTenantOwner && (
                  <button
                    type="button"
                    disabled={isSavingCatalog || isLoadingCatalog}
                    onClick={() => void handleSaveCatalog()}
                    className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-50 whitespace-nowrap"
                  >
                    {isSavingCatalog ? 'Menyimpan Katalog...' : 'Simpan Katalog Publik'}
                  </button>
                )}
              </div>

              {/* Search & Filter */}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Cari nama produk atau kategori..."
                  className="flex-1 min-w-[200px] rounded-lg border border-gray-300 px-3 py-2 text-xs"
                />
                {(['all', 'published', 'hidden'] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCatalogFilter(key)}
                    className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                      catalogFilter === key
                        ? 'bg-gray-900 text-white border-gray-900'
                        : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    {key === 'all'
                      ? `Semua (${catalogRows.length})`
                      : key === 'published'
                        ? `Tampil (${publishedCount})`
                        : `Tersembunyi (${catalogRows.length - publishedCount})`}
                  </button>
                ))}
              </div>

              {isLoadingCatalog ? (
                <div className="py-8 text-center text-xs text-gray-500">
                  Memuat daftar produk cabang...
                </div>
              ) : filteredCatalogRows.length === 0 ? (
                <div className="py-8 text-center text-xs text-gray-500 border border-dashed border-gray-200 rounded-xl">
                  Tidak ada produk yang cocok dengan filter saat ini.
                </div>
              ) : (
                <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden">
                  {filteredCatalogRows.map((row) => {
                    const isExpanded = expandedProductId === row.productId;
                    const areaBased = isCategoryAreaBased(row.unitType);
                    return (
                      <div key={row.productId} className="p-3.5 bg-white">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <input
                              type="checkbox"
                              disabled={!isTenantOwner}
                              checked={row.isPublished}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setCatalogRows((prev) =>
                                  prev.map((item) =>
                                    item.productId === row.productId
                                      ? { ...item, isPublished: checked }
                                      : item
                                  )
                                );
                              }}
                              className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 flex-shrink-0"
                            />
                            <div className="w-10 h-10 rounded-lg border border-gray-200 bg-gray-50 overflow-hidden flex-shrink-0 flex items-center justify-center">
                              {row.imageUrl ? (
                                <img
                                  src={row.imageUrl}
                                  alt={row.publicTitle || row.productName}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <span className="text-[10px] text-gray-400">Foto</span>
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-gray-900 truncate">
                                {row.publicTitle || row.productName}
                              </p>
                              <p className="text-[11px] text-gray-500">
                                {row.category} · {row.unitType || 'Per Pcs'} ·{' '}
                                <span className="font-semibold text-gray-800 tabular-nums">
                                  Rp {Math.round(row.endCustomerPrice).toLocaleString('id-ID')}
                                </span>
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                                row.isPublished
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-gray-50 text-gray-500 border-gray-200'
                              }`}
                            >
                              {row.isPublished ? 'Tampil' : 'Tersembunyi'}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedProductId(isExpanded ? null : row.productId)
                              }
                              className="px-2.5 py-1 rounded-lg border border-gray-200 text-xs font-medium text-gray-700 hover:bg-gray-50"
                            >
                              {isExpanded ? 'Tutup' : 'Atur Detail'}
                            </button>
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="mt-3 pt-3 border-t border-gray-100 grid grid-cols-1 md:grid-cols-2 gap-3 bg-gray-50/70 rounded-lg p-3">
                            <div>
                              <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                                Judul Tampil Publik (Opsional)
                              </label>
                              <input
                                type="text"
                                disabled={!isTenantOwner}
                                value={row.publicTitle}
                                placeholder={row.productName}
                                maxLength={120}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setCatalogRows((prev) =>
                                    prev.map((item) =>
                                      item.productId === row.productId
                                        ? { ...item, publicTitle: val }
                                        : item
                                    )
                                  );
                                }}
                                className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                                  Min. Order (Qty)
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  max={10000}
                                  disabled={!isTenantOwner}
                                  value={row.minQty}
                                  onChange={(e) => {
                                    const val = Math.max(1, Math.floor(Number(e.target.value) || 1));
                                    setCatalogRows((prev) =>
                                      prev.map((item) =>
                                        item.productId === row.productId
                                          ? { ...item, minQty: val }
                                          : item
                                      )
                                    );
                                  }}
                                  className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                                  Urutan Tampil
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  max={9999}
                                  disabled={!isTenantOwner}
                                  value={row.displayOrder}
                                  onChange={(e) => {
                                    const val = Math.max(0, Math.floor(Number(e.target.value) || 0));
                                    setCatalogRows((prev) =>
                                      prev.map((item) =>
                                        item.productId === row.productId
                                          ? { ...item, displayOrder: val }
                                          : item
                                      )
                                    );
                                  }}
                                  className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                                />
                              </div>
                            </div>
                            <div className="md:col-span-2">
                              <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                                Deskripsi Singkat untuk Pelanggan
                              </label>
                              <input
                                type="text"
                                disabled={!isTenantOwner}
                                value={row.publicDescription}
                                maxLength={240}
                                placeholder="Contoh: Bahan flexi 280gr cetak full color outdoor, tahan cuaca."
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setCatalogRows((prev) =>
                                    prev.map((item) =>
                                      item.productId === row.productId
                                        ? { ...item, publicDescription: val }
                                        : item
                                    )
                                  );
                                }}
                                className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <label className="cursor-pointer inline-flex items-center px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50">
                                {uploadingAsset === row.productId
                                  ? 'Mengunggah...'
                                  : 'Unggah Foto Produk (≤ 250 KB)'}
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp"
                                  disabled={!isTenantOwner || uploadingAsset !== null}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0] || null;
                                    e.target.value = '';
                                    void handleAssetUpload(f, 'product', row.productId);
                                  }}
                                  className="hidden"
                                />
                              </label>
                              {isTenantOwner && (
                                <button
                                  type="button"
                                  onClick={() => openAssetLibrary({ productId: row.productId })}
                                  className="px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-medium text-indigo-700 hover:bg-indigo-50"
                                >
                                  Pilih dari Aset
                                </button>
                              )}
                              {row.imageUrl && isTenantOwner && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRemoveAssetConfirm({
                                      kind: 'product',
                                      productId: row.productId,
                                      productName: row.publicTitle || row.productName,
                                      storagePath: row.imageStoragePath,
                                    })
                                  }
                                  className="text-xs text-red-600 hover:underline"
                                >
                                  Hapus Foto
                                </button>
                              )}
                            </div>
                            {areaBased && (
                              <label className="flex items-center gap-2 text-xs text-gray-700">
                                <input
                                  type="checkbox"
                                  disabled={!isTenantOwner}
                                  checked={row.allowCustomSize}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    setCatalogRows((prev) =>
                                      prev.map((item) =>
                                        item.productId === row.productId
                                          ? { ...item, allowCustomSize: checked }
                                          : item
                                      )
                                    );
                                  }}
                                  className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                                />
                                Izinkan pembeli mengisi ukuran custom (Panjang × Lebar cm)
                              </label>
                            )}
                            {productPhotoNotice && productPhotoNotice.productId === row.productId && (
                              <div
                                className={`md:col-span-2 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium ${
                                  productPhotoNotice.type === 'success'
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                    : 'border-red-200 bg-red-50 text-red-700'
                                }`}
                              >
                                {productPhotoNotice.text}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {isTenantOwner && catalogRows.length > 0 && (
                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    disabled={isSavingCatalog}
                    onClick={() => void handleSaveCatalog()}
                    className="px-5 py-2.5 rounded-lg bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {isSavingCatalog ? 'Menyimpan Katalog...' : 'Simpan Katalog Publik'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* SUB-SECTION 3: Backup & Restore Khusus Online Store (JSON, Terisolasi dari Restore POS) */}
          {activeSubSection === 'backup' && (
            <div className="space-y-4">
              {backupFeedback && (
                <div
                  className={`rounded-xl border px-4 py-3 text-xs font-medium ${
                    backupFeedback.type === 'success'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : backupFeedback.type === 'error'
                        ? 'border-red-200 bg-red-50 text-red-700'
                        : 'border-indigo-200 bg-indigo-50 text-indigo-800'
                  }`}
                >
                  {backupFeedback.text}
                </div>
              )}

              {/* Kartu Ekspor Backup JSON */}
              <div className="bg-white border border-gray-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div className="space-y-1 max-w-2xl">
                  <h4 className="text-sm font-bold text-gray-900">
                    Cadangkan Konfigurasi &amp; Katalog Online Store (JSON)
                  </h4>
                  <p className="text-xs text-gray-600 leading-relaxed">
                    Menyimpan pengaturan etalase, template, profil toko, serta seluruh kurasi katalog
                    produk (judul publik, deskripsi, urutan tampil, status tayang, dan referensi foto di
                    Storage) tanpa menyentuh transaksi POS, <span className="font-mono">/cek-order</span>,
                    maupun file di Storage.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isExportingBackup || isExecutingRestore}
                  onClick={() => void handleExportOnlineStoreBackup()}
                  className="px-4 py-2.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {isExportingBackup ? 'Menyiapkan JSON...' : 'Unduh Backup (.json)'}
                </button>
              </div>

              {/* Kartu Restore JSON dengan Dry-Run Preview & Chunked Batch */}
              <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
                <div className="space-y-1">
                  <h4 className="text-sm font-bold text-gray-900">
                    Pulihkan Backup Online Store (Pratinjau &amp; Pemetaan Otomatis)
                  </h4>
                  <p className="text-xs text-gray-600 leading-relaxed">
                    Cocokkan ratusan produk secara otomatis berdasarkan ID maupun Nama + Kategori
                    (tahan perubahan ID produk pasca-restore POS). Slug{' '}
                    <span className="font-mono font-semibold text-gray-800">{store.slug}</span> dan
                    cabang target tetap terkunci aman.
                  </p>
                </div>

                {!isTenantOwner ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
                    Pemulihan konfigurasi &amp; katalog Online Store hanya dapat dijalankan oleh{' '}
                    <strong>Owner Toko</strong>.
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-indigo-300 bg-indigo-50 text-indigo-700 text-xs font-bold hover:bg-indigo-100 cursor-pointer">
                        <span>
                          {isPreviewingRestore ? 'Memvalidasi File...' : 'Pilih File Backup (.json)'}
                        </span>
                        <input
                          ref={backupFileInputRef}
                          type="file"
                          accept=".json,application/json"
                          disabled={isPreviewingRestore || isExecutingRestore}
                          onChange={(e) => {
                            const f = e.target.files?.[0] || null;
                            void handleSelectBackupJsonFile(f);
                          }}
                          className="hidden"
                        />
                      </label>
                      {backupFileName && (
                        <span className="text-xs text-gray-700 font-mono truncate max-w-xs">
                          {backupFileName}
                        </span>
                      )}
                      {restorePreview && !isExecutingRestore && (
                        <button
                          type="button"
                          onClick={() => {
                            setRestorePreview(null);
                            setParsedBackupJson(null);
                            setRestoreConfirmed(false);
                            setBackupFileName('');
                            setRestoreProgress(null);
                            if (backupFileInputRef.current) backupFileInputRef.current.value = '';
                          }}
                          className="text-xs font-semibold text-gray-500 hover:text-gray-800"
                        >
                          Reset Pilihan
                        </button>
                      )}
                    </div>

                    {/* Ringkasan Dry-Run Preview */}
                    {restorePreview && (
                      <div className="space-y-4 pt-3 border-t border-gray-200">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
                            <p className="text-[11px] text-gray-500">Produk di Backup</p>
                            <p className="text-base font-bold text-gray-900 tabular-nums mt-0.5">
                              {restorePreview.summary.totalInBackup.toLocaleString('id-ID')}
                            </p>
                          </div>
                          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
                            <p className="text-[11px] text-emerald-700">Cocok &amp; Siap Pulih</p>
                            <p className="text-base font-bold text-emerald-800 tabular-nums mt-0.5">
                              {restorePreview.summary.matchedCount.toLocaleString('id-ID')}
                            </p>
                          </div>
                          <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3">
                            <p className="text-[11px] text-amber-800">Tidak Cocok / Lewati</p>
                            <p className="text-base font-bold text-amber-900 tabular-nums mt-0.5">
                              {restorePreview.summary.unmatchedCount.toLocaleString('id-ID')}
                            </p>
                          </div>
                          <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 p-3">
                            <p className="text-[11px] text-indigo-700">Foto Terverifikasi</p>
                            <p className="text-base font-bold text-indigo-900 tabular-nums mt-0.5">
                              {restorePreview.summary.verifiedStorageAssets.toLocaleString('id-ID')}
                            </p>
                          </div>
                        </div>

                        <div className="rounded-lg border border-gray-200 bg-gray-50/70 p-3.5 text-xs text-gray-700 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span>
                              Cabang target aktif:{' '}
                              <strong className="text-gray-900">
                                {restorePreview.targetBranchName}
                              </strong>{' '}
                              ({restorePreview.summary.currentPosProductCount.toLocaleString('id-ID')}{' '}
                              produk POS · {restorePreview.summary.currentCuratedCount.toLocaleString('id-ID')}{' '}
                              kurasi aktif)
                            </span>
                            {restorePreview.backupMeta.exportedAt && (
                              <span className="text-[11px] text-gray-500">
                                Backup:{' '}
                                {new Date(restorePreview.backupMeta.exportedAt).toLocaleString('id-ID')}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-gray-600 flex flex-wrap gap-x-4 gap-y-1">
                            <span>
                              ID+Nama: <strong>{restorePreview.summary.matchedByIdAndName}</strong>
                            </span>
                            <span>
                              Nama+Kategori:{' '}
                              <strong>{restorePreview.summary.matchedByNameAndCategory}</strong>
                            </span>
                            <span>
                              Nama saja: <strong>{restorePreview.summary.matchedByNameOnly}</strong>
                            </span>
                            <span>
                              ID saja: <strong>{restorePreview.summary.matchedByIdOnly}</strong>
                            </span>
                          </div>
                          {restorePreview.configPreview.hasConfig && (
                            <div className="pt-1.5 border-t border-gray-200 text-[11px] text-gray-600 flex flex-wrap gap-x-4 gap-y-1">
                              <span>
                                Etalase: <strong>{restorePreview.configPreview.storeDisplayName}</strong>
                              </span>
                              <span>
                                Template:{' '}
                                <strong className="font-mono">
                                  {restorePreview.configPreview.templateCodeResolved}
                                </strong>
                              </span>
                              <span>
                                Logo: <strong>{formatAssetStatusLabel(restorePreview.configPreview.logoAssetStatus)}</strong>
                              </span>
                              <span>
                                Banner: <strong>{formatAssetStatusLabel(restorePreview.configPreview.bannerAssetStatus)}</strong>
                              </span>
                            </div>
                          )}
                        </div>

                        {(restorePreview.warnings.length > 0 ||
                          restorePreview.configPreview.warnings.length > 0) && (
                          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-1 text-[11px] text-amber-900">
                            <p className="font-bold">Catatan Validasi:</p>
                            {[
                              ...restorePreview.warnings,
                              ...restorePreview.configPreview.warnings,
                            ].map((w, idx) => (
                              <p key={idx}>• {w}</p>
                            ))}
                          </div>
                        )}

                        {restorePreview.unmatchedSamples.length > 0 && (
                          <details className="rounded-lg border border-gray-200 bg-white">
                            <summary className="px-3.5 py-2 text-xs font-semibold text-gray-700 cursor-pointer select-none">
                              Lihat Produk yang Dilewati ({restorePreview.summary.unmatchedCount} item
                              {restorePreview.summary.unmatchedCount >
                              restorePreview.unmatchedSamples.length
                                ? `, menampilkan ${restorePreview.unmatchedSamples.length} pertama`
                                : ''}
                              )
                            </summary>
                            <div className="max-h-44 overflow-y-auto divide-y divide-gray-100 border-t border-gray-100 text-[11px]">
                              {restorePreview.unmatchedSamples.map((u) => (
                                <div key={`${u.sourceIndex}-${u.backupProductName}`} className="px-3.5 py-2">
                                  <span className="font-semibold text-gray-900">
                                    {u.backupProductName}
                                  </span>
                                  {u.backupCategory && (
                                    <span className="text-gray-500"> ({u.backupCategory})</span>
                                  )}
                                  <span className="text-gray-600"> — {u.reason}</span>
                                </div>
                              ))}
                            </div>
                          </details>
                        )}

                        {/* Opsi Cakupan Pemulihan */}
                        <div className="rounded-lg border border-gray-200 bg-gray-50 p-3.5 space-y-2.5 text-xs text-gray-800">
                          {restorePreview.configPreview.hasConfig && (
                            <label className="flex items-start gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={restoreApplyConfig}
                                disabled={isExecutingRestore}
                                onChange={(e) => setRestoreApplyConfig(e.target.checked)}
                                className="mt-0.5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                              />
                              <span>
                                <strong>Pulihkan pengaturan etalase</strong> (template, warna, profil,
                                WA, jam buka, catatan, &amp; logo/banner terverifikasi; slug &amp;
                                cabang tetap terkunci).
                              </span>
                            </label>
                          )}

                          <label className="flex items-start gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={restoreApplyProducts}
                              disabled={
                                isExecutingRestore || restorePreview.summary.matchedCount === 0
                              }
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setRestoreApplyProducts(checked);
                                if (!checked) setRestoreReplaceCuration(false);
                              }}
                              className="mt-0.5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            <span>
                              <strong>
                                Pulihkan {restorePreview.summary.matchedCount.toLocaleString('id-ID')}{' '}
                                kurasi produk cocok
                              </strong>{' '}
                              secara bertahap ({ONLINE_STORE_BACKUP_CHUNK_SIZE} produk per batch).
                            </span>
                          </label>

                          {restoreApplyProducts && restorePreview.summary.matchedCount > 0 && (
                            <label className="flex items-start gap-2 cursor-pointer pl-5 text-[11px] text-gray-700">
                              <input
                                type="checkbox"
                                checked={restoreReplaceCuration}
                                disabled={isExecutingRestore}
                                onChange={(e) => setRestoreReplaceCuration(e.target.checked)}
                                className="mt-0.5 rounded border-gray-300 text-amber-600 focus:ring-amber-500"
                              />
                              <span>
                                Ganti seluruh kurasi Online Store lama sebelum memulihkan (hanya
                                mengosongkan daftar kurasi etalase; <strong>tidak</strong> menghapus
                                produk POS maupun file foto di Storage).
                              </span>
                            </label>
                          )}

                          <label className="flex items-start gap-2 cursor-pointer pt-2 border-t border-gray-200">
                            <input
                              type="checkbox"
                              checked={restoreConfirmed}
                              disabled={isExecutingRestore}
                              onChange={(e) => setRestoreConfirmed(e.target.checked)}
                              className="mt-0.5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            <span>
                              Saya telah memeriksa pratinjau di atas dan siap memulihkan data Online
                              Store ke toko <strong>{store.storeDisplayName}</strong>.
                            </span>
                          </label>
                        </div>

                        {restoreProgress && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-[11px] text-gray-700">
                              <span>
                                Memulihkan batch {restoreProgress.currentBatch}/
                                {restoreProgress.totalBatches}...
                              </span>
                              <span className="font-mono">
                                {restoreProgress.savedCount.toLocaleString('id-ID')} /{' '}
                                {restoreProgress.totalTarget.toLocaleString('id-ID')} produk
                              </span>
                            </div>
                            <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-indigo-600 transition-all duration-300"
                                style={{
                                  width: `${Math.min(
                                    100,
                                    Math.round(
                                      (restoreProgress.currentBatch /
                                        Math.max(1, restoreProgress.totalBatches)) *
                                        100
                                    )
                                  )}%`,
                                }}
                              />
                            </div>
                          </div>
                        )}

                        <div className="flex justify-end">
                          <button
                            type="button"
                            disabled={
                              !restoreConfirmed ||
                              isExecutingRestore ||
                              (!restoreApplyConfig &&
                                (!restoreApplyProducts ||
                                  restorePreview.summary.matchedCount === 0))
                            }
                            onClick={() => void handleExecuteOnlineStoreRestore()}
                            className="px-5 py-2.5 rounded-lg bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {isExecutingRestore
                              ? 'Sedang Memulihkan...'
                              : 'Mulai Pulihkan Online Store'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SUB-SECTION 3: Digital Member Card Design & Live Preview (Owner & Admin Only) */}
          {activeSubSection === 'member-card' && (() => {
            const matchedBranch = branches.find((b) => b.id === (targetBranchId || store.targetBranchId));
            const previewStoreName =
              memberCardVerifiedStoreName ||
              displayName.trim() ||
              store.storeDisplayName ||
              storeName ||
              '';
            const previewBranchName =
              memberCardVerifiedBranchName || String(matchedBranch?.name || '').trim();
            const previewLogo = logoUrl || tenantFallbackLogoUrl || '';

            return (
              <div className="space-y-5">
                {!canManageMemberCard && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
                    Mode Baca Saja: Desain Kartu Member Digital hanya dapat diubah oleh{' '}
                    <strong>Owner</strong> atau <strong>Admin</strong>.
                  </div>
                )}

                {memberCardFeedback && (
                  <div
                    className={`rounded-xl border px-4 py-3 text-xs font-medium ${
                      memberCardFeedback.type === 'success'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-rose-200 bg-rose-50 text-rose-800'
                    }`}
                  >
                    {memberCardFeedback.text}
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  {/* Left Column: Controls */}
                  <div className="lg:col-span-7 bg-white border border-gray-200 rounded-xl p-5 space-y-5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h4 className="text-sm font-bold text-gray-900">
                          Pengaturan Kartu Member Digital 2-Sisi
                        </h4>
                        <p className="text-xs text-gray-500 mt-0.5">
                          Sesuaikan latar kartu depan &amp; belakang, tingkat kontras teks, serta QR layanan toko. Nomor ID 12 digit tidak pernah disimpan di file desain maupun QR Code.
                        </p>
                      </div>
                      {isLoadingMemberCard && (
                        <span className="text-[11px] font-semibold text-indigo-600 shrink-0">
                          Memuat...
                        </span>
                      )}
                    </div>

                    {/* Built-in Presets */}
                    <div className="space-y-2">
                      <label className="block text-xs font-semibold text-gray-800">
                        Preset Warna Dasar Kartu
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {ONLINE_STORE_MEMBER_CARD_PRESETS.map((preset) => {
                          const selected = memberCardConfig.presetId === preset.id;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              disabled={!canManageMemberCard}
                              onClick={() =>
                                setMemberCardConfig((prev) => ({
                                  ...prev,
                                  presetId: preset.id as OnlineStoreMemberCardPresetId,
                                }))
                              }
                              className={`text-left p-2.5 rounded-xl border transition-all disabled:opacity-60 ${
                                selected
                                  ? 'border-indigo-600 bg-indigo-50/50 ring-1 ring-indigo-600/30'
                                  : 'border-gray-200 hover:border-gray-300 bg-white'
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <span
                                  className="h-5 w-8 rounded-md shrink-0 border border-black/10"
                                  style={{
                                    backgroundImage: `linear-gradient(135deg, ${preset.gradientFrom}, ${preset.gradientVia}, ${preset.gradientTo})`,
                                  }}
                                />
                                <span className="text-xs font-bold text-gray-900 truncate">
                                  {preset.label}
                                </span>
                              </div>
                              <p className="text-[10px] text-gray-500 mt-1 line-clamp-2">
                                {preset.description}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Custom Background Upload Slots (Front & Back) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-gray-100">
                      <div className="rounded-xl border border-gray-200 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-gray-800">
                            Background Sisi Depan
                          </span>
                          {memberCardConfig.frontBgUrl ? (
                            <button
                              type="button"
                              disabled={!canManageMemberCard}
                              onClick={() =>
                                setMemberCardConfig((prev) => ({
                                  ...prev,
                                  frontBgUrl: '',
                                  frontBgStoragePath: null,
                                }))
                              }
                              className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 disabled:opacity-50"
                            >
                              Reset Preset
                            </button>
                          ) : null}
                        </div>
                        <p className="text-[11px] text-gray-500">
                          WebP/JPG/PNG (maks. 350 KB, dikompresi otomatis). Rasio ideal 16:10 / kartu CR80.
                        </p>
                        {memberCardConfig.frontBgUrl ? (
                          <img
                            src={memberCardConfig.frontBgUrl}
                            alt="Preview Background Depan"
                            className="w-full h-16 object-cover rounded-lg border border-gray-200"
                          />
                        ) : null}
                        <label
                          className={`inline-flex items-center justify-center w-full px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                            canManageMemberCard && !uploadingCardBg
                              ? 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 cursor-pointer'
                              : 'border-gray-200 bg-gray-100 text-gray-400 cursor-not-allowed'
                          }`}
                        >
                          {uploadingCardBg === 'card_front'
                            ? 'Mengunggah...'
                            : memberCardConfig.frontBgUrl
                              ? 'Ganti Gambar Depan'
                              : 'Unggah Background Depan'}
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            disabled={!canManageMemberCard || Boolean(uploadingCardBg)}
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0] || null;
                              e.target.value = '';
                              void handleUploadMemberCardBg(file, 'card_front');
                            }}
                          />
                        </label>
                      </div>

                      <div className="rounded-xl border border-gray-200 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-gray-800">
                            Background Sisi Belakang
                          </span>
                          {memberCardConfig.backBgUrl ? (
                            <button
                              type="button"
                              disabled={!canManageMemberCard}
                              onClick={() =>
                                setMemberCardConfig((prev) => ({
                                  ...prev,
                                  backBgUrl: '',
                                  backBgStoragePath: null,
                                }))
                              }
                              className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 disabled:opacity-50"
                            >
                              Reset Preset
                            </button>
                          ) : null}
                        </div>
                        <p className="text-[11px] text-gray-500">
                          Opsional (WebP/JPG/PNG, maks. 350 KB). Jika kosong, otomatis mengikuti preset warna kartu.
                        </p>
                        {memberCardConfig.backBgUrl ? (
                          <img
                            src={memberCardConfig.backBgUrl}
                            alt="Preview Background Belakang"
                            className="w-full h-16 object-cover rounded-lg border border-gray-200"
                          />
                        ) : null}
                        <label
                          className={`inline-flex items-center justify-center w-full px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                            canManageMemberCard && !uploadingCardBg
                              ? 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 cursor-pointer'
                              : 'border-gray-200 bg-gray-100 text-gray-400 cursor-not-allowed'
                          }`}
                        >
                          {uploadingCardBg === 'card_back'
                            ? 'Mengunggah...'
                            : memberCardConfig.backBgUrl
                              ? 'Ganti Gambar Belakang'
                              : 'Unggah Background Belakang'}
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            disabled={!canManageMemberCard || Boolean(uploadingCardBg)}
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0] || null;
                              e.target.value = '';
                              void handleUploadMemberCardBg(file, 'card_back');
                            }}
                          />
                        </label>
                      </div>
                    </div>

                    {/* Contrast Overlay Slider */}
                    <div className="space-y-1.5 pt-1 border-t border-gray-100">
                      <div className="flex items-center justify-between text-xs">
                        <label className="font-semibold text-gray-800">
                          Overlay Kontras Teks (saat memakai background gambar)
                        </label>
                        <span className="font-mono font-bold text-indigo-700 tabular-nums">
                          {memberCardConfig.overlayOpacity}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={35}
                        max={85}
                        step={5}
                        disabled={!canManageMemberCard}
                        value={memberCardConfig.overlayOpacity}
                        onChange={(e) =>
                          setMemberCardConfig((prev) => ({
                            ...prev,
                            overlayOpacity: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-indigo-600"
                      />
                      <p className="text-[11px] text-gray-500">
                        Menjaga Nomor ID 12 digit &amp; identitas toko tetap mudah dibaca di atas gambar terang maupun ramai.
                      </p>
                    </div>

                    {/* Optional Per-Tier Metallic Accent Color Customization */}
                    <div className="space-y-2.5 pt-1 border-t border-gray-100">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="text-xs font-semibold text-gray-800">
                            Warna Aksen &amp; Label per Tier (Opsional)
                          </span>
                          <p className="text-[11px] text-gray-500">
                            Sesuaikan warna metalik label tier &amp; garis aksen kartu untuk masing-masing tingkat member.
                          </p>
                        </div>
                        {Object.keys(memberCardConfig.tierColors || {}).length > 0 && (
                          <button
                            type="button"
                            disabled={!canManageMemberCard}
                            onClick={() =>
                              setMemberCardConfig((prev) => ({
                                ...prev,
                                tierColors: {},
                              }))
                            }
                            className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 whitespace-nowrap disabled:opacity-50"
                          >
                            Reset Semua
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                        {ONLINE_STORE_CUSTOMER_PRICE_LEVELS.map((posLv) => {
                          const tierMeta = getOnlineStoreExclusiveTier(posLv);
                          const activeHex = resolveMemberCardTierAccentHex(posLv, memberCardConfig);
                          const isCustom = Boolean(memberCardConfig.tierColors?.[posLv]);
                          return (
                            <div
                              key={posLv}
                              onClick={() => setMemberCardPreviewPosLevel(posLv)}
                              className={`rounded-lg border p-2 transition-colors cursor-pointer ${
                                memberCardPreviewPosLevel === posLv
                                  ? 'border-indigo-500 bg-indigo-50/40'
                                  : 'border-gray-200 bg-white hover:border-gray-300'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="text-[11px] font-bold text-gray-800 truncate">
                                  {tierMeta.label}
                                </span>
                                <input
                                  type="color"
                                  aria-label={`Warna aksen tier ${tierMeta.label}`}
                                  disabled={!canManageMemberCard}
                                  value={activeHex}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) => {
                                    const nextHex = e.target.value;
                                    setMemberCardPreviewPosLevel(posLv);
                                    setMemberCardConfig((prev) => ({
                                      ...prev,
                                      tierColors: {
                                        ...(prev.tierColors || {}),
                                        [posLv]: nextHex,
                                      },
                                    }));
                                  }}
                                  className="h-5 w-6 rounded border border-gray-300 bg-transparent cursor-pointer disabled:opacity-50"
                                />
                              </div>
                              <div className="mt-1 flex items-center justify-between gap-1">
                                <span className="font-mono text-[9.5px] text-gray-500 uppercase">
                                  {activeHex}
                                </span>
                                {isCustom && canManageMemberCard ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setMemberCardConfig((prev) => {
                                        const next = { ...(prev.tierColors || {}) };
                                        delete next[posLv];
                                        return { ...prev, tierColors: next };
                                      });
                                    }}
                                    className="text-[9.5px] font-semibold text-gray-500 hover:text-rose-600"
                                    title="Kembalikan warna default tier ini"
                                  >
                                    Reset
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Non-Sensitive QR Code Setting */}
                    <div className="space-y-2.5 pt-1 border-t border-gray-100">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <span className="text-xs font-semibold text-gray-800">
                            QR Code di Sisi Belakang Kartu
                          </span>
                          <p className="text-[11px] text-gray-500">
                            Hanya berisi tautan layanan non-sensitif (tidak memuat Nomor ID / HP member).
                          </p>
                        </div>
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700">
                          <input
                            type="checkbox"
                            disabled={!canManageMemberCard}
                            checked={memberCardConfig.qrEnabled && memberCardConfig.qrTarget !== 'off'}
                            onChange={(e) => {
                              const enabled = e.target.checked;
                              setMemberCardConfig((prev) => ({
                                ...prev,
                                qrEnabled: enabled,
                                qrTarget: enabled
                                  ? prev.qrTarget === 'off'
                                    ? 'store'
                                    : prev.qrTarget
                                  : 'off',
                              }));
                            }}
                            className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                          />
                          Aktifkan QR
                        </label>
                      </div>

                      {memberCardConfig.qrEnabled && memberCardConfig.qrTarget !== 'off' && (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          {(
                            [
                              { id: 'store', label: 'Katalog Toko' },
                              { id: 'tracking', label: 'Cek Order (/cek-order)' },
                              { id: 'wa', label: 'WhatsApp Admin' },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              disabled={!canManageMemberCard}
                              onClick={() => {
                                setMemberCardConfig((prev) => ({
                                  ...prev,
                                  qrEnabled: true,
                                  qrTarget: opt.id as OnlineStoreMemberCardQrTarget,
                                }));
                                setMemberCardPreviewSide('back');
                              }}
                              className={`px-3 py-2 rounded-lg border text-xs font-semibold transition-colors disabled:opacity-60 ${
                                memberCardConfig.qrTarget === opt.id
                                  ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                                  : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Short Security Note */}
                    <div className="space-y-1.5 pt-1 border-t border-gray-100">
                      <div className="flex items-center justify-between text-xs">
                        <label className="font-semibold text-gray-800">
                          Catatan Keamanan Sisi Belakang
                        </label>
                        <span className="text-[11px] text-gray-400 tabular-nums">
                          {memberCardConfig.securityNote.length}/160
                        </span>
                      </div>
                      <textarea
                        rows={2}
                        maxLength={160}
                        disabled={!canManageMemberCard}
                        value={memberCardConfig.securityNote}
                        onChange={(e) =>
                          setMemberCardConfig((prev) => ({
                            ...prev,
                            securityNote: e.target.value,
                          }))
                        }
                        placeholder={DEFAULT_ONLINE_STORE_MEMBER_CARD_SECURITY_NOTE}
                        className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs text-gray-800 focus:border-indigo-500 focus:ring-indigo-500 disabled:bg-gray-50"
                      />
                    </div>

                    {canManageMemberCard && (
                      <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
                        <button
                          type="button"
                          disabled={isSavingMemberCard}
                          onClick={() => void handleSaveMemberCardConfig()}
                          className="px-5 py-2.5 rounded-lg bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 disabled:opacity-50 transition-colors"
                        >
                          {isSavingMemberCard ? 'Menyimpan...' : 'Simpan Desain Kartu Member'}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Right Column: Live Preview & Tier Switcher */}
                  <div className="lg:col-span-5 bg-white border border-gray-200 rounded-xl p-5 space-y-4 lg:sticky lg:top-4">
                    <div>
                      <h5 className="text-xs font-bold text-gray-900 uppercase tracking-wider">
                        Live Preview Kartu Member
                      </h5>
                      <p className="text-[11px] text-gray-500 mt-0.5">
                        Pratinjau desain saja. Unduh kartu PNG/PDF dilakukan saat Buat ID atau Reset &amp; Cetak Kartu di menu <strong>Online Store → Verifikasi Pelanggan</strong>.
                      </p>
                    </div>

                    <MemberCardView
                      tenantOrStoreName={previewStoreName}
                      branchName={previewBranchName}
                      logoUrl={previewLogo}
                      memberName="Budi Santoso"
                      posLevel={memberCardPreviewPosLevel}
                      memberIdDisplay={formatOnlineStoreMemberId('123420250012', ' • ')}
                      joinedDateLabel="12/05/2025"
                      statusLabel="Aktif"
                      cardConfig={memberCardConfig}
                      storeSlug={store.slug}
                      whatsappNumber={whatsappNumber || store.whatsappNumber || storePhone}
                      pickupAddress={pickupAddress || store.pickupAddress || storeAddress}
                      openHours={openHours || store.openHours || storeOpenHours}
                      side={memberCardPreviewSide}
                      onSideChange={setMemberCardPreviewSide}
                      showPosLevelHint={true}
                      enableExport={false}
                    />

                    {/* Exclusive Tier Switcher (Presentation Layer Mapping) */}
                    <div className="space-y-2 pt-2 border-t border-gray-100">
                      <div className="text-[11px] font-semibold text-gray-700">
                        Uji Tampilan Tier Eksklusif (Pemetaan Level POS)
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                        {ONLINE_STORE_CUSTOMER_PRICE_LEVELS.map((posLv) => {
                          const meta = getOnlineStoreExclusiveTier(posLv);
                          const active = memberCardPreviewPosLevel === posLv;
                          return (
                            <button
                              key={posLv}
                              type="button"
                              onClick={() => setMemberCardPreviewPosLevel(posLv)}
                              className={`px-2.5 py-1.5 rounded-lg border text-left transition-colors ${
                                active
                                  ? 'border-indigo-600 bg-indigo-50 text-indigo-800'
                                  : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                              }`}
                            >
                              <div className="text-xs font-bold leading-tight">{meta.label}</div>
                              <div className="text-[10px] text-gray-500 truncate">POS: {posLv}</div>
                            </button>
                          );
                        })}
                      </div>
                      <p className="text-[10px] text-gray-500">
                        Logika harga &amp; data level pelanggan di POS tetap menggunakan End Customer–Corporate; label Silver–Signature hanya untuk tampilan kartu &amp; etalase member.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
        </>
      )}

      {/* Modal Konfirmasi Lepas / Hapus File Aset dari Storage */}
      {removeAssetConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 max-w-md w-full p-5 shadow-xl space-y-4">
            <div>
              <h4 className="text-sm font-bold text-gray-900">
                {removeAssetConfirm.kind === 'logo'
                  ? 'Hapus Logo Khusus Online Store?'
                  : removeAssetConfirm.kind === 'banner'
                    ? 'Hapus Banner Toko Online?'
                    : `Hapus Foto Produk "${removeAssetConfirm.productName}"?`}
              </h4>
              <p className="text-xs text-gray-600 mt-1.5 leading-relaxed">
                Pilih apakah Anda ingin menghapus file fisik dari storage{' '}
                <code className="font-mono text-[11px] bg-gray-100 px-1 rounded">store-logos</code>{' '}
                (aman — hanya menghapus bila tidak dipakai item lain dan tidak menyentuh Logo Utama POS),
                atau cukup melepasnya agar masih bisa dipilih kembali dari Galeri Aset.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              {removeAssetConfirm.storagePath && (
                <button
                  type="button"
                  disabled={isProcessingRemoveAsset}
                  onClick={() => void handleConfirmRemoveAsset(true)}
                  className="w-full py-2 px-3 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-50"
                >
                  {isProcessingRemoveAsset
                    ? 'Memproses...'
                    : 'Lepas & Hapus File Fisik dari Storage'}
                </button>
              )}
              <button
                type="button"
                disabled={isProcessingRemoveAsset}
                onClick={() => void handleConfirmRemoveAsset(false)}
                className="w-full py-2 px-3 rounded-lg border border-gray-300 bg-white text-gray-800 text-xs font-semibold hover:bg-gray-50 disabled:opacity-50"
              >
                Lepas dari Tampilan Saja (Simpan di Galeri Aset)
              </button>
              <button
                type="button"
                disabled={isProcessingRemoveAsset}
                onClick={() => setRemoveAssetConfirm(null)}
                className="w-full py-2 px-3 rounded-lg text-gray-500 text-xs font-semibold hover:text-gray-800"
              >
                Batal
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Pilih dari Aset Tersimpan / Kelola Storage Online Store */}
      {assetLibraryTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 max-w-3xl w-full max-h-[85vh] flex flex-col shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-200 flex items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-gray-900">
                  {assetLibraryTarget === 'logo'
                    ? 'Pilih Logo dari Aset Tersimpan'
                    : assetLibraryTarget === 'banner'
                      ? 'Pilih Banner dari Aset Tersimpan'
                      : assetLibraryTarget === 'manage'
                        ? 'Kelola Aset Storage Online Store'
                        : 'Pilih Foto Produk dari Aset Tersimpan'}
                </h4>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Menampilkan file khusus folder Online Store milik toko ini. Logo Utama POS tidak tersentuh.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAssetLibraryTarget(null)}
                className="px-2.5 py-1 rounded-lg border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-50"
              >
                Tutup
              </button>
            </div>

            <div className="px-5 py-3 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2 bg-gray-50/70">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { key: 'all', label: `Semua (${storageAssets.length})` },
                    {
                      key: 'logo',
                      label: `Logo (${storageAssets.filter((a) => a.assetCategory === 'logo').length})`,
                    },
                    {
                      key: 'banner',
                      label: `Banner (${storageAssets.filter((a) => a.assetCategory === 'banner').length})`,
                    },
                    {
                      key: 'product',
                      label: `Produk (${storageAssets.filter((a) => a.assetCategory === 'product').length})`,
                    },
                    {
                      key: 'unused',
                      label: `Tidak Dipakai (${storageAssets.filter((a) => !a.isUsed).length})`,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setAssetLibraryCategory(tab.key)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                      assetLibraryCategory === tab.key
                        ? 'bg-gray-900 text-white border-gray-900'
                        : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={isLoadingAssets}
                onClick={() => void fetchStorageAssets()}
                className="text-xs font-semibold text-indigo-700 hover:underline disabled:opacity-50"
              >
                {isLoadingAssets ? 'Memuat...' : 'Segarkan'}
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-3">
              {assetLibraryFeedback && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                    assetLibraryFeedback.type === 'success'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-red-200 bg-red-50 text-red-700'
                  }`}
                >
                  {assetLibraryFeedback.text}
                </div>
              )}

              {isLoadingAssets ? (
                <div className="py-10 text-center text-xs text-gray-500">
                  Memuat daftar file aset di storage...
                </div>
              ) : (() => {
                const filtered = storageAssets.filter((item) => {
                  if (assetLibraryCategory === 'all') return true;
                  if (assetLibraryCategory === 'unused') return !item.isUsed;
                  return item.assetCategory === assetLibraryCategory;
                });

                if (filtered.length === 0) {
                  return (
                    <div className="py-10 text-center text-xs text-gray-500 border border-dashed border-gray-200 rounded-xl">
                      Belum ada file aset pada kategori ini.
                    </div>
                  );
                }

                return (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {filtered.map((asset) => {
                      const sizeKb = Math.max(1, Math.round((asset.sizeBytes || 0) / 1024));
                      const isConfirming = confirmDeleteStoragePath === asset.storagePath;
                      const isDeleting = deletingAssetPath === asset.storagePath;
                      return (
                        <div
                          key={asset.storagePath}
                          className="rounded-xl border border-gray-200 bg-white overflow-hidden flex flex-col"
                        >
                          <div className="h-28 bg-gray-100 flex items-center justify-center overflow-hidden border-b border-gray-100">
                            {asset.signedUrl ? (
                              <img
                                src={asset.signedUrl}
                                alt={asset.fileName}
                                className="w-full h-full object-contain p-1"
                              />
                            ) : (
                              <span className="text-[11px] text-gray-400">Pratinjau tidak tersedia</span>
                            )}
                          </div>
                          <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                            <div>
                              <p
                                className="text-xs font-semibold text-gray-900 truncate"
                                title={asset.fileName}
                              >
                                {asset.fileName}
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-gray-100 text-gray-700 uppercase">
                                  {asset.assetCategory}
                                </span>
                                <span className="text-[10px] text-gray-500 tabular-nums">
                                  {sizeKb} KB
                                </span>
                                <span
                                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                                    asset.isUsed
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : 'bg-amber-50 text-amber-800 border-amber-200'
                                  }`}
                                >
                                  {asset.isUsed ? 'Sedang Dipakai' : 'Tidak Dipakai'}
                                </span>
                              </div>
                              {asset.inUseBy.length > 0 && (
                                <p className="text-[10px] text-gray-500 mt-1 truncate">
                                  Dipakai: {asset.inUseBy.join(', ')}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 pt-1">
                              {assetLibraryTarget !== 'manage' && (
                                <button
                                  type="button"
                                  onClick={() => handleSelectSavedAsset(asset)}
                                  className="flex-1 py-1.5 px-2 rounded-lg bg-indigo-600 text-white text-[11px] font-semibold hover:bg-indigo-700"
                                >
                                  Pilih Aset
                                </button>
                              )}
                              {!asset.isUsed && (
                                isConfirming ? (
                                  <div className="flex items-center gap-1 flex-1">
                                    <button
                                      type="button"
                                      disabled={isDeleting}
                                      onClick={() =>
                                        void handleDeleteStorageAssetPermanent(asset.storagePath)
                                      }
                                      className="flex-1 py-1.5 px-2 rounded-lg bg-red-600 text-white text-[11px] font-semibold hover:bg-red-700 disabled:opacity-50"
                                    >
                                      {isDeleting ? 'Menghapus...' : 'Ya, Hapus'}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isDeleting}
                                      onClick={() => setConfirmDeleteStoragePath(null)}
                                      className="py-1.5 px-2 rounded-lg border border-gray-200 text-[11px] text-gray-600 hover:bg-gray-50"
                                    >
                                      Batal
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteStoragePath(asset.storagePath)}
                                    className="py-1.5 px-2.5 rounded-lg border border-red-200 bg-red-50 text-red-700 text-[11px] font-semibold hover:bg-red-100"
                                  >
                                    Hapus File
                                  </button>
                                )
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default TenantOnlineStorePanel;
