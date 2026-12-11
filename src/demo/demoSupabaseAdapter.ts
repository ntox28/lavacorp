import { createDemoSeedData, type DemoDatabaseState } from './demoSeedData';
import {
  DEMO_DB_STORAGE_KEY,
  DEMO_FILES_STORAGE_KEY,
  endDemoSession,
  getDemoSession,
  isDemoSessionActive,
  validateDemoLogin,
  type DemoSessionRecord,
} from './demoSessionManager';

type RowRecord = Record<string, any>;

export interface DemoPostgrestError {
  message: string;
  code?: string;
  details?: string;
}

export interface DemoQueryResult<T = any> {
  data: T | null;
  error: DemoPostgrestError | null;
  count?: number | null;
}

export interface DemoRealtimePayload {
  schema: string;
  table: string;
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  new: RowRecord;
  old: RowRecord;
  commit_timestamp: string;
}

export interface DemoSyntheticSession {
  access_token: string;
  token_type: 'bearer';
  expires_at: number;
  user: {
    id: string;
    email: string;
    user_metadata: {
      full_name: string;
      store_name: string;
      is_demo: boolean;
    };
  };
}

type AuthEventName = 'SIGNED_IN' | 'SIGNED_OUT' | 'TOKEN_REFRESHED';
type AuthChangeCallback = (event: AuthEventName, session: DemoSyntheticSession | null) => void;

interface ChannelListener {
  event: '*' | 'INSERT' | 'UPDATE' | 'DELETE';
  table?: string;
  callback: (payload: DemoRealtimePayload) => void;
}

export interface DemoRealtimeChannel {
  name: string;
  on: (
    type: string,
    filter: { event?: string; schema?: string; table?: string },
    callback: (payload: DemoRealtimePayload) => void
  ) => DemoRealtimeChannel;
  subscribe: (statusCallback?: (status: string) => void) => DemoRealtimeChannel;
  unsubscribe: () => void;
}

const NUMERIC_ID_TABLES = new Set<string>([
  'products',
  'categories',
  'finishings',
  'customers',
  'suppliers',
  'employees',
  'expenses',
  'salaries',
  'attendance',
  'payroll_records',
  'inventory',
  'legacy_data',
  'legacy_expense',
  'legacy_receivables',
  'assets',
  'debts',
  'profiles',
]);

const STRING_UNIQUE_ID_TABLES = new Set<string>([
  'orders',
  'receivables',
  'purchases',
  'supplier_bills',
  'private_expenses',
  'owner_transactions',
  'cash_drawer_logs',
  'cash_transfers',
  'tenants',
  'activity_logs',
]);

const MAX_DEMO_ACTIVITY_LOGS = 300;

const deepClone = <T,>(value: T): T => {
  try {
    return JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return value;
  }
};

const canUseLocalStorage = (): boolean =>
  typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';

const buildSyntheticSession = (record: DemoSessionRecord | null): DemoSyntheticSession | null => {
  if (!record || !record.isActive) return null;
  return {
    access_token: `demo-token-${record.userId}`,
    token_type: 'bearer',
    expires_at: Math.floor(record.expiresAt / 1000),
    user: {
      id: record.userId,
      email: record.email,
      user_metadata: {
        full_name: record.ownerName,
        store_name: record.storeName,
        is_demo: true,
      },
    },
  };
};

const blobToDataUrl = (input: Blob | File | string): Promise<string> => {
  if (typeof input === 'string') {
    return Promise.resolve(input);
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file gambar lokal di mode demo.'));
    reader.readAsDataURL(input);
  });
};

type FilterFn = (row: RowRecord) => boolean;

class DemoQueryBuilder implements PromiseLike<DemoQueryResult<any>> {
  private operation: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
  private payload: any = null;
  private onConflictCols: string[] = [];
  private filters: FilterFn[] = [];
  private rangeSlice: { from: number; to: number } | null = null;
  private limitCount: number | null = null;
  private orderSpec: { column: string; ascending: boolean } | null = null;
  private returnMode: 'many' | 'single' | 'maybeSingle' = 'many';
  private includeExactCount = false;

  constructor(
    private readonly adapter: DemoSupabaseAdapterImpl,
    private readonly table: string
  ) {}

