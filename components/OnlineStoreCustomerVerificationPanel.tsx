import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  DEFAULT_ONLINE_STORE_MEMBER_CARD_CONFIG,
  ONLINE_STORE_CUSTOMER_PRICE_LEVELS,
  formatOnlineStoreMemberId,
  formatOnlineStoreTierWithPosLevel,
  type OnlineStoreCustomerAccountAdminItem,
  type OnlineStoreCustomerAccountCounts,
  type OnlineStoreCustomerAccountStatus,
  type OnlineStoreCustomerPriceLevel,
  type OnlineStoreMemberCardConfig,
  type OnlineStoreOfflineCustomerCandidate,
  type OnlineStoreTempPasswordDelivery,
} from '../shared/onlineStoreTypes';
import { MemberCardView } from './shared/MemberCardView';
import {
  buildWorkspaceCacheKey,
  getWorkspaceSessionCache,
  invalidateWorkspaceCacheByPrefix,
  setWorkspaceSessionCache,
} from '../src/utils/workspaceSessionCache';

interface CachedCustomerVerificationPayload {
  accounts: OnlineStoreCustomerAccountAdminItem[];
  counts: OnlineStoreCustomerAccountCounts;
  customerAccountsEnabled: boolean;
  canManage: boolean;
  schemaNotReady: boolean;
}

interface OnlineStoreCustomerVerificationPanelProps {
  tenantId?: string | null;
  activeBranchId?: string | null;
  isTenantOwner: boolean;
  isDemoMode: boolean;
  getAccessToken: () => Promise<string | null>;
  onOpenOnlineStoreSettings: () => void;
  onPendingCountChanged?: (pendingCount: number) => void;
  onPosCustomerCreated?: (customer: OnlineStoreOfflineCustomerCandidate) => void;
  onTempPasswordIssued?: (delivery: OnlineStoreTempPasswordDelivery) => void;
}

type StatusFilterKey = 'pending' | 'active' | 'rejected' | 'suspended' | 'all';

const EMPTY_COUNTS: OnlineStoreCustomerAccountCounts = {
  total: 0,
  pending: 0,
  active: 0,
  rejected: 0,
  suspended: 0,
};

const STATUS_META: Record<
  OnlineStoreCustomerAccountStatus,
  { label: string; className: string }
