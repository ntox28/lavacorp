// Helpers for 30-day startup window calculations, chunked ID lookups,
// and safe non-blocking array merging while preserving strict Demo Mode isolation.

const YMD_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const DEFAULT_STARTUP_WINDOW_DAYS = 30;

export const getCutoffDateYmd = (daysAgo = DEFAULT_STARTUP_WINDOW_DAYS, baseDate = new Date()): string => {
  const safeDays = Math.max(1, Math.floor(daysAgo));
  const d = new Date(baseDate.getTime());
  d.setUTCDate(d.getUTCDate() - safeDays);
  return d.toISOString().substring(0, 10);
};

export const isValidYmd = (value?: string | null): value is string =>
  typeof value === 'string' && YMD_REGEX.test(value.trim());

/**
 * Resolves the earliest cutoff date needed so that neither the 30-day window
 * nor an active cash drawer period (e.g. periodStartDate > 30 days ago) gets truncated.
 */
export const resolveEffectiveCutoffYmd = (
  defaultDays = DEFAULT_STARTUP_WINDOW_DAYS,
  extraStartDates: Array<string | null | undefined> = []
): string => {
  let effective = getCutoffDateYmd(defaultDays);
  for (const raw of extraStartDates) {
    if (!isValidYmd(raw)) continue;
    const normalized = raw.trim();
    if (normalized < effective) {
      effective = normalized;
    }
  }
  return effective;
};

export const mergeUniqueRecordsById = <T extends { id: string | number }>(
  ...lists: Array<T[] | null | undefined>
): T[] => {
  const byId = new Map<string | number, T>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (let i = 0; i < list.length; i += 1) {
      const item = list[i];
      if (!item || item.id === undefined || item.id === null) continue;
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values());
};

export const isMissingRpcOrBranchColumnError = (error: { code?: string; message?: string } | null | undefined): boolean => {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42883' ||
    code === 'PGRST202' ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist') ||
    msg.includes('branch_id')
  );
};

/**
 * Fetches rows matching a list of IDs in safe chunks (default 200 IDs per request)
 * to avoid PostgREST URL length limits on large sets of active receivables.
 */
export const fetchRowsByIdsChunked = async <T>(
  client: any,
  tableName: string,
  ids: Array<string | number>,
  options?: {
    branchId?: string | null;
    chunkSize?: number;
    onBatchLoaded?: (batchCount: number) => void;
  }
): Promise<{ data: T[]; error: any }> => {
  const uniqueIds = Array.from(new Set(ids.filter((id) => id !== null && id !== undefined && id !== '')));
  if (uniqueIds.length === 0) {
    return { data: [], error: null };
  }

  const chunkSize = Math.max(20, Math.min(500, options?.chunkSize ?? 200));
  const branchId = options?.branchId || null;

  const runChunked = async (applyBranchFilter: boolean): Promise<{ data: T[]; error: any }> => {
    const collected: T[] = [];
    for (let i = 0; i < uniqueIds.length; i += chunkSize) {
      const slice = uniqueIds.slice(i, i + chunkSize);
      let query = client.from(tableName).select('*').in('id', slice);
      if (applyBranchFilter && branchId) {
        query = query.eq('branch_id', branchId);
      }
      const { data, error } = await query;
      if (error) {
        return { data: [], error };
      }
      if (Array.isArray(data) && data.length > 0) {
        for (let j = 0; j < data.length; j += 1) {
          collected.push(data[j] as T);
        }
        options?.onBatchLoaded?.(data.length);
      }
    }
    return { data: collected, error: null };
  };

  const primary = await runChunked(Boolean(branchId));
  if (primary.error && branchId && String(primary.error.message || '').toLowerCase().includes('branch_id')) {
    return await runChunked(false);
  }
  return primary;
};

/**
 * Yields briefly to the browser event loop during large pagination loops
 * so UI animations, progress bars, and user clicks never freeze.
 */
export const yieldToMainThread = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

/**
 * Sanitizes user search text before embedding into PostgREST `.ilike()` / `.or()` filters
 * so commas, parentheses, or wildcards cannot break filter grammar.
 */
export const sanitizePostgrestSearchTerm = (raw: string): string => {
  return (raw || '')
    .trim()
    .slice(0, 100)
    .replace(/[,()\\]/g, ' ')
    .replace(/[%_*]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
};

export interface HistorySearchSummary {
  foundCount: number;
  addedCount: number;
  truncated: boolean;
  message: string;
}

export interface DateRangeWindow {
  startDate: string;
  endDate: string;
}

export interface PeriodLoadSummary {
  loadedCount: number;
  addedCount: number;
  fromCache: boolean;
  truncated?: boolean;
  message: string;
}

export const getMonthRangeYmd = (ym: string): DateRangeWindow | null => {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym.trim())) return null;
  const trimmed = ym.trim();
  const year = Number(trimmed.slice(0, 4));
  const month = Number(trimmed.slice(5, 7));
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) return null;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    startDate: `${trimmed}-01`,
    endDate: `${trimmed}-${String(lastDay).padStart(2, '0')}`,
  };
};

/**
 * Checks whether a requested [startDate, endDate] range is already covered
 * by either full history, the continuous startup cutoff window, or a previously
 * loaded on-demand period window.
 */
export const isDateRangeCovered = (
  startDate: string | undefined | null,
  endDate: string | undefined | null,
  loadedCutoffYmd: string | undefined | null,
  loadedRanges: DateRangeWindow[] = [],
  isFullLoaded = false
): boolean => {
  if (isFullLoaded) return true;
  if (!isValidYmd(startDate)) return false;
  const normStart = startDate.trim();
  const normEnd = isValidYmd(endDate) ? endDate.trim() : new Date().toISOString().substring(0, 10);

  if (isValidYmd(loadedCutoffYmd) && normStart >= loadedCutoffYmd.trim()) {
    return true;
  }

  for (let i = 0; i < loadedRanges.length; i += 1) {
    const r = loadedRanges[i];
    if (isValidYmd(r.startDate) && isValidYmd(r.endDate)) {
      if (r.startDate <= normStart && r.endDate >= normEnd) {
        return true;
      }
    }
  }

  return false;
};


