import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isSupabaseConfigured, supabase as prodSupabase } from '../supabaseClient';
import type { BranchItem, Profile } from '../types';
import {
  BRANCH_CHAT_SETTINGS_EVENT,
  BRANCH_CHAT_SETTINGS_KEY,
  canAccessChatRoom,
  canDeleteBranchChatMessage,
  canPinBranchChatMessage,
  DEFAULT_BRANCH_CHAT_SETTINGS,
  fetchBranchChatSettings,
  fetchTodayBranchChats,
  formatChatTimeWib,
  formatUtcDayWibHint,
  getAllowedChatRoomsForUser,
  getCurrentUtcDateYmd,
  loadLastReadTimestamp,
  loadSavedActiveChatRoom,
  mapDbRowToBranchChatMessage,
  normalizeBranchChatSettings,
  normalizeChatRoomTag,
  runLazyExpiredChatCleanup,
  saveActiveChatRoomPreference,
  saveLastReadTimestamp,
  sendBranchChatMessage,
  softDeleteBranchChatMessage,
  toggleBranchChatPin,
  type BranchChatSettings,
  type BranchDailyChatMessage,
  type ChatDivisionTarget,
} from '../src/utils/branchTeamChat';
import {
  ArrowPathIcon,
  ChatBubbleLeftRightIcon,
  PaperAirplaneIcon,
  PinIcon,
  SparklesIcon,
  TrashIcon,
} from './Icons';
import {
  BRANCH_CHAT_AI_CONFIG_EVENT,
  TENANT_AI_SETTINGS_EVENT,
  applyTenantAiDefaultsToClientBranchSettings,
  buildDefaultBranchChatAiSettings,
  buildLockedAccessFallback,
  fetchBranchChatAiConfig,
  getCachedTenantAiSettings,
  hasAiBotMention,
  requestBranchChatAiReply,
  triggerBranchChatScheduleTick,
  type BranchChatAiSettings,
  type EffectiveAiAccessStatus,
} from '../src/utils/branchChatAi';
import {
  deriveTenantAiLabels,
  normalizeTenantAiSettings,
  type TenantAiSettings,
} from '../shared/tenantAiTypes';

interface BranchTeamChatDrawerProps {
  currentUser: Profile;
  activeBranch?: BranchItem | null;
  isTenantOwner?: boolean;
  isDemoMode?: boolean;
  isTenantSuspended?: boolean;
  plan?: string | null;
}

interface IncomingToast {
  id: string;
  senderName: string;
  senderRole: string;
  roomTag: string;
  preview: string;
}

const NEAR_BOTTOM_THRESHOLD_PX = 64;

const getRoleBadgeClasses = (role: string): string => {
  const normalized = role.toLowerCase();
  if (normalized === 'ai bot') return 'bg-violet-600 text-white';
  if (normalized === 'pengingat') return 'bg-sky-600 text-white';
  if (normalized === 'owner') return 'bg-pink-600 text-white';
  if (normalized === 'admin') return 'bg-indigo-100 text-indigo-700';
  if (normalized === 'produksi') return 'bg-amber-100 text-amber-800';
  if (normalized === 'office') return 'bg-sky-100 text-sky-700';
  return 'bg-gray-100 text-gray-700';
};

const getTargetChipClasses = (target: string): string => {
  const normalized = target.toLowerCase();
  if (normalized === 'semua') return 'bg-pink-50 text-pink-700 border-pink-200';
  if (normalized === 'admin') return 'bg-indigo-50 text-indigo-700 border-indigo-200';
  if (normalized === 'kasir') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (normalized === 'office') return 'bg-sky-50 text-sky-700 border-sky-200';
  if (normalized === 'produksi') return 'bg-amber-50 text-amber-800 border-amber-200';
  return 'bg-gray-50 text-gray-700 border-gray-200';
};