  select(_columns?: string, options?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }): this {
    // Jika dipanggil setelah insert/update/upsert, mempertahankan operasi mutasi
    if (options?.count) {
      this.includeExactCount = true;
    }
    return this;
  }

  insert(rows: RowRecord | RowRecord[]): this {
    this.operation = 'insert';
    this.payload = rows;
    return this;
  }

  update(patch: RowRecord): this {
    this.operation = 'update';
    this.payload = patch;
    return this;
  }

  upsert(rows: RowRecord | RowRecord[], options?: { onConflict?: string }): this {
    this.operation = 'upsert';
    this.payload = rows;
    this.onConflictCols = options?.onConflict
      ? options.onConflict.split(',').map((col) => col.trim()).filter(Boolean)
      : [];
    return this;
  }

  delete(): this {
    this.operation = 'delete';
    return this;
  }

  eq(column: string, value: any): this {
    this.filters.push((row) => row[column] === value);
    return this;
  }

  neq(column: string, value: any): this {
    this.filters.push((row) => row[column] !== value);
    return this;
  }

  in(column: string, values: any[]): this {
    const set = new Set(values);
    this.filters.push((row) => set.has(row[column]));
    return this;
  }

  is(column: string, value: any): this {
    this.filters.push((row) => (value === null ? row[column] === null || row[column] === undefined : row[column] === value));
    return this;
  }

  gte(column: string, value: any): this {
    this.filters.push((row) => {
      const rv = row[column];
      if (rv === null || rv === undefined) return false;
      if (typeof rv === 'number' && typeof value === 'number') return rv >= value;
      return String(rv) >= String(value);
    });
    return this;
  }

  lte(column: string, value: any): this {
    this.filters.push((row) => {
      const rv = row[column];
      if (rv === null || rv === undefined) return false;
      if (typeof rv === 'number' && typeof value === 'number') return rv <= value;
      return String(rv) <= String(value);
    });
    return this;
  }

  ilike(column: string, pattern: string): this {
    const cleanNeedle = String(pattern || '').replace(/^%+|%+$/g, '').toLowerCase();
    this.filters.push((row) => {
      if (!cleanNeedle) return true;
      return String(row[column] ?? '').toLowerCase().includes(cleanNeedle);
    });
    return this;
  }

  or(expression: string): this {
    const parts = String(expression || '')
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      this.filters.push((row) =>
        parts.some((part) => {
          const [col, op, ...rest] = part.split('.');
          const val = rest.join('.');
          if (!col || !op) return true;
          if (op === 'is' && val === 'null') return row[col] === null || row[col] === undefined;
          if (op === 'eq') return String(row[col] ?? '') === val;
          if (op === 'ilike') {
            const needle = val.replace(/^%+|%+$/g, '').toLowerCase();
            return !needle || String(row[col] ?? '').toLowerCase().includes(needle);
          }
          return true;
        })
      );
    }
    return this;
  }

  order(column: string, options?: { ascending?: boolean }): this {
    this.orderSpec = { column, ascending: options?.ascending !== false };
    return this;
  }

  range(from: number, to: number): this {
    this.rangeSlice = { from, to };
    return this;
  }

  limit(count: number): this {
    this.limitCount = count;
    return this;
  }

  single(): Promise<DemoQueryResult<any>> {
    this.returnMode = 'single';
    return this.execute();
  }

  maybeSingle(): Promise<DemoQueryResult<any>> {
    this.returnMode = 'maybeSingle';
    return this.execute();
  }

  then<TResult1 = DemoQueryResult<any>, TResult2 = never>(
    onfulfilled?: ((value: DemoQueryResult<any>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }

  private matchesFilters(row: RowRecord): boolean {
    return this.filters.every((fn) => fn(row));
  }

  private formatOutput(rows: RowRecord[], totalCount?: number): DemoQueryResult<any> {
    const countPatch = this.includeExactCount ? { count: totalCount ?? rows.length } : {};
    if (this.returnMode === 'single') {
      if (rows.length === 0) {
        return {
          data: null,
          error: { code: 'PGRST116', message: 'Data tidak ditemukan.' },
          ...countPatch,
        };
      }
      return { data: deepClone(rows[0]), error: null, ...countPatch };
    }
    if (this.returnMode === 'maybeSingle') {
      return { data: rows.length > 0 ? deepClone(rows[0]) : null, error: null, ...countPatch };
    }
    return { data: deepClone(rows), error: null, ...countPatch };
  }

  private async execute(): Promise<DemoQueryResult<any>> {
    return this.adapter.executeQuery(this.table, {
      operation: this.operation,
      payload: this.payload,
      onConflictCols: this.onConflictCols,
      matchesFilters: (row) => this.matchesFilters(row),
      rangeSlice: this.rangeSlice,
      limitCount: this.limitCount,
      orderSpec: this.orderSpec,
      formatOutput: (rows, totalCount) => this.formatOutput(rows, totalCount),
    });
  }
}

class DemoSupabaseAdapterImpl {
  private db: Record<string, RowRecord[]> | null = null;
  private fileStore: Record<string, string> | null = null;
  private authListeners = new Set<AuthChangeCallback>();
  private channelListeners = new Map<DemoRealtimeChannel, ChannelListener[]>();

  private loadDatabase(): Record<string, RowRecord[]> {
    if (this.db) return this.db;

    const activeSession = getDemoSession();
    if (canUseLocalStorage()) {
      try {
        const raw = window.localStorage.getItem(DEMO_DB_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Record<string, RowRecord[]>;
          if (parsed && typeof parsed === 'object') {
            this.db = parsed;
            return this.db;
          }
        }
      } catch {
        // fallback ke seed baru
      }
    }

    const seeded = createDemoSeedData(activeSession) as unknown as Record<string, RowRecord[]>;
    this.db = deepClone(seeded);
    this.persistDatabase();
    return this.db;
  }

  private persistDatabase(): void {
    if (!this.db || !canUseLocalStorage()) return;
    try {
      window.localStorage.setItem(DEMO_DB_STORAGE_KEY, JSON.stringify(this.db));
    } catch {
      // abaikan error quota localStorage
    }
  }

  private loadFileStore(): Record<string, string> {
    if (this.fileStore) return this.fileStore;
    if (canUseLocalStorage()) {
      try {
        const raw = window.localStorage.getItem(DEMO_FILES_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Record<string, string>;
          if (parsed && typeof parsed === 'object') {
            this.fileStore = parsed;
            return this.fileStore;
          }
        }
      } catch {
        // abaikan error parse
      }
    }
    this.fileStore = {};
    return this.fileStore;
  }

  private persistFileStore(): void {
    if (!this.fileStore || !canUseLocalStorage()) return;
    try {
      window.localStorage.setItem(DEMO_FILES_STORAGE_KEY, JSON.stringify(this.fileStore));
    } catch {
      // abaikan error quota
    }
  }

  private getTableRows(table: string): RowRecord[] {
    const db = this.loadDatabase();
    if (!Array.isArray(db[table])) {
      db[table] = [];
    }
    return db[table];
  }

  private nextNumericId(rows: RowRecord[]): number {
    let maxId = 0;
    for (const row of rows) {
      const numeric = Number(row.id);
      if (Number.isFinite(numeric) && numeric > maxId) {
        maxId = numeric;
      }
    }
    return maxId + 1;
  }

  private emitRealtime(
    table: string,
    eventType: 'INSERT' | 'UPDATE' | 'DELETE',
    newRow: RowRecord,
    oldRow: RowRecord
  ): void {
    const payload: DemoRealtimePayload = {
      schema: 'public',
      table,
      eventType,
      new: deepClone(newRow),
      old: deepClone(oldRow),
      commit_timestamp: new Date().toISOString(),
    };

    const deliver = () => {
      this.channelListeners.forEach((listeners) => {
        listeners.forEach((listener) => {
          const tableMatch = !listener.table || listener.table === table;
          const eventMatch = listener.event === '*' || listener.event === eventType;
          if (tableMatch && eventMatch) {
            try {
              listener.callback(deepClone(payload));
            } catch (err) {
              console.error('[DemoRealtime] Listener error:', err);
            }
          }
        });
      });
    };

    // Kirim secara async microtask agar urutan mirip callback Realtime produksi
    Promise.resolve().then(deliver);
  }

  private emitAuthChange(event: AuthEventName, session: DemoSyntheticSession | null): void {
    this.authListeners.forEach((cb) => {
      try {
        cb(event, session ? deepClone(session) : null);
      } catch (err) {
        console.error('[DemoAuth] Listener error:', err);
      }
    });
  }

  public resetInMemoryState(reseedForSession?: DemoSessionRecord | null): void {
    this.db = null;
    this.fileStore = null;
    if (reseedForSession) {
      const seeded = createDemoSeedData(reseedForSession) as unknown as Record<string, RowRecord[]>;
      this.db = deepClone(seeded);
      this.persistDatabase();
    }
  }

  public getDatabaseSnapshot(): DemoDatabaseState {
    return deepClone(this.loadDatabase()) as unknown as DemoDatabaseState;
  }

  public executeQuery(
    table: string,
    spec: {
      operation: 'select' | 'insert' | 'update' | 'upsert' | 'delete';
      payload: any;
      onConflictCols: string[];
      matchesFilters: (row: RowRecord) => boolean;
      rangeSlice: { from: number; to: number } | null;
      limitCount: number | null;
      orderSpec: { column: string; ascending: boolean } | null;
      formatOutput: (rows: RowRecord[], totalCount?: number) => DemoQueryResult<any>;
    }
  ): DemoQueryResult<any> {
    const rows = this.getTableRows(table);

    if (spec.operation === 'select') {
      let filtered = rows.filter(spec.matchesFilters);
      const totalMatched = filtered.length;
      if (spec.orderSpec) {
        const { column, ascending } = spec.orderSpec;
        filtered = [...filtered].sort((a, b) => {
          const av = a[column];
          const bv = b[column];
          if (av === bv) return 0;
          if (av === undefined || av === null) return ascending ? 1 : -1;
          if (bv === undefined || bv === null) return ascending ? -1 : 1;
          if (typeof av === 'number' && typeof bv === 'number') {
            return ascending ? av - bv : bv - av;
          }
          return ascending
            ? String(av).localeCompare(String(bv))
            : String(bv).localeCompare(String(av));
        });
      }
      if (spec.rangeSlice) {
        filtered = filtered.slice(spec.rangeSlice.from, spec.rangeSlice.to + 1);
      }
      if (spec.limitCount !== null) {
        filtered = filtered.slice(0, spec.limitCount);
      }
      return spec.formatOutput(filtered, totalMatched);
    }

    if (spec.operation === 'insert') {
      const items: RowRecord[] = Array.isArray(spec.payload) ? spec.payload : [spec.payload];
      const inserted: RowRecord[] = [];

      for (const rawItem of items) {
        const item = deepClone(rawItem || {});
        if (NUMERIC_ID_TABLES.has(table) && (item.id === undefined || item.id === null)) {
          item.id = this.nextNumericId(rows);
        }
        if (table === 'activity_logs') {
          if (!item.id) {
            item.id = `demo-act-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          }
          if (!item.created_at) {
            item.created_at = new Date().toISOString();
          }
        }

        if (
          STRING_UNIQUE_ID_TABLES.has(table) &&
          item.id !== undefined &&
          rows.some((existing) => existing.id === item.id)
        ) {
          return {
            data: null,
            error: {
              code: '23505',
              message: `duplicate key value violates unique constraint "${table}_pkey"`,
            },
          };
        }

        rows.push(item);
        inserted.push(item);
      }

      if (table === 'activity_logs' && rows.length > MAX_DEMO_ACTIVITY_LOGS) {
        rows.splice(0, rows.length - MAX_DEMO_ACTIVITY_LOGS);
      }

      this.persistDatabase();
      inserted.forEach((row) => this.emitRealtime(table, 'INSERT', row, {}));
      return spec.formatOutput(inserted);
    }

    if (table === 'activity_logs' && (spec.operation === 'update' || spec.operation === 'delete')) {
      return {
        data: null,
        error: {
          code: '42501',
          message: 'Log aktivitas bersifat append-only dan tidak dapat diubah atau dihapus.',
        },
      };
    }

    if (spec.operation === 'update') {
      const patch = deepClone(spec.payload || {});
      const updated: Array<{ prev: RowRecord; next: RowRecord }> = [];

      for (let i = 0; i < rows.length; i++) {
        if (spec.matchesFilters(rows[i])) {
          const prev = deepClone(rows[i]);
          const next = { ...prev, ...patch };
          rows[i] = next;
          updated.push({ prev, next });
        }
      }

      if (updated.length > 0) {
        this.persistDatabase();
        updated.forEach(({ prev, next }) => this.emitRealtime(table, 'UPDATE', next, prev));
      }

      return spec.formatOutput(updated.map((u) => u.next));
    }

    if (spec.operation === 'upsert') {
      const items: RowRecord[] = Array.isArray(spec.payload) ? spec.payload : [spec.payload];
      const conflictCols =
        spec.onConflictCols.length > 0
          ? spec.onConflictCols
          : table === 'app_settings'
          ? ['key']
          : table === 'app_sequences'
          ? ['name']
          : ['id'];

      const affected: Array<{ type: 'INSERT' | 'UPDATE'; prev: RowRecord; next: RowRecord }> = [];

      for (const rawItem of items) {
        const item = deepClone(rawItem || {});
        const matchIndex = rows.findIndex((existing) =>
          conflictCols.every((col) => item[col] !== undefined && existing[col] === item[col])
        );

        if (matchIndex >= 0) {
          const prev = deepClone(rows[matchIndex]);
          const next = { ...prev, ...item };
          rows[matchIndex] = next;
          affected.push({ type: 'UPDATE', prev, next });
        } else {
          if (NUMERIC_ID_TABLES.has(table) && (item.id === undefined || item.id === null)) {
            item.id = this.nextNumericId(rows);
          }
          rows.push(item);
          affected.push({ type: 'INSERT', prev: {}, next: item });
        }
      }

      this.persistDatabase();
      affected.forEach(({ type, prev, next }) => this.emitRealtime(table, type, next, prev));
      return spec.formatOutput(affected.map((a) => a.next));
    }

    if (spec.operation === 'delete') {
      const deleted: RowRecord[] = [];
      for (let i = rows.length - 1; i >= 0; i--) {
        if (spec.matchesFilters(rows[i])) {
          const [removed] = rows.splice(i, 1);
          deleted.push(removed);
        }
      }

      if (deleted.length > 0) {
        this.persistDatabase();
        deleted.reverse().forEach((row) => this.emitRealtime(table, 'DELETE', {}, row));
      }

      return spec.formatOutput(deleted);
    }

    return { data: null, error: { message: `Operasi ${spec.operation} tidak didukung.` } };
  }

  public from(table: string): DemoQueryBuilder {
    return new DemoQueryBuilder(this, table);
  }

  public async rpc(
    fnName: string,
    _params?: Record<string, any>
  ): Promise<DemoQueryResult<any>> {
    if (fnName === 'next_order_nota_number') {
      const sequences = this.getTableRows('app_sequences');
      const idx = sequences.findIndex((row) => row.name === 'order_nota');
      const currentSession = getDemoSession();
      const tenantId = currentSession?.tenantId || 'demo-tenant-ujicepat-v1';

      if (idx === -1) {
        const created = {
          tenant_id: tenantId,
          name: 'order_nota',
          prefix: 'DEMO-',
          current_value: 2,
        };
        sequences.push(created);
        this.persistDatabase();
        this.emitRealtime('app_sequences', 'INSERT', created, {});
        return {
          data: {
            nota_id: 'DEMO-00001',
            used_value: 1,
            next_value: 2,
            prefix: 'DEMO-',
          },
          error: null,
        };
      }

      const prev = deepClone(sequences[idx]);
      const prefix = String(prev.prefix || 'DEMO-');
      const usedValue = Number(prev.current_value) || 1;
      const nextValue = usedValue + 1;
      const nextRow = { ...prev, current_value: nextValue };
      sequences[idx] = nextRow;

      this.persistDatabase();
      this.emitRealtime('app_sequences', 'UPDATE', nextRow, prev);

      return {
        data: {
          nota_id: `${prefix}${String(usedValue).padStart(5, '0')}`,
          used_value: usedValue,
          next_value: nextValue,
          prefix,
        },
        error: null,
      };
    }

    return {
      data: null,
      error: { message: `RPC "${fnName}" tidak diaktifkan dalam mode demo lokal.` },
    };
  }

  public readonly auth = {
    getSession: async (): Promise<{
      data: { session: DemoSyntheticSession | null };
      error: DemoPostgrestError | null;
    }> => {
      const session = isDemoSessionActive() ? getDemoSession() : null;
      return {
        data: { session: buildSyntheticSession(session) },
        error: null,
      };
    },

    signInWithPassword: async ({
      email,
      password,
    }: {
      email: string;
      password: string;
    }): Promise<{
      data: { session: DemoSyntheticSession | null; user: DemoSyntheticSession['user'] | null };
      error: DemoPostgrestError | null;
    }> => {
      const validation = validateDemoLogin(email, password);
      if (!validation.ok || !validation.session) {
        return {
          data: { session: null, user: null },
          error: { message: validation.error || 'Login demo gagal.' },
        };
      }

      this.loadDatabase();
      const synthetic = buildSyntheticSession(validation.session);
      this.emitAuthChange('SIGNED_IN', synthetic);
      return {
        data: {
          session: synthetic,
          user: synthetic?.user || null,
        },
        error: null,
      };
    },

    signOut: async (): Promise<{ error: DemoPostgrestError | null }> => {
      endDemoSession();
      this.db = null;
      this.fileStore = null;
      this.emitAuthChange('SIGNED_OUT', null);
      return { error: null };
    },

    onAuthStateChange: (callback: AuthChangeCallback) => {
      this.authListeners.add(callback);
      return {
        data: {
          subscription: {
            unsubscribe: () => {
              this.authListeners.delete(callback);
            },
          },
        },
      };
    },
  };

  public readonly storage = {
    from: (bucket: string) => ({
      upload: async (
        path: string,
        fileBody: Blob | File | string,
        _options?: { contentType?: string; upsert?: boolean }
      ): Promise<DemoQueryResult<{ path: string }>> => {
        try {
          const dataUrl = await blobToDataUrl(fileBody);
          const files = this.loadFileStore();
          files[`${bucket}/${path}`] = dataUrl;
          this.persistFileStore();
          return { data: { path }, error: null };
        } catch (err: unknown) {
          const message =
            err instanceof Error ? err.message : 'Gagal menyimpan file lokal demo.';
          return { data: null, error: { message } };
        }
      },

      createSignedUrl: async (
        path: string,
        _expiresIn: number
      ): Promise<DemoQueryResult<{ signedUrl: string }>> => {
        const files = this.loadFileStore();
        const dataUrl = files[`${bucket}/${path}`];
        if (!dataUrl) {
          return {
            data: null,
            error: { message: 'File lokal demo tidak ditemukan.' },
          };
        }
        return {
          data: { signedUrl: dataUrl },
          error: null,
        };
      },

      getPublicUrl: (path: string) => {
        const files = this.loadFileStore();
        return {
          data: {
            publicUrl: files[`${bucket}/${path}`] || '',
          },
        };
      },

      remove: async (paths: string[]): Promise<DemoQueryResult<string[]>> => {
        const files = this.loadFileStore();
        paths.forEach((p) => {
          delete files[`${bucket}/${p}`];
        });
        this.persistFileStore();
        return { data: paths, error: null };
      },
    }),
  };

  public channel(name: string): DemoRealtimeChannel {
    const listeners: ChannelListener[] = [];
    const channelObj: DemoRealtimeChannel = {
      name,
      on: (_type, filter, callback) => {
        const normalizedEvent =
          filter.event === 'INSERT' || filter.event === 'UPDATE' || filter.event === 'DELETE'
            ? filter.event
            : '*';
        listeners.push({
          event: normalizedEvent,
          table: filter.table,
          callback,
        });
        return channelObj;
      },
      subscribe: (statusCallback) => {
        this.channelListeners.set(channelObj, listeners);
        if (statusCallback) {
          Promise.resolve().then(() => statusCallback('SUBSCRIBED'));
        }
        return channelObj;
      },
      unsubscribe: () => {
        this.channelListeners.delete(channelObj);
      },
    };
    return channelObj;
  }

  public removeChannel(channel: DemoRealtimeChannel): Promise<'ok'> {
    this.channelListeners.delete(channel);
    return Promise.resolve('ok');
  }
}

export type DemoSupabaseClient = DemoSupabaseAdapterImpl;

export const createDemoSupabaseClient = (): DemoSupabaseClient => {
  return new DemoSupabaseAdapterImpl();
};

export const demoSupabase: DemoSupabaseClient = createDemoSupabaseClient();

export const resetDemoDatabase = (session?: DemoSessionRecord | null): void => {
  demoSupabase.resetInMemoryState(session);
};
