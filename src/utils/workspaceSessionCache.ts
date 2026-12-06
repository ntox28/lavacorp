// Safe, bounded in-memory session cache scoped per tenant + branch.
// Intentionally avoids serializing large datasets into sessionStorage/localStorage
// to prevent main-thread blocking, QuotaExceededError, and browser tab crashes.

export interface SessionCacheEntry<T = unknown> {
  value: T;
  createdAt: number;
  expiresAt: number;
  approxRows: number;
}

const DEFAULT_TTL_MS = 3 * 60 * 1000; // 3 menit
const MAX_CACHE_ENTRIES = 60;
const MAX_ROWS_PER_ENTRY = 8000;
const MAX_TOTAL_CACHED_ROWS = 40000;

const cacheStore = new Map<string, SessionCacheEntry<unknown>>();
let totalCachedRows = 0;

export const buildWorkspaceCacheKey = (
  tenantId: string | null | undefined,
  branchId: string | null | undefined,
  namespace: string,
  queryKey = 'default'
): string => {
  const t = (tenantId || 'no-tenant').trim();
  const b = (branchId || 'default-branch').trim();
  return `${t}::${b}::${namespace}::${queryKey}`;
};

const estimateRowCount = (value: unknown): number => {
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === 'object') {
    let sum = 0;
    for (const v of Object.values(value as Record<string, unknown>)) {
      if (Array.isArray(v)) sum += v.length;
    }
    return sum > 0 ? sum : 1;
  }
  return 1;
};

const deleteEntryInternal = (key: string): void => {
  const existing = cacheStore.get(key);
  if (!existing) return;
  totalCachedRows = Math.max(0, totalCachedRows - existing.approxRows);
  cacheStore.delete(key);
};

const evictExpiredEntries = (now: number): void => {
  for (const [key, entry] of cacheStore.entries()) {
    if (entry.expiresAt <= now) {
      deleteEntryInternal(key);
    }
  }
};

const evictOldestUntilWithinBudget = (incomingRows: number): void => {
  while (
    cacheStore.size >= MAX_CACHE_ENTRIES ||
    (totalCachedRows + incomingRows > MAX_TOTAL_CACHED_ROWS && cacheStore.size > 0)
  ) {
    const oldestKey = cacheStore.keys().next().value;
    if (oldestKey === undefined) break;
    deleteEntryInternal(oldestKey);
  }
};

export const getWorkspaceSessionCache = <T>(key: string): T | null => {
  const entry = cacheStore.get(key);
  if (!entry) return null;
  const now = Date.now();
  if (entry.expiresAt <= now) {
    deleteEntryInternal(key);
    return null;
  }
  // Refresh LRU recency
  cacheStore.delete(key);
  cacheStore.set(key, entry);
  return entry.value as T;
};

export const setWorkspaceSessionCache = <T>(
  key: string,
  value: T,
  options?: { ttlMs?: number; approxRows?: number; allowLarge?: boolean }
): boolean => {
  const approxRows = Math.max(1, options?.approxRows ?? estimateRowCount(value));
  // Jangan menahan dataset raksasa di cache sesi untuk mencegah tekanan memori/tab crash
  if (!options?.allowLarge && approxRows > MAX_ROWS_PER_ENTRY) {
    deleteEntryInternal(key);
    return false;
  }

  const now = Date.now();
  evictExpiredEntries(now);
  deleteEntryInternal(key);
  evictOldestUntilWithinBudget(approxRows);

  if (totalCachedRows + approxRows > MAX_TOTAL_CACHED_ROWS) {
    return false;
  }

  const ttlMs = Math.max(10_000, options?.ttlMs ?? DEFAULT_TTL_MS);
  cacheStore.set(key, {
    value,
    createdAt: now,
    expiresAt: now + ttlMs,
    approxRows,
  });
  totalCachedRows += approxRows;
  return true;
};

export const invalidateWorkspaceCacheByPrefix = (prefix: string): void => {
  for (const key of Array.from(cacheStore.keys())) {
    if (key.startsWith(prefix)) {
      deleteEntryInternal(key);
    }
  }
};

export const invalidateWorkspaceBranchCache = (
  tenantId: string | null | undefined,
  branchId?: string | null
): void => {
  const t = (tenantId || '').trim();
  if (!t) {
    clearWorkspaceSessionCache();
    return;
  }
  if (branchId) {
    invalidateWorkspaceCacheByPrefix(`${t}::${branchId.trim()}::`);
  } else {
    invalidateWorkspaceCacheByPrefix(`${t}::`);
  }
};

export const clearWorkspaceSessionCache = (): void => {
  cacheStore.clear();
  totalCachedRows = 0;
};