> = {
  pending: {
    label: 'Menunggu Verifikasi',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  active: {
    label: 'Aktif',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  rejected: {
    label: 'Ditolak',
    className: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  suspended: {
    label: 'Nonaktif',
    className: 'bg-gray-100 text-gray-600 border-gray-200',
  },
};

const formatDateTimeId = (iso: string | null | undefined): string => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const OnlineStoreCustomerVerificationPanel: React.FC<
  OnlineStoreCustomerVerificationPanelProps
> = ({
  tenantId,
  activeBranchId,
  isTenantOwner,
  isDemoMode,
  getAccessToken,
  onOpenOnlineStoreSettings,
  onPendingCountChanged,
  onPosCustomerCreated,
  onTempPasswordIssued,
}) => {
  const initialCacheKey = buildWorkspaceCacheKey(
    tenantId,
    activeBranchId,
    'onlineStore:customers',
    'active::'
  );
  const initialCached = !isDemoMode
    ? getWorkspaceSessionCache<CachedCustomerVerificationPayload>(initialCacheKey)
    : null;

  const [accounts, setAccounts] = useState<OnlineStoreCustomerAccountAdminItem[]>(
    () => initialCached?.accounts ?? []
  );
  const [counts, setCounts] = useState<OnlineStoreCustomerAccountCounts>(
    () => initialCached?.counts ?? EMPTY_COUNTS
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilterKey>('active');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [isLoading, setIsLoading] = useState(() => !isDemoMode && !initialCached);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(() => isDemoMode || Boolean(initialCached));
  const [schemaNotReady, setSchemaNotReady] = useState(
    () => initialCached?.schemaNotReady ?? false
  );
  const [customerAccountsEnabled, setCustomerAccountsEnabled] = useState(
    () => initialCached?.customerAccountsEnabled ?? false
  );
  const [canManage, setCanManage] = useState(() => initialCached?.canManage ?? false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [busyAccountId, setBusyAccountId] = useState<string | null>(null);
  const requestSeqRef = useRef(0);
  const hasLoadedOnceRef = useRef(Boolean(initialCached));
  const lastBranchIdRef = useRef(activeBranchId);

  // Modal Approval / Edit Level & Tautan POS
  const [modalMode, setModalMode] = useState<'approve' | 'edit' | null>(null);
  const [modalAccount, setModalAccount] = useState<OnlineStoreCustomerAccountAdminItem | null>(
    null
  );
  const [modalLevel, setModalLevel] = useState<OnlineStoreCustomerPriceLevel>('End Customer');
  const [modalLinkMode, setModalLinkMode] = useState<'existing' | 'create_new' | 'none'>('none');
  const [modalLinkedCustomerId, setModalLinkedCustomerId] = useState<number | null>(null);
  const [modalAdminNote, setModalAdminNote] = useState('');
  const [branchSearchQuery, setBranchSearchQuery] = useState('');
  const [branchCandidates, setBranchCandidates] = useState<OnlineStoreOfflineCustomerCandidate[]>(
    []
  );
  const [isSearchingBranch, setIsSearchingBranch] = useState(false);
  const [isSubmittingModal, setIsSubmittingModal] = useState(false);

  // Modal Tolak Pengajuan
  const [rejectAccount, setRejectAccount] = useState<OnlineStoreCustomerAccountAdminItem | null>(
    null
  );
  const [rejectReason, setRejectReason] = useState('');

  // Generator Nomor ID langsung dari Pelanggan POS Cabang
  const [posGenQuery, setPosGenQuery] = useState('');
  const [posGenCandidates, setPosGenCandidates] = useState<OnlineStoreOfflineCustomerCandidate[]>(
    []
  );
  const [isSearchingPosGen, setIsSearchingPosGen] = useState(false);
  const [hasSearchedPosGen, setHasSearchedPosGen] = useState(false);
  const [issuingPosCustomerId, setIssuingPosCustomerId] = useState<number | null>(null);

  // Fallback Modal Pengiriman Nomor ID Member (bila tidak di-host di OnlineStoreWorkspace)
  const [tempDelivery, setTempDelivery] = useState<OnlineStoreTempPasswordDelivery | null>(null);
  const [copiedDelivery, setCopiedDelivery] = useState<'message' | 'password' | null>(null);
  const [fallbackCardConfig, setFallbackCardConfig] = useState<OnlineStoreMemberCardConfig>(() => ({
    ...DEFAULT_ONLINE_STORE_MEMBER_CARD_CONFIG,
  }));
  const [fallbackCardMeta, setFallbackCardMeta] = useState<{
    slug: string;
    storeDisplayName: string;
    branchName: string;
    logoUrl: string;
    whatsappNumber: string;
    pickupAddress: string;
    openHours: string;
  } | null>(null);

  useEffect(() => {
    if (!tempDelivery || isDemoMode || fallbackCardMeta) return;
    let cancelled = false;
    (async () => {
      try {
        const token = await getAccessToken();
        if (!token) return;
        const res = await fetch('/api/tenant/online-store/member-card-config', {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json().catch(() => ({}));
        if (!cancelled && res.ok && data?.ok && data.config) {
          setFallbackCardConfig(data.config as OnlineStoreMemberCardConfig);
          setFallbackCardMeta({
            slug: String(data.slug || ''),
            storeDisplayName: String(data.storeDisplayName || '').trim(),
            branchName: String(data.branchName || '').trim(),
            logoUrl: String(data.logoUrl || '').trim(),
            whatsappNumber: String(data.whatsappNumber || '').trim(),
            pickupAddress: String(data.pickupAddress || '').trim(),
            openHours: String(data.openHours || '').trim(),
          });
        }
      } catch {
        // Fallback silently to default config
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fallbackCardMeta, getAccessToken, isDemoMode, tempDelivery]);

  const customersCacheKey = useMemo(
    () =>
      buildWorkspaceCacheKey(
        tenantId,
        activeBranchId,
        'onlineStore:customers',
        `${statusFilter}::${debouncedSearch.trim().toLowerCase()}`
      ),
    [tenantId, activeBranchId, statusFilter, debouncedSearch]
  );

  const customersCachePrefix = useMemo(
    () => buildWorkspaceCacheKey(tenantId, activeBranchId, 'onlineStore:customers', ''),
    [tenantId, activeBranchId]
  );

  const invalidateCustomersCache = useCallback(() => {
    invalidateWorkspaceCacheByPrefix(customersCachePrefix);
  }, [customersCachePrefix]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadAccounts = useCallback(
    async (silent = false) => {
      if (isDemoMode) {
        setIsLoading(false);
        setIsRefreshing(false);
        setHasLoadedOnce(true);
        return;
      }
      const seq = ++requestSeqRef.current;
      const shouldRunSilently = silent || hasLoadedOnceRef.current;
      if (shouldRunSilently) setIsRefreshing(true);
      else setIsLoading(true);

      try {
        const token = await getAccessToken();
        if (!token) return;

        const qs = new URLSearchParams();
        qs.set('status', statusFilter);
        if (debouncedSearch) qs.set('search', debouncedSearch);

        const res = await fetch(`/api/tenant/online-store/customers?${qs.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        const data = await res.json().catch(() => ({}));
        if (seq !== requestSeqRef.current) return;
        if (!res.ok || !data?.ok) {
          setFeedback({
            type: 'error',
            text: data?.error || 'Gagal memuat daftar verifikasi pelanggan Online Store.',
          });
          return;
        }

        const nextSchemaNotReady = Boolean(data.schemaNotReady);
        const nextCustomerAccountsEnabled = Boolean(data.customerAccountsEnabled);
        const nextCanManage = Boolean(data.canManage);
        const nextCounts: OnlineStoreCustomerAccountCounts = {
          total: Number(data.counts?.total || 0),
          pending: Number(data.counts?.pending || 0),
          active: Number(data.counts?.active || 0),
          rejected: Number(data.counts?.rejected || 0),
          suspended: Number(data.counts?.suspended || 0),
        };
        const nextAccounts: OnlineStoreCustomerAccountAdminItem[] = Array.isArray(data.accounts)
          ? data.accounts
          : [];

        setSchemaNotReady(nextSchemaNotReady);
        setCustomerAccountsEnabled(nextCustomerAccountsEnabled);
        setCanManage(nextCanManage);
        setCounts(nextCounts);
        setAccounts(nextAccounts);
        setHasLoadedOnce(true);
        hasLoadedOnceRef.current = true;
        setWorkspaceSessionCache<CachedCustomerVerificationPayload>(customersCacheKey, {
          accounts: nextAccounts,
          counts: nextCounts,
          customerAccountsEnabled: nextCustomerAccountsEnabled,
          canManage: nextCanManage,
          schemaNotReady: nextSchemaNotReady,
        });
        onPendingCountChanged?.(nextCounts.pending);
      } catch (err: unknown) {
        if (seq !== requestSeqRef.current) return;
        setFeedback({
          type: 'error',
          text:
            err instanceof Error
              ? err.message
              : 'Gagal menghubungi server untuk verifikasi pelanggan.',
        });
      } finally {
        if (seq === requestSeqRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [
      customersCacheKey,
      debouncedSearch,
      getAccessToken,
      isDemoMode,
      onPendingCountChanged,
      statusFilter,
    ]
  );

  useEffect(() => {
    const branchChanged = lastBranchIdRef.current !== activeBranchId;
    lastBranchIdRef.current = activeBranchId;

    const cached = !isDemoMode
      ? getWorkspaceSessionCache<CachedCustomerVerificationPayload>(customersCacheKey)
      : null;

    if (cached) {
      setAccounts(cached.accounts);
      setCounts(cached.counts);
      setCustomerAccountsEnabled(cached.customerAccountsEnabled);
      setCanManage(cached.canManage);
      setSchemaNotReady(cached.schemaNotReady);
      setHasLoadedOnce(true);
      hasLoadedOnceRef.current = true;
      setIsLoading(false);
    } else if (branchChanged) {
      hasLoadedOnceRef.current = false;
      setHasLoadedOnce(false);
    }

    void loadAccounts(Boolean(cached) || hasLoadedOnceRef.current);
  }, [activeBranchId, customersCacheKey, isDemoMode, loadAccounts]);

  useEffect(() => {
    if (isDemoMode || typeof window === 'undefined') return;
    let timer: number | null = null;
    const handleCustomersChanged = () => {
      invalidateCustomersCache();
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        void loadAccounts(true);
      }, 450);
    };
    window.addEventListener('nalamedia:online-store-customers-changed', handleCustomersChanged);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener('nalamedia:online-store-customers-changed', handleCustomersChanged);
    };
  }, [invalidateCustomersCache, isDemoMode, loadAccounts]);

  const searchBranchCustomers = useCallback(
    async (query: string) => {
      if (isDemoMode) return;
      setIsSearchingBranch(true);
      try {
        const token = await getAccessToken();
        if (!token) return;
        const res = await fetch(
          `/api/tenant/online-store/customers/branch-candidates?q=${encodeURIComponent(query)}`,
          {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
          }
        );
        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.ok && Array.isArray(data.customers)) {
          setBranchCandidates(data.customers);
        }
      } catch {
        // Non-blocking
      } finally {
        setIsSearchingBranch(false);
      }
    },
    [getAccessToken, isDemoMode]
  );

  const handleSearchPosForGenerator = useCallback(
    async (queryOverride?: string) => {
      if (isDemoMode) return;
      const q = (queryOverride !== undefined ? queryOverride : posGenQuery).trim();
      setIsSearchingPosGen(true);
      setHasSearchedPosGen(true);
      try {
        const token = await getAccessToken();
        if (!token) return;
        const res = await fetch(
          `/api/tenant/online-store/customers/branch-candidates?q=${encodeURIComponent(q)}`,
          {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          setFeedback({
            type: 'error',
            text: data?.error || 'Gagal mencari pelanggan POS cabang.',
          });
          return;
        }
        setPosGenCandidates(Array.isArray(data.customers) ? data.customers : []);
      } catch (err: unknown) {
        setFeedback({
          type: 'error',
          text: err instanceof Error ? err.message : 'Gagal mencari pelanggan POS cabang.',
        });
      } finally {
        setIsSearchingPosGen(false);
      }
    },
    [getAccessToken, isDemoMode, posGenQuery]
  );

  const handleIssueMemberIdFromPos = async (cand: OnlineStoreOfflineCustomerCandidate) => {
    if (isDemoMode) return;
    setIssuingPosCustomerId(cand.id);
    setFeedback(null);
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch('/api/tenant/online-store/customers/issue-from-pos', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          customerId: cand.id,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setFeedback({
          type: 'error',
          text: data?.error || 'Gagal menerbitkan Nomor ID member.',
        });
        return;
      }

      if (data.delivery) {
        const delivery = data.delivery as OnlineStoreTempPasswordDelivery;
        if (onTempPasswordIssued) {
          onTempPasswordIssued(delivery);
        } else {
          setTempDelivery(delivery);
          setCopiedDelivery(null);
        }
      }
      setFeedback({
        type: 'success',
        text: `Nomor ID untuk ${cand.name} (Level POS: ${cand.level}) siap dikirim ke WhatsApp.`,
      });
      invalidateCustomersCache();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('nalamedia:online-store-customers-changed'));
      }
      await loadAccounts(true);
      await handleSearchPosForGenerator(posGenQuery);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menerbitkan Nomor ID member.',
      });
    } finally {
      setIssuingPosCustomerId(null);
    }
  };

  const openApproveOrEditModal = (
    acc: OnlineStoreCustomerAccountAdminItem,
    mode: 'approve' | 'edit'
  ) => {
    setFeedback(null);
    setModalMode(mode);
    setModalAccount(acc);
    setModalAdminNote(acc.adminNote || '');

    const firstOffline = acc.offlineCandidates[0] || null;
    if (acc.linkedCustomer) {
      setModalLinkMode('existing');
      setModalLinkedCustomerId(acc.linkedCustomer.id);
      setModalLevel(acc.linkedCustomer.level);
      setBranchCandidates([
        acc.linkedCustomer,
        ...acc.offlineCandidates.filter((c) => c.id !== acc.linkedCustomer?.id),
      ]);
    } else if (firstOffline) {
      setModalLinkMode('existing');
      setModalLinkedCustomerId(firstOffline.id);
      setModalLevel(firstOffline.level);
      setBranchCandidates(acc.offlineCandidates);
    } else {
      setModalLinkMode(mode === 'approve' ? 'create_new' : 'none');
      setModalLinkedCustomerId(null);
      setModalLevel(acc.approvedLevel || 'End Customer');
      setBranchCandidates([]);
    }
    setBranchSearchQuery('');
  };

  const handleSubmitModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalAccount || !modalMode || isDemoMode) return;
    if (modalLinkMode === 'existing' && !modalLinkedCustomerId) {
      setFeedback({
        type: 'error',
        text: 'Pilih data pelanggan POS cabang yang akan ditautkan terlebih dahulu.',
      });
      return;
    }

    setIsSubmittingModal(true);
    setFeedback(null);
    try {
      const token = await getAccessToken();
      if (!token) return;

      const selectedExistingCandidate =
        modalLinkMode === 'existing'
          ? branchCandidates.find((c) => c.id === modalLinkedCustomerId) ||
            (modalAccount.linkedCustomer?.id === modalLinkedCustomerId
              ? modalAccount.linkedCustomer
              : null) ||
            modalAccount.offlineCandidates.find((c) => c.id === modalLinkedCustomerId) ||
            null
          : null;
      const effectiveLevelToSubmit =
        modalLinkMode === 'existing' && selectedExistingCandidate
          ? selectedExistingCandidate.level
          : modalLevel;

      if (modalMode === 'approve') {
        const res = await fetch(
          `/api/tenant/online-store/customers/${encodeURIComponent(modalAccount.id)}/approve`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              approvedLevel: effectiveLevelToSubmit,
              linkMode: modalLinkMode,
              linkedCustomerId: modalLinkMode === 'existing' ? modalLinkedCustomerId : null,
              syncLevelToPosCustomer: false,
              adminNote: modalAdminNote,
            }),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          setFeedback({
            type: 'error',
            text: data?.error || 'Gagal menyetujui akun pelanggan.',
          });
          return;
        }

        const delivery = data.delivery as OnlineStoreTempPasswordDelivery | undefined;
        const resolvedLevel = delivery?.approvedLevel || effectiveLevelToSubmit;

        setModalMode(null);
        setModalAccount(null);
        if (delivery) {
          if (onTempPasswordIssued) {
            onTempPasswordIssued(delivery);
          } else {
            setTempDelivery(delivery);
            setCopiedDelivery(null);
          }
        }
        setFeedback({
          type: 'success',
          text: `Akun ${modalAccount.displayName} disetujui (Level: ${resolvedLevel}). Salin info login dan kirim ke WhatsApp pelanggan.`,
        });
        if (data.createdCustomer && onPosCustomerCreated) {
          onPosCustomerCreated(data.createdCustomer as OnlineStoreOfflineCustomerCandidate);
        }
        invalidateCustomersCache();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event('nalamedia:online-store-customers-changed'));
        }
        await loadAccounts(true);
      } else {
        const res = await fetch(
          `/api/tenant/online-store/customers/${encodeURIComponent(modalAccount.id)}`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              action: 'update_link_level',
              approvedLevel: effectiveLevelToSubmit,
              linkedCustomerId: modalLinkMode === 'existing' ? modalLinkedCustomerId : null,
              syncLevelToPosCustomer: false,
              adminNote: modalAdminNote,
            }),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          setFeedback({
            type: 'error',
            text: data?.error || 'Gagal memperbarui level & tautan pelanggan.',
          });
          return;
        }
        setModalMode(null);
        setModalAccount(null);
        setFeedback({
          type: 'success',
          text: `Pengaturan level & tautan POS untuk ${modalAccount.displayName} berhasil diperbarui.`,
        });
        invalidateCustomersCache();
        await loadAccounts(true);
      }
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan perubahan akun pelanggan.',
      });
    } finally {
      setIsSubmittingModal(false);
    }
  };

  const handleResetPassword = async (acc: OnlineStoreCustomerAccountAdminItem) => {
    if (isDemoMode) return;
    setBusyAccountId(acc.id);
    setFeedback(null);
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch(
        `/api/tenant/online-store/customers/${encodeURIComponent(acc.id)}/reset-password`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setFeedback({
          type: 'error',
          text: data?.error || 'Gagal mereset Nomor ID member.',
        });
        return;
      }
      if (data.delivery) {
        const delivery = data.delivery as OnlineStoreTempPasswordDelivery;
        if (onTempPasswordIssued) {
          onTempPasswordIssued(delivery);
        } else {
          setTempDelivery(delivery);
          setCopiedDelivery(null);
        }
      }
      setFeedback({
        type: 'success',
        text: `Nomor ID baru untuk ${acc.displayName} telah dibuat. Semua sesi login lama dicabut.`,
      });
      invalidateCustomersCache();
      await loadAccounts(true);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mereset Nomor ID member.',
      });
    } finally {
      setBusyAccountId(null);
    }
  };

  const handleQuickAccountAction = async (
    acc: OnlineStoreCustomerAccountAdminItem,
    action: 'reject' | 'suspend' | 'reactivate' | 'unlock',
    reason?: string
  ) => {
    if (isDemoMode) return;
    setBusyAccountId(acc.id);
    setFeedback(null);
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch(
        `/api/tenant/online-store/customers/${encodeURIComponent(acc.id)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            action,
            ...(reason !== undefined ? { rejectionReason: reason } : {}),
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setFeedback({
          type: 'error',
          text: data?.error || 'Gagal memperbarui status akun pelanggan.',
        });
        return;
      }
      setRejectAccount(null);
      setRejectReason('');
      setFeedback({
        type: 'success',
        text:
          action === 'reject'
            ? `Pengajuan akun ${acc.displayName} ditolak.`
            : action === 'suspend'
              ? `Akun ${acc.displayName} dinonaktifkan dan sesi login dicabut.`
              : action === 'unlock'
                ? `Kunci login sementara untuk ${acc.displayName} telah dibuka.`
                : `Akun ${acc.displayName} diaktifkan kembali.`,
      });
      invalidateCustomersCache();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('nalamedia:online-store-customers-changed'));
      }
      await loadAccounts(true);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memperbarui status akun.',
      });
    } finally {
      setBusyAccountId(null);
    }
  };

  const handleCopyText = async (text: string, kind: 'message' | 'password') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedDelivery(kind);
      window.setTimeout(() => setCopiedDelivery(null), 2500);
    } catch {
      setFeedback({
        type: 'error',
        text: 'Browser memblokir salin otomatis. Silakan blok lalu salin teks secara manual.',
      });
    }
  };

  if (isDemoMode) {
    return (
      <div className="bg-white border border-gray-200 rounded-2xl p-6 text-xs text-gray-600">
        Verifikasi Akun Pelanggan Online Store tidak aktif di Mode Demo.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {hasLoadedOnce && schemaNotReady && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <strong>Migrasi Database Diperlukan:</strong> Jalankan file{' '}
          <code className="font-mono bg-white px-1.5 py-0.5 rounded border border-amber-200">
            supabase_stage3_31_online_store_customer_accounts.sql
          </code>{' '}
          di Supabase SQL Editor untuk mengaktifkan akun &amp; verifikasi pelanggan Online Store.
        </div>
      )}

      {hasLoadedOnce && !schemaNotReady && !customerAccountsEnabled && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-3">
          <div>
            <strong className="text-slate-900">Mode Khusus Member (Nomor ID) masih nonaktif.</strong>{' '}
            Aktifkan di Pengaturan Toko agar etalase publik tampil read-only dan pemesanan hanya
            untuk member terdaftar dengan harga sesuai level POS.
          </div>
          {isTenantOwner && (
            <button
              type="button"
              onClick={onOpenOnlineStoreSettings}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 shrink-0"
            >
              Aktifkan di Pengaturan Toko
            </button>
          )}
        </div>
      )}

      {hasLoadedOnce && !schemaNotReady && customerAccountsEnabled && !canManage && (
        <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-900">
          Mode Lihat Saja: Akun Anda belum memiliki izin pengelolaan member Online Store.
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : feedback.type === 'info'
                ? 'border-sky-200 bg-sky-50 text-sky-900'
                : 'border-rose-200 bg-rose-50 text-rose-700'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-bold opacity-70 hover:opacity-100 shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Generator Nomor ID Member langsung dari Data Pelanggan POS Cabang */}
      {hasLoadedOnce && !schemaNotReady && canManage && (
        <div className="bg-white border border-indigo-200 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-gray-900">
                Generator Nomor ID Member (dari Pelanggan POS)
              </h3>
              <p className="text-[11px] text-gray-500">
                Cari pelanggan POS cabang lalu terbitkan Nomor ID 12 digit &amp; unduh kartu PNG/PDF (tampil 1 kali di modal; Nomor ID lama diganti jika diterbitkan ulang).
              </p>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSearchPosForGenerator();
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <input
              type="text"
              value={posGenQuery}
              onChange={(e) => setPosGenQuery(e.target.value)}
              placeholder="Cari nama atau nomor WhatsApp pelanggan POS cabang..."
              className="flex-1 min-w-[220px] rounded-lg border border-gray-300 px-3 py-2 text-xs focus:border-indigo-500 focus:ring-indigo-500"
            />
            <button
              type="submit"
              disabled={isSearchingPosGen}
              className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 disabled:opacity-50"
            >
              {isSearchingPosGen ? 'Mencari...' : 'Cari Pelanggan POS'}
            </button>
          </form>

          {hasSearchedPosGen && (
            <div className="space-y-2">
              {posGenCandidates.length === 0 ? (
                <p className="text-xs text-gray-500 py-3 text-center rounded-xl border border-dashed border-gray-200 bg-gray-50">
                  Pelanggan POS tidak ditemukan pada cabang ini. Pastikan pelanggan sudah tercatat
                  di menu Data Master → Pelanggan.
                </p>
              ) : (
                <div className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-gray-50/50 overflow-hidden max-h-64 overflow-y-auto">
                  {posGenCandidates.map((cand) => {
                    const isIssuing = issuingPosCustomerId === cand.id;
                    const alreadyMember = Boolean(cand.existingAccountId);
                    return (
                      <div
                        key={cand.id}
                        className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-white"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-bold text-gray-900 truncate">
                              {cand.name}
                            </span>
                            <span className="font-mono text-[11px] text-gray-600">
                              {cand.contact || 'Tanpa nomor'}
                            </span>
                            <span
                              title={`Level POS: ${cand.level}`}
                              className="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-[10px] font-bold text-indigo-800"
                            >
                              {formatOnlineStoreTierWithPosLevel(cand.level)}
                            </span>
                            {alreadyMember && (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  cand.existingAccountStatus === 'active'
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-gray-100 text-gray-600 border border-gray-200'
                                }`}
                              >
                                {cand.existingAccountStatus === 'active'
                                  ? 'Sudah Member Aktif'
                                  : `Akun: ${cand.existingAccountStatus}`}
                              </span>
                            )}
                          </div>
                          {cand.joinDate && (
                            <p className="text-[10px] text-gray-400 mt-0.5">
                              Bergabung: {cand.joinDate}
                            </p>
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={isIssuing || !cand.contact}
                          onClick={() => void handleIssueMemberIdFromPos(cand)}
                          title={
                            alreadyMember
                              ? 'Nomor ID lama diganti; langsung buka kartu 2 sisi & unduh PNG/PDF'
                              : 'Terbitkan Nomor ID 12 digit lalu unduh kartu PNG/PDF'
                          }
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold shrink-0 disabled:opacity-40 ${
                            alreadyMember
                              ? 'border border-indigo-300 bg-indigo-50 text-indigo-800 hover:bg-indigo-100'
                              : 'bg-emerald-600 text-white hover:bg-emerald-700'
                          }`}
                        >
                          {isIssuing
                            ? 'Memproses...'
                            : alreadyMember
                              ? 'Terbitkan Ulang & Cetak'
                              : 'Buat ID & Cetak Kartu'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="bg-white border border-gray-200 rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'active', label: 'Member Aktif', count: counts.active, highlight: false },
                { key: 'suspended', label: 'Nonaktif', count: counts.suspended, highlight: false },
                ...(counts.pending > 0 || statusFilter === 'pending'
                  ? [
                      {
                        key: 'pending' as const,
                        label: 'Antrean Lama',
                        count: counts.pending,
                        highlight: counts.pending > 0,
                      },
                    ]
                  : []),
                ...(counts.rejected > 0 || statusFilter === 'rejected'
                  ? [
                      {
                        key: 'rejected' as const,
                        label: 'Ditolak',
                        count: counts.rejected,
                        highlight: false,
                      },
                    ]
                  : []),
                { key: 'all', label: 'Semua', count: counts.total, highlight: false },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 ${
                  statusFilter === tab.key
                    ? 'bg-gray-900 text-white border-gray-900'
                    : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums ${
                    statusFilter === tab.key
                      ? 'bg-white/20 text-white'
                      : tab.highlight
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-gray-100 text-gray-600'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari nama atau nomor 628..."
              className="flex-1 sm:w-64 rounded-lg border border-gray-300 px-3 py-1.5 text-xs focus:border-indigo-500 focus:ring-indigo-500"
            />
            <button
              type="button"
              disabled={isLoading || isRefreshing}
              onClick={() => void loadAccounts(true)}
              className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              {isRefreshing ? '...' : 'Segarkan'}
            </button>
          </div>
        </div>

        {/* Account List */}
        {isLoading ? (
          <div className="py-10 text-center text-xs text-gray-500">
            Memuat daftar member Online Store...
          </div>
        ) : accounts.length === 0 ? (
          <div className="py-10 text-center space-y-1">
            <p className="text-sm font-semibold text-gray-700">
              Belum ada member Online Store pada filter ini.
            </p>
            <p className="text-xs text-gray-500">
              Gunakan <strong>Generator Nomor ID Member</strong> di atas untuk menerbitkan Nomor ID
              langsung dari data pelanggan POS cabang.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {accounts.map((acc) => {
              const stMeta = STATUS_META[acc.status];
              const isBusy = busyAccountId === acc.id;
              const hasOfflineDuplicates = acc.offlineCandidates.length > 0;
              const isLocked = Boolean(acc.lockedUntil && Date.parse(acc.lockedUntil) > Date.now());

              return (
                <div
                  key={acc.id}
                  className={`rounded-xl border p-4 space-y-3 ${
                    isLocked
                      ? 'border-rose-200 bg-rose-50/20'
                      : acc.status === 'pending'
                        ? 'border-amber-200 bg-amber-50/20'
                        : 'border-gray-200 bg-gray-50/40'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-extrabold text-gray-900">
                          {acc.displayName}
                        </span>
                        <span className="font-mono text-xs font-semibold text-gray-700 bg-white border border-gray-200 px-2 py-0.5 rounded-md">
                          {acc.phoneNormalized}
                        </span>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${stMeta.className}`}
                        >
                          {stMeta.label}
                        </span>
                        <span
                          title={`Level POS: ${acc.linkedCustomer?.level || acc.approvedLevel}`}
                          className="text-[11px] font-semibold px-2 py-0.5 rounded-md border bg-indigo-50 text-indigo-800 border-indigo-200"
                        >
                          {formatOnlineStoreTierWithPosLevel(acc.linkedCustomer?.level || acc.approvedLevel)}
                        </span>
                        {isLocked && (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md border bg-rose-100 text-rose-800 border-rose-300 tabular-nums">
                            Terkunci (30 menit) · {acc.failedLoginCount}× salah
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-gray-500">
                        Dibuat: {formatDateTimeId(acc.createdAt)}
                        {acc.reviewedAt
                          ? ` · Diproses: ${acc.reviewedByEmail || 'Admin'} (${formatDateTimeId(
                              acc.reviewedAt
                            )})`
                          : ''}
                        {acc.lastLoginAt ? ` · Login terakhir: ${formatDateTimeId(acc.lastLoginAt)}` : ''}
                      </p>
                    </div>

                    {canManage && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isLocked && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleQuickAccountAction(acc, 'unlock')}
                            className="px-2.5 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 disabled:opacity-50"
                          >
                            Buka Kunci
                          </button>
                        )}
                        {(acc.status === 'pending' || acc.status === 'rejected') && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => openApproveOrEditModal(acc, 'approve')}
                            title="Setujui akun, terbitkan Nomor ID 12 digit, lalu unduh kartu PNG/PDF"
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50"
                          >
                            Setujui &amp; Cetak Kartu
                          </button>
                        )}
                        {acc.status === 'pending' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setRejectAccount(acc);
                              setRejectReason('');
                            }}
                            className="px-3 py-1.5 rounded-lg border border-rose-300 bg-white text-rose-700 text-xs font-semibold hover:bg-rose-50 disabled:opacity-50"
                          >
                            Tolak
                          </button>
                        )}
                        {acc.status === 'active' && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => openApproveOrEditModal(acc, 'edit')}
                              className="px-2.5 py-1.5 rounded-lg border border-gray-300 bg-white text-gray-700 text-xs font-semibold hover:bg-gray-50 disabled:opacity-50"
                            >
                              Tautan POS
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleResetPassword(acc)}
                              title="Mengganti Nomor ID lama dengan yang baru lalu membuka modal unduh kartu PNG/PDF"
                              className="px-2.5 py-1.5 rounded-lg border border-indigo-300 bg-indigo-50 text-indigo-800 text-xs font-semibold hover:bg-indigo-100 disabled:opacity-50"
                            >
                              {isBusy ? 'Memproses...' : 'Reset & Cetak Kartu'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleQuickAccountAction(acc, 'suspend')}
                              className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-white text-rose-700 text-xs font-semibold hover:bg-rose-50 disabled:opacity-50"
                            >
                              Nonaktifkan
                            </button>
                          </>
                        )}
                        {acc.status === 'suspended' && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleQuickAccountAction(acc, 'reactivate')}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50"
                            >
                              Aktifkan Kembali
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => openApproveOrEditModal(acc, 'edit')}
                              className="px-2.5 py-1.5 rounded-lg border border-gray-300 bg-white text-gray-700 text-xs font-semibold hover:bg-gray-50 disabled:opacity-50"
                            >
                              Tautan POS
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Audit Duplikat Offline Cabang */}
                  <div className="rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-xs">
                    {acc.linkedCustomer ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-emerald-800">
                        <span>
                          <strong>Tertaut ke Pelanggan POS:</strong> {acc.linkedCustomer.name} (
                          {acc.linkedCustomer.contact || '-'}) · Level POS:{' '}
                          <strong>{acc.linkedCustomer.level}</strong>
                        </span>
                        {acc.linkedCustomer.level !== acc.approvedLevel && (
                          <span className="text-[11px] font-semibold text-amber-700">
                            Catatan: harga efektif mengikuti level POS ({acc.linkedCustomer.level})
                          </span>
                        )}
                      </div>
                    ) : hasOfflineDuplicates ? (
                      <div className="space-y-1 text-amber-900">
                        <p className="font-bold">
                          Audit Duplikat Offline: Nomor ini sudah terdaftar di pelanggan POS cabang
                          ({acc.offlineCandidates.length} cocok)
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {acc.offlineCandidates.map((cand) => (
                            <span
                              key={cand.id}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-[11px]"
                            >
                              <strong>{cand.name}</strong> ({cand.contact}) · Level POS:{' '}
                              <strong>{cand.level}</strong>
                            </span>
                          ))}
                        </div>
                        <p className="text-[11px] text-amber-800">
                          Gunakan opsi <strong>Tautkan ke pelanggan POS lama</strong> saat menyetujui
                          agar tidak terjadi duplikat data pelanggan.
                        </p>
                      </div>
                    ) : (
                      <span className="text-gray-600">
                        Audit Duplikat Offline: Belum ada nomor yang sama di data pelanggan POS
                        cabang.
                      </span>
                    )}
                  </div>

                  {(acc.adminNote || acc.rejectionReason) && (
                    <div className="text-[11px] text-gray-600 space-y-0.5">
                      {acc.rejectionReason && (
                        <p className="text-rose-700">
                          <strong>Alasan ditolak:</strong> {acc.rejectionReason}
                        </p>
                      )}
                      {acc.adminNote && (
                        <p>
                          <strong>Catatan admin:</strong> {acc.adminNote}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal Approve / Edit Level & Tautan POS */}
      {modalMode && modalAccount && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-gray-900">
                  {modalMode === 'approve'
                    ? 'Setujui Akun & Buat Nomor ID'
                    : 'Ubah Tautan POS Member'}
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  {modalAccount.displayName} ·{' '}
                  <span className="font-mono">{modalAccount.phoneNormalized}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModalMode(null);
                  setModalAccount(null);
                }}
                className="text-xs font-bold text-gray-500 hover:text-gray-800"
              >
                Tutup
              </button>
            </div>

            <form onSubmit={handleSubmitModal} className="space-y-4">
              {/* Level Harga Resmi POS (Terkunci mengikuti POS bila tertaut pelanggan lama) */}
              {(() => {
                const selectedPosCustomer =
                  modalLinkMode === 'existing'
                    ? branchCandidates.find((c) => c.id === modalLinkedCustomerId) ||
                      (modalAccount.linkedCustomer?.id === modalLinkedCustomerId
                        ? modalAccount.linkedCustomer
                        : null) ||
                      modalAccount.offlineCandidates.find((c) => c.id === modalLinkedCustomerId) ||
                      null
                    : null;

                if (modalLinkMode === 'existing') {
                  return (
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-indigo-950">
                          Level Harga Resmi POS (Terkunci)
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-white border border-indigo-200 text-xs font-extrabold text-indigo-900">
                          {selectedPosCustomer ? selectedPosCustomer.level : 'Pilih pelanggan POS'}
                        </span>
                      </div>
                      <p className="text-[11px] text-indigo-900/80">
                        Mengikuti level data master POS cabang. Untuk mengubah level pelanggan lama,
                        ubah melalui menu <strong>Data Master → Pelanggan</strong>.
                      </p>
                    </div>
                  );
                }

                return (
                  <div>
                    <label className="block text-xs font-bold text-gray-800 mb-1.5">
                      Level Harga Resmi POS
                    </label>
                    <select
                      value={modalLevel}
                      onChange={(e) => setModalLevel(e.target.value as OnlineStoreCustomerPriceLevel)}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs font-semibold focus:border-indigo-500 focus:ring-indigo-500"
                    >
                      {ONLINE_STORE_CUSTOMER_PRICE_LEVELS.map((lvl) => (
                        <option key={lvl} value={lvl}>
                          {lvl}
                        </option>
                      ))}
                    </select>
                    <p className="text-[11px] text-gray-500 mt-1">
                      Harga etalase pembeli akan dihitung otomatis di server sesuai level yang dipilih.
                    </p>
                  </div>
                );
              })()}

              {/* Tautan ke Pelanggan POS Cabang */}
              <div className="space-y-2 border-t border-gray-100 pt-3">
                <p className="text-xs font-bold text-gray-800">Tautan Data Pelanggan POS Cabang</p>
                <div className="space-y-1.5">
                  <label className="flex items-center gap-2 text-xs text-gray-700">
                    <input
                      type="radio"
                      name="linkMode"
                      checked={modalLinkMode === 'existing'}
                      onChange={() => {
                        setModalLinkMode('existing');
                        if (branchCandidates.length === 0) {
                          void searchBranchCustomers(modalAccount.displayName);
                        }
                      }}
                    />
                    <span>
                      Tautkan ke pelanggan POS lama
                      {modalAccount.offlineCandidates.length > 0 && (
                        <strong className="text-amber-700"> (Disarankan — nomor ditemukan)</strong>
                      )}
                    </span>
                  </label>

                  {modalMode === 'approve' && (
                    <label
                      className={`flex items-center gap-2 text-xs ${
                        modalAccount.offlineCandidates.length > 0
                          ? 'text-gray-400 cursor-not-allowed'
                          : 'text-gray-700'
                      }`}
                    >
                      <input
                        type="radio"
                        name="linkMode"
                        disabled={modalAccount.offlineCandidates.length > 0}
                        checked={modalLinkMode === 'create_new'}
                        onChange={() => setModalLinkMode('create_new')}
                      />
                      <span>
                        Buat pelanggan baru di POS cabang
                        {modalAccount.offlineCandidates.length > 0
                          ? ' (Nonaktif: nomor sudah terdaftar offline)'
                          : ''}
                      </span>
                    </label>
                  )}

                  <label className="flex items-center gap-2 text-xs text-gray-700">
                    <input
                      type="radio"
                      name="linkMode"
                      checked={modalLinkMode === 'none'}
                      onChange={() => setModalLinkMode('none')}
                    />
                    <span>Tanpa tautkan ke tabel pelanggan POS</span>
                  </label>
                </div>

                {modalLinkMode === 'existing' && (
                  <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 space-y-2">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={branchSearchQuery}
                        onChange={(e) => setBranchSearchQuery(e.target.value)}
                        placeholder="Cari nama atau nomor pelanggan cabang..."
                        className="flex-1 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={isSearchingBranch}
                        onClick={() => void searchBranchCustomers(branchSearchQuery)}
                        className="px-3 py-1.5 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800 disabled:opacity-50"
                      >
                        {isSearchingBranch ? '...' : 'Cari'}
                      </button>
                    </div>
                    <div className="max-h-40 overflow-y-auto space-y-1">
                      {branchCandidates.length === 0 ? (
                        <p className="text-[11px] text-gray-500 py-2 text-center">
                          Ketik nama/nomor lalu klik Cari untuk memilih pelanggan POS.
                        </p>
                      ) : (
                        branchCandidates.map((cand) => (
                          <label
                            key={cand.id}
                            className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer ${
                              modalLinkedCustomerId === cand.id
                                ? 'border-indigo-400 bg-indigo-50 text-indigo-900'
                                : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <input
                                type="radio"
                                name="linkedCustomer"
                                checked={modalLinkedCustomerId === cand.id}
                                onChange={() => {
                                  setModalLinkedCustomerId(cand.id);
                                  setModalLevel(cand.level);
                                }}
                              />
                              <span className="truncate font-semibold">{cand.name}</span>
                              <span className="text-[11px] text-gray-500 font-mono">
                                {cand.contact}
                              </span>
                            </span>
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-gray-100 text-gray-700 shrink-0">
                              {cand.level}
                            </span>
                          </label>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Catatan Internal Admin (Opsional)
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={modalAdminNote}
                  onChange={(e) => setModalAdminNote(e.target.value)}
                  placeholder="Contoh: Reseller tetap cabang pusat"
                  className="w-full rounded-lg border border-gray-300 px-3 py-1.5 text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => {
                    setModalMode(null);
                    setModalAccount(null);
                  }}
                  className="px-3.5 py-2 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingModal}
                  className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50"
                >
                  {isSubmittingModal
                    ? 'Memproses...'
                    : modalMode === 'approve'
                      ? 'Setujui & Buat Nomor ID'
                      : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Tolak Pengajuan */}
      {rejectAccount && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-xl w-full max-w-md p-5 space-y-4">
            <div>
              <h3 className="text-base font-extrabold text-gray-900">Tolak Pengajuan Akun</h3>
              <p className="text-xs text-gray-500 mt-0.5">
                {rejectAccount.displayName} ({rejectAccount.phoneNormalized})
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Alasan Penolakan (Catatan Internal, Opsional)
              </label>
              <input
                type="text"
                maxLength={200}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Contoh: Nomor belum terverifikasi / bukan mitra terdaftar"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setRejectAccount(null);
                  setRejectReason('');
                }}
                className="px-3.5 py-2 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={busyAccountId === rejectAccount.id}
                onClick={() => void handleQuickAccountAction(rejectAccount, 'reject', rejectReason)}
                className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 disabled:opacity-50"
              >
                Konfirmasi Tolak
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Info Nomor ID Member + Kartu Member Digital (Sekali Tampil + Ekspor PNG/PDF) */}
      {tempDelivery && (() => {
        const rawMemberId = tempDelivery.memberId || tempDelivery.tempPassword;
        const formattedCardId = formatOnlineStoreMemberId(rawMemberId, ' • ') || rawMemberId;
        const issuedDateLabel = new Date().toLocaleDateString('id-ID', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
        });
        return (
          <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3 sm:p-4">
            <div className="bg-white rounded-2xl border border-gray-200 shadow-xl w-full max-w-2xl max-h-[92vh] overflow-y-auto p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-extrabold text-emerald-900">
                    Kartu &amp; Nomor ID Member Siap Dikirim
                  </h3>
                  <p className="text-xs text-gray-600 mt-0.5">
                    {tempDelivery.displayName} ·{' '}
                    <strong title={`Level POS: ${tempDelivery.approvedLevel}`}>
                      {formatOnlineStoreTierWithPosLevel(tempDelivery.approvedLevel)}
                    </strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTempDelivery(null)}
                  className="text-xs font-bold text-gray-500 hover:text-gray-800"
                >
                  Tutup
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                <MemberCardView
                  tenantOrStoreName={fallbackCardMeta?.storeDisplayName || ''}
                  branchName={fallbackCardMeta?.branchName || ''}
                  logoUrl={fallbackCardMeta?.logoUrl || ''}
                  memberName={tempDelivery.displayName}
                  memberPhone={tempDelivery.phoneNormalized}
                  posLevel={tempDelivery.approvedLevel}
                  memberIdDisplay={formattedCardId}
                  joinedDateLabel={issuedDateLabel}
                  statusLabel="Aktif"
                  cardConfig={fallbackCardConfig}
                  storeSlug={fallbackCardMeta?.slug || ''}
                  whatsappNumber={fallbackCardMeta?.whatsappNumber || ''}
                  pickupAddress={fallbackCardMeta?.pickupAddress || ''}
                  openHours={fallbackCardMeta?.openHours || ''}
                  showPosLevelHint={true}
                  enableExport={true}
                  exportFilePrefix={`${fallbackCardMeta?.storeDisplayName || 'member'}-${tempDelivery.displayName}`}
                />
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold text-amber-800">
                    Nomor ID Member (12 Digit · Hanya Tampil 1 Kali):
                  </p>
                  <p className="font-mono text-xl font-extrabold tracking-wider text-gray-900 mt-0.5 select-all tabular-nums">
                    {formatOnlineStoreMemberId(rawMemberId, ' ') || rawMemberId}
                  </p>
                  <p className="text-[11px] text-amber-800 mt-0.5">
                    {tempDelivery.expiresAt
                      ? `Berlaku s/d ${formatDateTimeId(tempDelivery.expiresAt)}`
                      : 'Berlaku permanen hingga direset oleh Admin.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopyText(
                      formatOnlineStoreMemberId(rawMemberId, ' ') || rawMemberId,
                      'password'
                    )
                  }
                  className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white text-xs font-bold text-amber-900 hover:bg-amber-100"
                >
                  {copiedDelivery === 'password' ? 'Nomor ID Tersalin!' : 'Salin Nomor ID'}
                </button>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-bold text-gray-800">Template Pesan WhatsApp:</p>
                <pre className="whitespace-pre-wrap rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-800 font-sans leading-relaxed max-h-48 overflow-y-auto">
                  {tempDelivery.whatsappMessageText}
                </pre>
                <p className="text-[11px] text-gray-500">
                  Demi keamanan, tombol Buka WA tidak menaruh Nomor ID di URL. Klik{' '}
                  <strong>Salin Info</strong> lalu tempelkan langsung di chat pelanggan.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => void handleCopyText(tempDelivery.whatsappMessageText, 'message')}
                  className="px-3.5 py-2 rounded-lg bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700"
                >
                  {copiedDelivery === 'message' ? 'Info WA Tersalin!' : 'Salin Info'}
                </button>
                <a
                  href={tempDelivery.whatsappDirectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700"
                >
                  Buka WA ({tempDelivery.phoneNormalized})
                </a>
                <button
                  type="button"
                  onClick={() => setTempDelivery(null)}
                  className="px-3.5 py-2 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Selesai
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default OnlineStoreCustomerVerificationPanel;