const BranchTeamChatDrawer: React.FC<BranchTeamChatDrawerProps> = ({
  currentUser,
  activeBranch = null,
  isTenantOwner = false,
  isDemoMode = false,
  isTenantSuspended = false,
  plan = null,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [utcYmd, setUtcYmd] = useState<string>(() => getCurrentUtcDateYmd());
  const [messages, setMessages] = useState<BranchDailyChatMessage[]>([]);
  const [chatSettings, setChatSettings] = useState<BranchChatSettings>(
    DEFAULT_BRANCH_CHAT_SETTINGS
  );
  const [tenantAiSettings, setTenantAiSettings] = useState<TenantAiSettings>(() =>
    getCachedTenantAiSettings(isDemoMode)
  );
  const [aiSettings, setAiSettings] = useState<BranchChatAiSettings>(() =>
    applyTenantAiDefaultsToClientBranchSettings(
      buildDefaultBranchChatAiSettings(),
      getCachedTenantAiSettings(isDemoMode)
    )
  );
  const [aiAccess, setAiAccess] = useState<EffectiveAiAccessStatus>(() =>
    buildLockedAccessFallback()
  );
  const tenantAiLabels = useMemo(
    () => deriveTenantAiLabels(tenantAiSettings.baseName),
    [tenantAiSettings.baseName]
  );
  const [isAiThinking, setIsAiThinking] = useState(false);
  const [aiInlineNotice, setAiInlineNotice] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [busyMessageId, setBusyMessageId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [schemaNotReady, setSchemaNotReady] = useState(false);
  const allowedRooms = useMemo<ChatDivisionTarget[]>(
    () => getAllowedChatRoomsForUser(currentUser, isTenantOwner),
    [currentUser, isTenantOwner]
  );
  const [activeRoom, setActiveRoom] = useState<ChatDivisionTarget>(() =>
    loadSavedActiveChatRoom(getAllowedChatRoomsForUser(currentUser, isTenantOwner))
  );
  const [draftMessage, setDraftMessage] = useState('');
  const [isPinnedExpanded, setIsPinnedExpanded] = useState(true);
  const [lastReadMs, setLastReadMs] = useState<number>(0);
  const [toast, setToast] = useState<IncomingToast | null>(null);
  const [hasUnseenBelow, setHasUnseenBelow] = useState(false);
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 768px)').matches
      : true
  );

  const isOpenRef = useRef(isOpen);
  const utcYmdRef = useRef(utcYmd);
  const chatSettingsRef = useRef(chatSettings);
  const messagesRef = useRef(messages);
  const allowedRoomsRef = useRef<ChatDivisionTarget[]>(allowedRooms);
  const activeRoomRef = useRef<ChatDivisionTarget>(activeRoom);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const bottomAnchorRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef<boolean>(true);
  const pendingScrollBehaviorRef = useRef<ScrollBehavior | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  const aiRequestSeqRef = useRef<number>(0);

  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);

  useEffect(() => {
    utcYmdRef.current = utcYmd;
  }, [utcYmd]);

  useEffect(() => {
    chatSettingsRef.current = chatSettings;
  }, [chatSettings]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    allowedRoomsRef.current = allowedRooms;
    if (!allowedRooms.includes(activeRoomRef.current)) {
      const fallbackRoom = loadSavedActiveChatRoom(allowedRooms);
      setActiveRoom(fallbackRoom);
      saveActiveChatRoomPreference(fallbackRoom);
    }
  }, [allowedRooms]);

  useEffect(() => {
    activeRoomRef.current = activeRoom;
  }, [activeRoom]);

  // Track viewport breakpoint so only ONE panelBody instance (Desktop OR Mobile) is mounted in DOM
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(min-width: 768px)');
    const handleChange = (event: MediaQueryListEvent) => {
      setIsDesktop(event.matches);
    };
    setIsDesktop(mql.matches);
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handleChange);
      return () => mql.removeEventListener('change', handleChange);
    }
    mql.addListener(handleChange);
    return () => mql.removeListener(handleChange);
  }, []);

  const effectiveTenantId = isDemoMode ? 'demo-tenant' : currentUser.tenantId || '';
  const effectiveBranchId = isDemoMode
    ? 'demo-branch'
    : activeBranch?.id || currentUser.branchId || '';
  const branchDisplayName = isDemoMode
    ? 'Cabang Demo'
    : activeBranch?.name || 'Cabang Aktif';

  const canUseChat = Boolean(effectiveTenantId && effectiveBranchId);
  const isReadOnly = !isDemoMode && isTenantSuspended;

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    const performScroll = () => {
      const container = scrollContainerRef.current;
      if (container) {
        if (behavior === 'auto') {
          container.scrollTop = container.scrollHeight;
        } else {
          container.scrollTo({ top: container.scrollHeight, behavior });
        }
      }
      if (behavior === 'smooth' && bottomAnchorRef.current) {
        bottomAnchorRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }
      isNearBottomRef.current = true;
      setHasUnseenBelow(false);
    };

    if (behavior === 'auto') {
      performScroll();
    }
    window.requestAnimationFrame(() => {
      performScroll();
    });
  }, []);

  const handleMessagesScroll = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    const nearBottom = distanceFromBottom <= NEAR_BOTTOM_THRESHOLD_PX;
    isNearBottomRef.current = nearBottom;
    if (nearBottom) {
      setHasUnseenBelow(false);
    }
  }, []);

  const markAllAsRead = useCallback(
    (referenceMs?: number) => {
      if (!effectiveTenantId || !effectiveBranchId) return;
      const ts = referenceMs ?? Date.now();
      setLastReadMs(ts);
      saveLastReadTimestamp(effectiveTenantId, effectiveBranchId, utcYmdRef.current, ts);
    },
    [effectiveTenantId, effectiveBranchId]
  );

  const showIncomingToast = useCallback((msg: BranchDailyChatMessage) => {
    if (!chatSettingsRef.current.enabled || !chatSettingsRef.current.showClosedToast) {
      return;
    }
    const normalizedRoom = normalizeChatRoomTag(msg.roomTag);
    if (!allowedRoomsRef.current.includes(normalizedRoom)) {
      return;
    }
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast({
      id: msg.id,
      senderName: msg.senderName,
      senderRole: msg.senderRole,
      roomTag: normalizedRoom,
      preview: msg.message,
    });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 6000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Load per-branch chat settings & listen to instant same-tab updates from Settings.tsx
  useEffect(() => {
    if (!canUseChat) {
      setChatSettings(DEFAULT_BRANCH_CHAT_SETTINGS);
      return;
    }
    let cancelled = false;
    void fetchBranchChatSettings({
      tenantId: effectiveTenantId,
      branchId: effectiveBranchId,
      isDemoMode,
    }).then((loaded) => {
      if (!cancelled) {
        setChatSettings(loaded);
      }
    });

    const handleSettingsEvent = (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      if (!detail) return;
      if (
        detail.tenantId === effectiveTenantId &&
        detail.branchId === effectiveBranchId &&
        detail.settings
      ) {
        setChatSettings(normalizeBranchChatSettings(detail.settings));
      }
    };

    window.addEventListener(BRANCH_CHAT_SETTINGS_EVENT, handleSettingsEvent);
    return () => {
      cancelled = true;
      window.removeEventListener(BRANCH_CHAT_SETTINGS_EVENT, handleSettingsEvent);
    };
  }, [canUseChat, effectiveTenantId, effectiveBranchId, isDemoMode]);

  // Load per-branch AI & Automated Reminder configuration + listen for instant updates
  useEffect(() => {
    const initialTenantAi = getCachedTenantAiSettings(isDemoMode);
    setTenantAiSettings(initialTenantAi);
    if (!canUseChat) {
      setAiSettings(
        applyTenantAiDefaultsToClientBranchSettings(
          buildDefaultBranchChatAiSettings(),
          initialTenantAi
        )
      );
      setAiAccess(buildLockedAccessFallback());
      return;
    }

    let cancelled = false;
    void fetchBranchChatAiConfig({
      tenantId: effectiveTenantId,
      branchId: effectiveBranchId,
      isDemoMode,
    }).then((res) => {
      if (!cancelled) {
        if (res.tenantAiSettings) {
          setTenantAiSettings(res.tenantAiSettings);
        }
        setAiSettings(res.settings);
        setAiAccess(res.access);
      }
    });

    const handleAiConfigEvent = (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      if (!detail) return;
      if (detail.tenantId === effectiveTenantId && detail.branchId === effectiveBranchId) {
        if (detail.settings) setAiSettings(detail.settings);
        if (detail.access) setAiAccess(detail.access);
      }
    };

    const handleTenantAiEvent = (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      if (!detail?.settings) return;
      const nextTenantAi = normalizeTenantAiSettings(detail.settings);
      setTenantAiSettings(nextTenantAi);
      setAiSettings((prev) => applyTenantAiDefaultsToClientBranchSettings(prev, nextTenantAi));
      if (detail.access) {
        setAiAccess(detail.access);
      }
    };

    window.addEventListener(BRANCH_CHAT_AI_CONFIG_EVENT, handleAiConfigEvent);
    window.addEventListener(TENANT_AI_SETTINGS_EVENT, handleTenantAiEvent);
    return () => {
      cancelled = true;
      window.removeEventListener(BRANCH_CHAT_AI_CONFIG_EVENT, handleAiConfigEvent);
      window.removeEventListener(TENANT_AI_SETTINGS_EVENT, handleTenantAiEvent);
    };
  }, [canUseChat, effectiveTenantId, effectiveBranchId, isDemoMode, plan]);

  // Lightweight throttled scheduled reminder/greeting ticker (atomic anti-double handled in DB)
  useEffect(() => {
    if (
      !canUseChat ||
      !chatSettings.enabled ||
      !tenantAiSettings.modules.chatAndReminder ||
      !aiSettings.reminderEnabled ||
      isReadOnly
    ) {
      return;
    }
    let cancelled = false;

    const runTick = async () => {
      if (cancelled || document.visibilityState === 'hidden') return;
      const res = await triggerBranchChatScheduleTick({
        branchId: effectiveBranchId,
        isDemoMode,
      });
      if (cancelled || !res.ok || res.dispatched.length === 0) return;
      const accessibleDispatched = res.dispatched.filter((msg) =>
        allowedRoomsRef.current.includes(normalizeChatRoomTag(msg.roomTag))
      );
      if (accessibleDispatched.length === 0) return;
      setMessages((prev) => {
        const next = [...prev];
        let changed = false;
        for (const msg of accessibleDispatched) {
          if (!next.some((item) => item.id === msg.id)) {
            next.push(msg);
            changed = true;
          }
        }
        return changed ? next.sort((a, b) => a.createdAt.localeCompare(b.createdAt)) : prev;
      });
    };

    const initialTimer = window.setTimeout(() => {
      void runTick();
    }, 3500);
    const intervalId = window.setInterval(() => {
      void runTick();
    }, 60_000);

    const handleVisible = () => {
      if (document.visibilityState === 'visible') {
        void runTick();
      }
    };
    document.addEventListener('visibilitychange', handleVisible);

    return () => {
      cancelled = true;
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisible);
    };
  }, [
    canUseChat,
    chatSettings.enabled,
    tenantAiSettings.modules.chatAndReminder,
    aiSettings.reminderEnabled,
    isReadOnly,
    effectiveBranchId,
    isDemoMode,
  ]);

  // If branch chat is disabled, close drawer and clear toast cleanly
  useEffect(() => {
    if (!chatSettings.enabled) {
      setIsOpen(false);
      setToast(null);
    } else if (!chatSettings.showClosedToast) {
      setToast(null);
    }
  }, [chatSettings.enabled, chatSettings.showClosedToast]);

  // Load initial messages for current branch + UTC day
  const loadChats = useCallback(
    async (options?: { triggerCleanup?: boolean }) => {
      if (!canUseChat) {
        setMessages([]);
        return;
      }
      setIsLoading(true);
      setErrorMessage(null);
      const currentDay = getCurrentUtcDateYmd();
      if (currentDay !== utcYmdRef.current) {
        setUtcYmd(currentDay);
      }

      if (options?.triggerCleanup && !isReadOnly) {
        void runLazyExpiredChatCleanup(
          effectiveTenantId,
          effectiveBranchId,
          currentDay,
          isDemoMode
        );
      }

      const res = await fetchTodayBranchChats({
        tenantId: effectiveTenantId,
        branchId: effectiveBranchId,
        utcYmd: currentDay,
        isDemoMode,
        allowedRooms,
      });

      if (isNearBottomRef.current) {
        pendingScrollBehaviorRef.current = 'auto';
      }
      setMessages(res.messages);
      setSchemaNotReady(Boolean(res.schemaNotReady));
      if (res.error) {
        setErrorMessage(res.error);
      }
      setIsLoading(false);
    },
    [canUseChat, effectiveTenantId, effectiveBranchId, isDemoMode, isReadOnly, allowedRooms]
  );

  // Reload whenever tenant / activeBranch / UTC day changes
  useEffect(() => {
    setToast(null);
    setConfirmDeleteId(null);
    setActiveRoom((prev) =>
      allowedRoomsRef.current.includes(prev) ? prev : loadSavedActiveChatRoom(allowedRoomsRef.current)
    );
    aiRequestSeqRef.current += 1;
    setIsAiThinking(false);
    setAiInlineNotice(null);
    isNearBottomRef.current = true;
    setHasUnseenBelow(false);

    if (!canUseChat) {
      setMessages([]);
      setLastReadMs(0);
      return;
    }

    const savedRead = loadLastReadTimestamp(effectiveTenantId, effectiveBranchId, utcYmd);
    setLastReadMs(savedRead);
    void loadChats({ triggerCleanup: true });
  }, [canUseChat, effectiveTenantId, effectiveBranchId, utcYmd, loadChats]);

  // Lightweight UTC rollover detector (for always-on workshop PCs)
  useEffect(() => {
    const checkUtcDayRollover = () => {
      const nextUtc = getCurrentUtcDateYmd();
      if (nextUtc !== utcYmdRef.current) {
        setUtcYmd(nextUtc);
        setMessages([]);
        setToast(null);
      }
    };
    const intervalId = window.setInterval(checkUtcDayRollover, 30_000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkUtcDayRollover();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // Dedicated isolated Realtime channel per tenant + branch (messages + branchChatSettings)
  useEffect(() => {
    if (isDemoMode || !canUseChat || !isSupabaseConfigured || !prodSupabase) return;

    const channelName = `branch-chat-${effectiveTenantId}-${effectiveBranchId}`;
    const channel = prodSupabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'branch_daily_chats',
          filter: `branch_id=eq.${effectiveBranchId}`,
        },
        (payload: any) => {
          const eventType = payload.eventType as 'INSERT' | 'UPDATE' | 'DELETE';
          const rawNew = payload.new;
          const rawOld = payload.old;

          if (eventType === 'DELETE') {
            const oldId = rawOld?.id ? String(rawOld.id) : '';
            if (oldId) {
              setMessages((prev) => prev.filter((item) => item.id !== oldId));
            }
            return;
          }

          if (!rawNew) return;
          const incoming = mapDbRowToBranchChatMessage(rawNew);

          // Strict client-side guard: tenant, branch, active UTC day, and allowed role room
          if (incoming.tenantId !== effectiveTenantId || incoming.branchId !== effectiveBranchId) {
            return;
          }
          if (incoming.chatDateUtc !== utcYmdRef.current) {
            return;
          }
          const incomingRoom = normalizeChatRoomTag(incoming.roomTag);
          if (!allowedRoomsRef.current.includes(incomingRoom)) {
            return;
          }

          setSchemaNotReady(false);

          setMessages((prev) => {
            const exists = prev.some((item) => item.id === incoming.id);
            if (exists) {
              return prev.map((item) => (item.id === incoming.id ? incoming : item));
            }
            return [...prev, incoming].sort((a, b) =>
              a.createdAt.localeCompare(b.createdAt)
            );
          });

          if (eventType === 'INSERT' && !incoming.isDeleted) {
            const isFromOther = incoming.senderUserId !== currentUser.id;
            if (isOpenRef.current) {
              const msgMs = new Date(incoming.createdAt).getTime();
              markAllAsRead(Number.isFinite(msgMs) ? Math.max(Date.now(), msgMs) : Date.now());
              if (incomingRoom === activeRoomRef.current) {
                if (!isFromOther || isNearBottomRef.current) {
                  pendingScrollBehaviorRef.current = 'smooth';
                } else {
                  setHasUnseenBelow(true);
                }
              }
            } else if (isFromOther) {
              showIncomingToast(incoming);
            }
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'app_settings',
          filter: `branch_id=eq.${effectiveBranchId}`,
        },
        (payload: any) => {
          const rec = payload.new;
          if (!rec) return;
          if (rec.tenant_id !== effectiveTenantId || rec.branch_id !== effectiveBranchId) {
            return;
          }
          if (rec.key === BRANCH_CHAT_SETTINGS_KEY) {
            setChatSettings(normalizeBranchChatSettings(rec.value));
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'branch_chat_ai_settings',
          filter: `branch_id=eq.${effectiveBranchId}`,
        },
        () => {
          void fetchBranchChatAiConfig({
            tenantId: effectiveTenantId,
            branchId: effectiveBranchId,
            isDemoMode: false,
          }).then((res) => {
            if (res.ok) {
              if (res.tenantAiSettings) setTenantAiSettings(res.tenantAiSettings);
              setAiSettings(res.settings);
              setAiAccess(res.access);
            }
          });
        }
      )
      .subscribe();

    return () => {
      void prodSupabase.removeChannel(channel);
    };
  }, [
    isDemoMode,
    canUseChat,
    effectiveTenantId,
    effectiveBranchId,
    currentUser.id,
    markAllAsRead,
    scrollToBottom,
    showIncomingToast,
  ]);

  // Mark messages read when opening the drawer
  useEffect(() => {
    if (!isOpen) return;
    setToast(null);
    const latestMs = messagesRef.current.reduce((max, item) => {
      const ts = new Date(item.createdAt).getTime();
      return Number.isFinite(ts) && ts > max ? ts : max;
    }, Date.now());
    markAllAsRead(latestMs);
  }, [isOpen, markAllAsRead]);

  // Snap to bottom whenever drawer opens, active room changes, or viewport mode switches
  useLayoutEffect(() => {
    if (!isOpen) return;
    isNearBottomRef.current = true;
    scrollToBottom('auto');
  }, [isOpen, activeRoom, isDesktop, scrollToBottom]);

  // Execute queued scroll (after initial fetch, own message send, or incoming message while near bottom)
  useLayoutEffect(() => {
    if (!isOpen || isLoading) return;
    const behavior = pendingScrollBehaviorRef.current;
    if (!behavior) return;
    pendingScrollBehaviorRef.current = null;
    scrollToBottom(behavior);
  }, [messages, isOpen, isLoading, scrollToBottom]);

  // Close drawer with Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const accessibleMessages = useMemo(
    () =>
      messages.filter((item) => allowedRooms.includes(normalizeChatRoomTag(item.roomTag))),
    [messages, allowedRooms]
  );

  const roomMessages = useMemo(
    () =>
      accessibleMessages.filter((item) => normalizeChatRoomTag(item.roomTag) === activeRoom),
    [accessibleMessages, activeRoom]
  );

  const pinnedMessages = useMemo(
    () =>
      roomMessages
        .filter((item) => item.isPinned && !item.isDeleted)
        .sort((a, b) => (b.pinnedAt || b.createdAt).localeCompare(a.pinnedAt || a.createdAt)),
    [roomMessages]
  );

  const hasAnyAccessiblePinned = useMemo(
    () => accessibleMessages.some((item) => item.isPinned && !item.isDeleted),
    [accessibleMessages]
  );

  const unreadCount = useMemo(() => {
    if (isOpen || !chatSettings.enabled) return 0;
    return accessibleMessages.filter((item) => {
      if (item.isDeleted || item.senderUserId === currentUser.id) return false;
      const createdMs = new Date(item.createdAt).getTime();
      return Number.isFinite(createdMs) && createdMs > lastReadMs;
    }).length;
  }, [isOpen, chatSettings.enabled, accessibleMessages, currentUser.id, lastReadMs]);

  const handleSelectActiveRoom = useCallback((nextRoom: ChatDivisionTarget) => {
    if (!allowedRoomsRef.current.includes(nextRoom)) return;
    setActiveRoom(nextRoom);
    saveActiveChatRoomPreference(nextRoom);
    setHasUnseenBelow(false);
    setAiInlineNotice(null);
  }, []);

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSending || isReadOnly || !canUseChat || !chatSettings.enabled) return;
    const text = draftMessage.trim();
    if (!text) return;

    const targetRoom = activeRoomRef.current;
    if (!canAccessChatRoom(targetRoom, currentUser, isTenantOwner)) {
      setErrorMessage(`Anda tidak memiliki akses untuk mengirim pesan ke ruang ${targetRoom}.`);
      return;
    }

    setIsSending(true);
    setErrorMessage(null);

    const currentDay = getCurrentUtcDateYmd();
    if (currentDay !== utcYmdRef.current) {
      setUtcYmd(currentDay);
    }

    const res = await sendBranchChatMessage({
      tenantId: effectiveTenantId,
      branchId: effectiveBranchId,
      utcYmd: currentDay,
      roomTag: targetRoom,
      message: text,
      currentUser,
      isTenantOwner,
      isDemoMode,
    });

    setIsSending(false);

    if (!res.ok) {
      if (res.schemaNotReady) setSchemaNotReady(true);
      setErrorMessage(res.error || 'Gagal mengirim pesan.');
      return;
    }

    setDraftMessage('');
    if (activeRoomRef.current === targetRoom) {
      isNearBottomRef.current = true;
      pendingScrollBehaviorRef.current = 'smooth';
    }
    if (res.message) {
      const inserted = res.message;
      setMessages((prev) => {
        if (prev.some((item) => item.id === inserted.id)) return prev;
        return [...prev, inserted];
      });
      markAllAsRead(Date.now());
    } else if (activeRoomRef.current === targetRoom) {
      scrollToBottom('smooth');
    }

    // Trigger opportunistic cleanup once per UTC day after sending
    void runLazyExpiredChatCleanup(effectiveTenantId, effectiveBranchId, currentDay, isDemoMode);

    // Deteksi panggilan mention @<botHandle>, @<tenantHandle>, atau default @nala.bot dari pesan manusia
    const mentionedConfiguredHandle = hasAiBotMention(text, aiSettings.botHandle);
    const mentionedTenantDefaultHandle =
      tenantAiLabels.mentionHandle !== aiSettings.botHandle &&
      hasAiBotMention(text, tenantAiLabels.mentionHandle);
    const mentionedLegacyHandle =
      aiSettings.botHandle !== 'nala.bot' &&
      tenantAiLabels.mentionHandle !== 'nala.bot' &&
      hasAiBotMention(text, 'nala.bot');
    if (mentionedConfiguredHandle || mentionedTenantDefaultHandle || mentionedLegacyHandle) {
      const configuredBotName = (aiSettings.botName || '').trim() || tenantAiLabels.assistantDisplayName;
      const fallbackUnavailableText = `Maaf, fitur ${configuredBotName} belum diaktifkan.`;

      if (!tenantAiSettings.modules.chatAndReminder) {
        setAiInlineNotice(
          'Fitur Pengingat Otomatis & Asisten AI Chat Tim sedang dinonaktifkan oleh Owner.'
        );
        if (isNearBottomRef.current) scrollToBottom('smooth');
      } else if (!aiAccess.canUseInteractiveAi) {
        setAiInlineNotice(aiAccess.lockMessage || fallbackUnavailableText);
        if (isNearBottomRef.current) scrollToBottom('smooth');
      } else if (!aiSettings.aiEnabled) {
        setAiInlineNotice(fallbackUnavailableText);
        if (isNearBottomRef.current) scrollToBottom('smooth');
      } else {
        const requestSeq = ++aiRequestSeqRef.current;
        const reqBranchId = effectiveBranchId;
        setAiInlineNotice(null);
        setIsAiThinking(true);
        if (isNearBottomRef.current) scrollToBottom('smooth');

        void (async () => {
          try {
            const aiRes = await requestBranchChatAiReply({
              branchId: reqBranchId,
              roomTag: targetRoom,
              message: text,
              callerName: currentUser.name,
              isDemoMode,
            });
            if (aiRequestSeqRef.current !== requestSeq) return;

            if (!aiRes.ok) {
              setAiInlineNotice(aiRes.error || fallbackUnavailableText);
              if (isNearBottomRef.current) scrollToBottom('smooth');
              return;
            }

            if (aiRes.chatMessage) {
              const botMsg = aiRes.chatMessage;
              setAiInlineNotice(null);
              if (activeRoomRef.current === normalizeChatRoomTag(botMsg.roomTag)) {
                isNearBottomRef.current = true;
                pendingScrollBehaviorRef.current = 'smooth';
              }
              setMessages((prev) => {
                if (prev.some((item) => item.id === botMsg.id)) return prev;
                return [...prev, botMsg].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
              });
            } else {
              // Defensive fallback if response succeeded without message payload
              setAiInlineNotice(fallbackUnavailableText);
              if (isNearBottomRef.current) scrollToBottom('smooth');
              void loadChats();
            }
          } catch {
            if (aiRequestSeqRef.current !== requestSeq) return;
            setAiInlineNotice(fallbackUnavailableText);
            if (isNearBottomRef.current) scrollToBottom('smooth');
          } finally {
            if (aiRequestSeqRef.current === requestSeq) {
              setIsAiThinking(false);
            }
          }
        })();
      }
    }

    window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  };

  const handleTogglePin = async (msg: BranchDailyChatMessage) => {
    if (
      busyMessageId ||
      isReadOnly ||
      msg.isDeleted ||
      !canPinBranchChatMessage(msg, currentUser, isTenantOwner, chatSettings)
    ) {
      return;
    }
    setBusyMessageId(msg.id);
    setErrorMessage(null);

    const res = await toggleBranchChatPin({
      messageId: msg.id,
      nextPinned: !msg.isPinned,
      utcYmd: utcYmdRef.current,
      currentUser,
      isDemoMode,
    });

    setBusyMessageId(null);
    if (!res.ok) {
      setErrorMessage(res.error || 'Gagal mengubah sematan.');
      return;
    }

    if (res.message) {
      const updated = res.message;
      setMessages((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    }
  };

  const handleConfirmDelete = async (msg: BranchDailyChatMessage) => {
    if (busyMessageId || isReadOnly || msg.isDeleted) return;
    setBusyMessageId(msg.id);
    setConfirmDeleteId(null);
    setErrorMessage(null);

    const res = await softDeleteBranchChatMessage({
      messageId: msg.id,
      utcYmd: utcYmdRef.current,
      currentUser,
      isTenantOwner,
      isDemoMode,
    });

    setBusyMessageId(null);
    if (!res.ok) {
      setErrorMessage(res.error || 'Gagal menghapus pesan.');
      return;
    }

    if (res.message) {
      const updated = res.message;
      setMessages((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    }
  };

  // Keep component mounted so Realtime app_settings re-enable works instantly; render nothing when disabled
  if (!canUseChat || !chatSettings.enabled) return null;

  const panelBody = (
    <div className="flex flex-col h-full min-h-0 bg-white">
      {/* Compact Header */}
      <div className="px-3.5 py-2.5 border-b border-gray-200 flex items-center justify-between gap-2 flex-shrink-0 bg-white">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-sm font-bold text-gray-900 truncate">
              Chat Tim · {branchDisplayName}
            </h2>
            {isDemoMode && (
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 flex-shrink-0">
                Demo
              </span>
            )}
          </div>
          <p className="text-[11px] text-gray-500 truncate mt-0.5">
            {formatUtcDayWibHint(utcYmd)} · Isolasi khusus cabang ini
          </p>
        </div>

        <div className="flex items-center gap-1 flex-shrink-0">
          <button
            type="button"
            onClick={() => void loadChats()}
            disabled={isLoading}
            className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-gray-500 hover:text-gray-800 hover:bg-gray-100 disabled:opacity-50"
            title="Muat ulang chat hari ini"
            aria-label="Muat ulang chat"
          >
            <ArrowPathIcon className={`h-4 w-4 ${isLoading ? 'animate-spin text-pink-600' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-gray-500 hover:text-gray-800 hover:bg-gray-100"
            title="Tutup panel chat"
            aria-label="Tutup panel chat tim"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>

      {/* Sticky Pinned Messages Bar */}
      {pinnedMessages.length > 0 && (
        <div className="border-b border-amber-200 bg-amber-50/90 px-3 py-1.5 flex-shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-900">
              <PinIcon className="h-3.5 w-3.5 text-amber-700 flex-shrink-0" />
              <span>Pesan Sematan ({pinnedMessages.length})</span>
            </div>
            <button
              type="button"
              onClick={() => setIsPinnedExpanded((prev) => !prev)}
              className="text-[11px] font-semibold text-amber-800 hover:text-amber-950 underline"
            >
              {isPinnedExpanded ? 'Lipat' : 'Lihat'}
            </button>
          </div>

          {isPinnedExpanded && (
            <div className="mt-1 space-y-1 max-h-32 overflow-y-auto pr-0.5">
              {pinnedMessages.map((pin) => {
                const canUnpin =
                  !isReadOnly &&
                  canPinBranchChatMessage(pin, currentUser, isTenantOwner, chatSettings);
                return (
                  <div
                    key={`pin-${pin.id}`}
                    className="bg-white/95 border border-amber-200/80 rounded-lg px-2 py-1 text-xs flex items-start justify-between gap-1.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="font-semibold text-gray-900 truncate max-w-[130px]">
                          {pin.senderName}
                        </span>
                        <span
                          className={`text-[10px] font-semibold px-1.5 py-0 rounded border ${getTargetChipClasses(
                            pin.roomTag
                          )}`}
                        >
                          {pin.roomTag}
                        </span>
                        <span className="text-[10px] text-gray-400">
                          {formatChatTimeWib(pin.createdAt)} WIB
                        </span>
                      </div>
                      <p className="text-gray-700 leading-snug mt-0.5 whitespace-pre-wrap break-words">
                        {pin.message}
                      </p>
                    </div>
                    {canUnpin && (
                      <button
                        type="button"
                        disabled={busyMessageId === pin.id}
                        onClick={() => void handleTogglePin(pin)}
                        className="p-1 rounded text-amber-700 hover:text-amber-950 hover:bg-amber-100 flex-shrink-0 disabled:opacity-50"
                        title="Lepas sematan pesan"
                        aria-label="Lepas sematan pesan"
                      >
                        <PinIcon className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 1-Line Dedicated Room Selector Bar (Role-Scoped) */}
      <div className="px-3 py-1.5 border-b border-gray-100 bg-gray-50/80 flex items-center gap-1 overflow-x-auto flex-shrink-0">
        {allowedRooms.map((room) => {
          const isActive = activeRoom === room;
          return (
            <button
              key={room}
              type="button"
              onClick={() => handleSelectActiveRoom(room)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap border transition-colors flex-shrink-0 ${
                isActive
                  ? 'bg-pink-600 text-white border-pink-600'
                  : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-100'
              }`}
              aria-pressed={isActive}
            >
              {room}
            </button>
          );
        })}
      </div>

      {/* Message Stream with Sticky-to-Bottom Scroll Tracking */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        <div
          ref={scrollContainerRef}
          onScroll={handleMessagesScroll}
          style={{ overflowAnchor: 'none' }}
          className="flex-1 min-h-0 overflow-y-auto px-3 py-2.5 space-y-2 bg-gray-50/50"
        >
          {errorMessage && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 flex items-start justify-between gap-2">
              <span>{errorMessage}</span>
              <button
                type="button"
                onClick={() => setErrorMessage(null)}
                className="font-bold text-red-500 hover:text-red-700 flex-shrink-0"
                aria-label="Tutup pesan error"
              >
                &times;
              </button>
            </div>
          )}

          {isLoading && messages.length === 0 ? (
            <div className="py-10 text-center text-xs text-gray-500">
              Memuat chat cabang hari ini...
            </div>
          ) : schemaNotReady ? (
            <div className="py-8 px-4 text-center bg-white rounded-xl border border-amber-200 space-y-1.5">
              <p className="text-xs font-semibold text-amber-900">
                Fitur Chat Tim Cabang Belum Aktif
              </p>
              <p className="text-[11px] text-gray-600 leading-relaxed">
                Layanan Chat Tim untuk cabang ini belum diaktifkan. Silakan hubungi pengembang atau admin sistem.
              </p>
            </div>
          ) : roomMessages.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-1">
              <p className="text-xs font-semibold text-gray-700">
                {activeRoom === 'Semua'
                  ? 'Belum ada obrolan di ruang Semua hari ini.'
                  : `Belum ada obrolan di ruang ${activeRoom} hari ini.`}
              </p>
              <p className="text-[11px] text-gray-500">
                Kirim info cepat di ruang ini, arahan Owner, atau sematkan catatan estafet antar-shift.
              </p>
            </div>
          ) : (
            roomMessages.map((msg) => {
              const isOwn = msg.senderUserId === currentUser.id;
              const normalizedRole = msg.senderRole.toLowerCase();
              const isOwnerMsg = normalizedRole === 'owner';
              const isAiBotMsg = normalizedRole === 'ai bot';
              const isReminderMsg = normalizedRole === 'pengingat';
              const canPin =
                !isReadOnly &&
                canPinBranchChatMessage(msg, currentUser, isTenantOwner, chatSettings);
              const canDelete =
                !isReadOnly && canDeleteBranchChatMessage(msg, currentUser, isTenantOwner);
              const isConfirmingDelete = confirmDeleteId === msg.id;

              if (msg.isDeleted) {
                const deleterText = msg.deletedByName
                  ? `${msg.deletedByName}${msg.deletedByRole ? ` (${msg.deletedByRole})` : ''}`
                  : 'pengguna';
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}
                  >
                    <div className="max-w-[92%] rounded-xl border border-dashed border-gray-200 bg-gray-100/80 px-2.5 py-1.5 text-[11px] text-gray-500">
                      <div className="flex items-center gap-1 text-[10px] text-gray-400">
                        <span className="font-medium text-gray-500">{msg.senderName}</span>
                        <span>·</span>
                        <span>{msg.roomTag}</span>
                        <span>·</span>
                        <span>{formatChatTimeWib(msg.createdAt)} WIB</span>
                      </div>
                      <p className="italic mt-0.5">Pesan ini dihapus oleh {deleterText}</p>
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`w-full max-w-[94%] rounded-xl border px-2.5 py-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${
                      isAiBotMsg
                        ? 'bg-violet-50/85 border-violet-200'
                        : isReminderMsg
                        ? 'bg-sky-50/85 border-sky-200'
                        : isOwnerMsg
                        ? 'bg-pink-50/70 border-pink-200'
                        : isOwn
                        ? 'bg-white border-pink-200/80'
                        : 'bg-white border-gray-200'
                    }`}
                  >
                    {/* Compact Top Row: Identity + Target + Time + Tight Action Icons */}
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1 min-w-0">
                        <span className="text-xs font-bold text-gray-900 truncate max-w-[125px]">
                          {msg.senderName}
                        </span>
                        <span
                          className={`text-[10px] font-semibold px-1.5 py-0.5 rounded leading-none ${getRoleBadgeClasses(
                            msg.senderRole
                          )}`}
                        >
                          {msg.senderRole}
                        </span>
                        <span
                          className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border leading-none ${getTargetChipClasses(
                            msg.roomTag
                          )}`}
                          title={`Ruang: ${msg.roomTag}`}
                        >
                          {msg.roomTag}
                        </span>
                      </div>

                      <div className="flex items-center gap-0.5 flex-shrink-0">
                        <span className="text-[10px] text-gray-400 whitespace-nowrap mr-0.5">
                          {formatChatTimeWib(msg.createdAt)}
                        </span>

                        {isConfirmingDelete ? (
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              disabled={busyMessageId === msg.id}
                              onClick={() => void handleConfirmDelete(msg)}
                              className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-semibold hover:bg-red-700 disabled:opacity-50"
                              title="Konfirmasi hapus pesan"
                            >
                              Hapus
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1 py-0.5 rounded bg-gray-100 text-gray-600 text-[10px] font-semibold hover:bg-gray-200"
                              title="Batal hapus"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <>
                            {canPin && (
                              <button
                                type="button"
                                disabled={busyMessageId === msg.id}
                                onClick={() => void handleTogglePin(msg)}
                                className={`p-1 rounded transition-colors disabled:opacity-50 ${
                                  msg.isPinned
                                    ? 'text-amber-700 bg-amber-100/90 hover:bg-amber-200/80'
                                    : 'text-gray-400 hover:text-amber-700 hover:bg-gray-100'
                                }`}
                                title={
                                  msg.isPinned
                                    ? `Lepas sematan${msg.pinnedByName ? ` (disematkan oleh ${msg.pinnedByName})` : ''}`
                                    : 'Sematkan pesan di bagian atas'
                                }
                                aria-label={msg.isPinned ? 'Lepas sematan pesan' : 'Sematkan pesan'}
                              >
                                <PinIcon className="h-3.5 w-3.5" />
                              </button>
                            )}

                            {canDelete && (
                              <button
                                type="button"
                                disabled={busyMessageId === msg.id}
                                onClick={() => setConfirmDeleteId(msg.id)}
                                className="p-1 rounded text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50"
                                title="Hapus pesan"
                                aria-label="Hapus pesan"
                              >
                                <TrashIcon className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {/* Message Body */}
                    <p className="mt-1 text-xs sm:text-[13px] text-gray-800 leading-snug whitespace-pre-wrap break-words">
                      {msg.message}
                    </p>

                    {/* Subtle inline pin indicator only when pinned & user cannot pin */}
                    {msg.isPinned && !canPin && (
                      <p className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-medium text-amber-700">
                        <PinIcon className="h-3 w-3 flex-shrink-0" />
                        <span>Disematkan</span>
                      </p>
                    )}
                  </div>
                </div>
              );
            })
          )}
          {isAiThinking && (
            <div className="flex items-start">
              <div className="rounded-xl border border-violet-200 bg-violet-50/90 px-2.5 py-1.5 text-[11px] text-violet-800 inline-flex items-center gap-1.5">
                <SparklesIcon className="h-3.5 w-3.5 text-violet-600 animate-pulse flex-shrink-0" />
                <span>@{aiSettings.botHandle} sedang mengecek data cabang...</span>
              </div>
            </div>
          )}

          {aiInlineNotice && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900 flex items-start justify-between gap-2">
              <span>{aiInlineNotice}</span>
              <button
                type="button"
                onClick={() => setAiInlineNotice(null)}
                className="font-bold text-amber-700 hover:text-amber-900 flex-shrink-0"
                aria-label="Tutup informasi AI"
              >
                &times;
              </button>
            </div>
          )}
          <div ref={bottomAnchorRef} aria-hidden="true" className="h-px shrink-0" />
        </div>

        {/* Jump-to-Bottom Button when user intentionally scrolled up */}
        {hasUnseenBelow && (
          <button
            type="button"
            onClick={() => scrollToBottom('smooth')}
            className="absolute bottom-2.5 right-3 px-2.5 py-1 rounded-full bg-pink-600 text-white text-[11px] font-semibold shadow-md hover:bg-pink-700 transition-colors"
            title="Lompat ke pesan paling bawah"
          >
            Pesan baru ↓
          </button>
        )}
      </div>

      {/* Composer Footer */}
      <form
        onSubmit={(e) => void handleSend(e)}
        className="border-t border-gray-200 bg-white px-3 py-2 flex-shrink-0 space-y-1.5 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:pb-2"
      >
        {isReadOnly ? (
          <p className="text-xs text-red-600 font-medium text-center py-1">
            Mode baca saja — workspace sedang ditangguhkan.
          </p>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1.5 text-gray-600 font-medium min-w-0">
                <span className="flex-shrink-0">Ruang aktif:</span>
                <span
                  className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold leading-none truncate ${getTargetChipClasses(
                    activeRoom
                  )}`}
                >
                  {activeRoom}
                </span>
              </div>

              <div className="flex items-center gap-2 flex-shrink-0">
                {tenantAiSettings.modules.chatAndReminder &&
                  aiAccess.canUseInteractiveAi &&
                  aiSettings.aiEnabled && (
                  <button
                    type="button"
                    onClick={() => {
                      const prefix = `@${aiSettings.botHandle} `;
                      setDraftMessage((prev) =>
                        prev.trim().toLowerCase().startsWith(prefix.trim().toLowerCase())
                          ? prev
                          : `${prefix}${prev}`
                      );
                      window.requestAnimationFrame(() => inputRef.current?.focus());
                    }}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-violet-50 text-violet-700 border border-violet-200 hover:bg-violet-100 text-[10px] font-semibold transition-colors"
                    title={`Panggil asisten cabang @${aiSettings.botHandle}`}
                  >
                    <SparklesIcon className="h-3 w-3" />
                    <span>@{aiSettings.botHandle}</span>
                  </button>
                )}
                <span className="text-[10px] text-gray-400">
                  {draftMessage.length > 0 ? `${draftMessage.length}/1000` : 'Enter kirim'}
                </span>
              </div>
            </div>

            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                rows={1}
                maxLength={1000}
                value={draftMessage}
                onChange={(e) => setDraftMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder={
                  activeRoom === 'Semua'
                    ? `Tulis pesan ke ruang Semua (${branchDisplayName})...`
                    : `Tulis pesan ke ruang ${activeRoom}...`
                }
                className="flex-1 min-h-[38px] max-h-24 resize-none rounded-xl border border-gray-300 bg-gray-50 px-3 py-2 text-xs sm:text-sm text-gray-900 placeholder-gray-400 focus:bg-white focus:border-pink-500 focus:outline-none focus:ring-2 focus:ring-pink-500/20"
              />
              <button
                type="submit"
                disabled={isSending || !draftMessage.trim() || schemaNotReady}
                className="min-h-[38px] min-w-[38px] px-3 inline-flex items-center justify-center gap-1 rounded-xl bg-pink-600 text-white text-xs font-semibold hover:bg-pink-700 active:bg-pink-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex-shrink-0"
                title="Kirim pesan"
                aria-label="Kirim pesan chat tim"
              >
                <PaperAirplaneIcon className="h-4 w-4" />
                <span className="hidden sm:inline">Kirim</span>
              </button>
            </div>
          </>
        )}
      </form>
    </div>
  );

  return (
    <>
      {/* Top Bar Trigger Button */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={`relative min-h-[44px] min-w-[44px] flex items-center justify-center p-2 rounded-full focus:outline-none transition-colors ${
          isOpen
            ? 'bg-pink-50 text-pink-600'
            : 'text-gray-500 hover:text-gray-700 hover:bg-gray-100'
        }`}
        title={`Chat Tim · ${branchDisplayName}`}
        aria-label="Buka Chat Tim Cabang"
        aria-expanded={isOpen}
      >
        <ChatBubbleLeftRightIcon className="h-6 w-6" />
        {unreadCount > 0 ? (
          <span className="absolute top-1 right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold leading-none flex items-center justify-center border-2 border-white">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        ) : hasAnyAccessiblePinned ? (
          <span
            className="absolute top-1.5 right-1.5 h-2.5 w-2.5 rounded-full bg-amber-500 border-2 border-white"
            aria-hidden="true"
          />
        ) : null}
      </button>

      {/* 1-Line Compact Toast When Drawer Is Closed (No Audio) */}
      {!isOpen && toast && chatSettings.showClosedToast && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed top-[4.5rem] md:top-[5.5rem] right-3 sm:right-6 z-40 max-w-[min(24rem,calc(100vw-1.5rem))] bg-gray-900 text-white rounded-xl shadow-lg border border-gray-700 px-3 py-2 flex items-center gap-2"
        >
          <button
            type="button"
            onClick={() => {
              const toastRoom = normalizeChatRoomTag(toast.roomTag);
              if (allowedRoomsRef.current.includes(toastRoom)) {
                handleSelectActiveRoom(toastRoom);
              }
              setToast(null);
              setIsOpen(true);
            }}
            className="flex items-center gap-1.5 min-w-0 flex-1 text-left text-xs"
          >
            <span className="px-1.5 py-0.5 rounded bg-pink-600 text-white text-[10px] font-bold flex-shrink-0">
              {toast.roomTag}
            </span>
            <span className="font-semibold text-pink-200 flex-shrink-0">
              {toast.senderName}:
            </span>
            <span className="truncate text-gray-100">{toast.preview}</span>
          </button>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-gray-400 hover:text-white text-sm leading-none px-1 flex-shrink-0"
            aria-label="Tutup notifikasi chat"
          >
            &times;
          </button>
        </div>
      )}

      {/* Render ONLY ONE panelBody instance matching active viewport so scroll refs never collide */}
      {isOpen &&
        (isDesktop ? (
          <aside
            aria-label="Panel Chat Tim Cabang"
            className="no-print fixed top-20 right-0 bottom-0 w-[390px] lg:w-[410px] z-40 border-l border-gray-200 shadow-2xl flex flex-col bg-white"
          >
            {panelBody}
          </aside>
        ) : (
          <div
            className="no-print fixed inset-0 z-50 flex flex-col justify-end bg-black/45 backdrop-blur-[1px]"
            role="dialog"
            aria-modal="true"
            aria-label="Panel Chat Tim Cabang"
            onClick={() => setIsOpen(false)}
          >
            <div
              className="w-full h-[84dvh] bg-white rounded-t-2xl shadow-2xl flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-center pt-2 pb-0.5 flex-shrink-0 bg-white">
                <span className="w-10 h-1.5 rounded-full bg-gray-300" aria-hidden="true" />
              </div>
              <div className="flex-1 min-h-0">{panelBody}</div>
            </div>
          </div>
        ))}
    </>
  );
};

export default BranchTeamChatDrawer;
