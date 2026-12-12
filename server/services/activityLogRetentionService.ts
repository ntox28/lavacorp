import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  ActivityLogBranchRetentionItem,
  ActivityLogBranchRetentionOverride,
  ActivityLogPruneResponse,
  ActivityLogRetentionOverviewResponse,
  ActivityLogRetentionPolicy,
} from '../../types.js';

export const ACTIVITY_LOG_RETENTION_SETTINGS_KEY = 'activity_log_retention';
export const DEFAULT_ACTIVITY_LOG_AUTO_DELETE_ENABLED = true;
export const DEFAULT_ACTIVITY_LOG_RETENTION_DAYS = 7;
export const MIN_ACTIVITY_LOG_RETENTION_DAYS = 1;
export const MAX_ACTIVITY_LOG_RETENTION_DAYS = 365;

const PRUNE_BATCH_FETCH_SIZE = 500;
const PRUNE_DELETE_CHUNK_SIZE = 100;
const PRUNE_MAX_DELETE_PER_REQUEST = 2500;

// Auto-delete ringan & aman: hapus dalam batch kecil dengan jeda cooldown agar DB tidak terbebani
const AUTO_BRANCH_PRUNE_MAX_DELETE = 200;
const AUTO_BRANCH_COOLDOWN_CLEAN_MS = 30 * 60 * 1000; // 30 menit bila sudah bersih
const AUTO_BRANCH_COOLDOWN_DRAIN_MS = 5 * 60 * 1000;  // 5 menit bila masih ada sisa batch
const AUTO_ALL_PRUNE_MAX_DELETE = 400;
const AUTO_ALL_SWEEP_INTERVAL_MS = 30 * 60 * 1000;    // 30 menit
const AUTO_ALL_DRAIN_INTERVAL_MS = 5 * 60 * 1000;     // 5 menit bila masih ada sisa batch

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const branchSweepNextAllowedMs = new Map<string, number>();
const branchSweepInFlight = new Map<string, Promise<{ ok: boolean; skipped?: boolean; deletedCount: number; hasMore: boolean; tableMissing?: boolean }>>();
let allSweepNextAllowedMs = 0;
let allSweepInFlight: Promise<{ ok: boolean; skipped?: boolean; deletedCount: number; hasMore: boolean; tableMissing?: boolean }> | null = null;
let cachedTableMissingUntilMs = 0;

function isActivityLogTableMissingError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code || '').toUpperCase();
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (msg.includes('activity_logs') &&
      (msg.includes('does not exist') ||
        msg.includes('could not find') ||
        msg.includes('schema cache') ||
        msg.includes('relation')))
  );
}

export function clampRetentionDays(raw: unknown, fallback = DEFAULT_ACTIVITY_LOG_RETENTION_DAYS): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  const rounded = Math.round(num);
  return Math.min(MAX_ACTIVITY_LOG_RETENTION_DAYS, Math.max(MIN_ACTIVITY_LOG_RETENTION_DAYS, rounded));
}

export function validateRetentionDaysInput(raw: unknown): { ok: true; value: number } | { ok: false; error: string } {
  const num = Number(raw);
  if (!Number.isFinite(num) || !Number.isInteger(num)) {
    return {
      ok: false,
      error: `Masa simpan retensi harus berupa bilangan bulat antara ${MIN_ACTIVITY_LOG_RETENTION_DAYS} hingga ${MAX_ACTIVITY_LOG_RETENTION_DAYS} hari.`,
    };
  }
  if (num < MIN_ACTIVITY_LOG_RETENTION_DAYS || num > MAX_ACTIVITY_LOG_RETENTION_DAYS) {
    return {
      ok: false,
      error: `Masa simpan retensi harus antara ${MIN_ACTIVITY_LOG_RETENTION_DAYS} hingga ${MAX_ACTIVITY_LOG_RETENTION_DAYS} hari.`,
    };
  }
  return { ok: true, value: num };
}

export function normalizeRetentionPolicy(raw: unknown): ActivityLogRetentionPolicy {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const autoDeleteEnabled =
    typeof src.autoDeleteEnabled === 'boolean' ? src.autoDeleteEnabled : DEFAULT_ACTIVITY_LOG_AUTO_DELETE_ENABLED;
  const defaultRetentionDays = clampRetentionDays(src.defaultRetentionDays, DEFAULT_ACTIVITY_LOG_RETENTION_DAYS);

  const branchOverrides: Record<string, ActivityLogBranchRetentionOverride> = {};
  if (src.branchOverrides && typeof src.branchOverrides === 'object' && !Array.isArray(src.branchOverrides)) {
    for (const [branchId, val] of Object.entries(src.branchOverrides as Record<string, unknown>)) {
      if (!UUID_REGEX.test(branchId)) continue;
      if (typeof val === 'number') {
        branchOverrides[branchId] = {
          retentionDays: clampRetentionDays(val, defaultRetentionDays),
          updatedAt: null,
          updatedBy: null,
        };
      } else if (val && typeof val === 'object' && !Array.isArray(val)) {
        const ov = val as Record<string, unknown>;
        branchOverrides[branchId] = {
          retentionDays: clampRetentionDays(ov.retentionDays, defaultRetentionDays),
          updatedAt: typeof ov.updatedAt === 'string' ? ov.updatedAt : null,
          updatedBy: typeof ov.updatedBy === 'string' ? ov.updatedBy : null,
        };
      }
    }
  }

  return {
    autoDeleteEnabled,
    defaultRetentionDays,
    branchOverrides,
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt : null,
    updatedBy: typeof src.updatedBy === 'string' ? src.updatedBy : null,
    lastPruneAt: typeof src.lastPruneAt === 'string' ? src.lastPruneAt : null,
    lastPruneBy: typeof src.lastPruneBy === 'string' ? src.lastPruneBy : null,
    lastPruneDeletedCount:
      typeof src.lastPruneDeletedCount === 'number' && Number.isFinite(src.lastPruneDeletedCount)
        ? Math.max(0, Math.round(src.lastPruneDeletedCount))
        : 0,
    lastAutoPruneAt: typeof src.lastAutoPruneAt === 'string' ? src.lastAutoPruneAt : null,
    lastAutoPruneDeletedCount:
      typeof src.lastAutoPruneDeletedCount === 'number' && Number.isFinite(src.lastAutoPruneDeletedCount)
        ? Math.max(0, Math.round(src.lastAutoPruneDeletedCount))
        : 0,
  };
}

export async function loadActivityLogRetentionPolicy(
  adminClient: SupabaseClient
): Promise<ActivityLogRetentionPolicy> {
  const { data } = await adminClient
    .from('platform_settings')
    .select('value')
    .eq('key', ACTIVITY_LOG_RETENTION_SETTINGS_KEY)
    .maybeSingle();

  return normalizeRetentionPolicy(data?.value);
}

function getCutoffIsoForDays(days: number, nowMs = Date.now()): string {
  return new Date(nowMs - days * 86_400_000).toISOString();
}

async function deleteBranchExpiredBatch(
  adminClient: SupabaseClient,
  params: {
    tenantId: string;
    branchId: string;
    cutoffIso: string;
    maxDelete: number;
    fetchSize?: number;
    chunkSize?: number;
  }
): Promise<
  | { ok: true; deletedCount: number; batchesExecuted: number; hasMore: boolean }
  | { ok: false; tableMissing?: boolean; error: string }
> {
  const fetchSize = params.fetchSize ?? PRUNE_BATCH_FETCH_SIZE;
  const chunkSize = params.chunkSize ?? PRUNE_DELETE_CHUNK_SIZE;
  let deletedCount = 0;
  let batchesExecuted = 0;
  let reachedLimit = false;

  while (deletedCount < params.maxDelete) {
    const remainingQuota = params.maxDelete - deletedCount;
    const fetchLimit = Math.min(fetchSize, remainingQuota);

    // Selalu gunakan filter (tenant_id, branch_id, created_at) agar mengenai indeks idx_activity_logs_scope_created
    const { data: oldRows, error: fetchErr } = await adminClient
      .from('activity_logs')
      .select('id')
      .eq('tenant_id', params.tenantId)
      .eq('branch_id', params.branchId)
      .lt('created_at', params.cutoffIso)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(fetchLimit);

    if (fetchErr) {
      if (isActivityLogTableMissingError(fetchErr)) {
        return { ok: false, tableMissing: true, error: fetchErr.message };
      }
      return { ok: false, error: `Gagal membaca batch log lama cabang: ${fetchErr.message}` };
    }

    const ids = (oldRows || [])
      .map((r) => r.id)
      .filter((id): id is string => typeof id === 'string' && id.trim() !== '');

    if (ids.length === 0) {
      break;
    }

    for (let i = 0; i < ids.length; i += chunkSize) {
      const chunk = ids.slice(i, i + chunkSize);
      const { error: delErr } = await adminClient
        .from('activity_logs')
        .delete()
        .eq('tenant_id', params.tenantId)
        .eq('branch_id', params.branchId)
        .in('id', chunk);

      if (delErr) {
        return {
          ok: false,
          error: `Gagal menghapus batch log aktivitas (${deletedCount} baris sudah terhapus sebelum error): ${delErr.message}`,
        };
      }

      deletedCount += chunk.length;
      batchesExecuted += 1;
    }

    if (deletedCount >= params.maxDelete && ids.length >= fetchLimit) {
      reachedLimit = true;
      break;
    }
    if (ids.length < fetchLimit) {
      break;
    }
  }

  return { ok: true, deletedCount, batchesExecuted, hasMore: reachedLimit };
}

async function computeGlobalExpiredCount(
  adminClient: SupabaseClient,
  policy: ActivityLogRetentionPolicy,
  nowMs: number
): Promise<number> {
  const defaultCutoffIso = getCutoffIsoForDays(policy.defaultRetentionDays, nowMs);
  const { count: baseCount } = await adminClient
    .from('activity_logs')
    .select('id', { count: 'exact', head: true })
    .lt('created_at', defaultCutoffIso);

  let totalExpired = baseCount || 0;
  const overrideEntries = Object.entries(policy.branchOverrides);
  if (overrideEntries.length === 0) {
    return totalExpired;
  }

  const deltas = await Promise.all(
    overrideEntries.map(async ([branchId, ov]) => {
      if (ov.retentionDays === policy.defaultRetentionDays) return 0;
      const customCutoffIso = getCutoffIsoForDays(ov.retentionDays, nowMs);
      const [actualRes, defaultRes] = await Promise.all([
        adminClient
          .from('activity_logs')
          .select('id', { count: 'exact', head: true })
          .eq('branch_id', branchId)
          .lt('created_at', customCutoffIso),
        adminClient
          .from('activity_logs')
          .select('id', { count: 'exact', head: true })
          .eq('branch_id', branchId)
          .lt('created_at', defaultCutoffIso),
      ]);
      return (actualRes.count || 0) - (defaultRes.count || 0);
    })
  );

  for (const delta of deltas) {
    totalExpired += delta;
  }
  return Math.max(0, totalExpired);
}

export async function getActivityLogRetentionOverview(
  adminClient: SupabaseClient,
  options: {
    page: number;
    limit: number;
    search?: string;
    onlyCustom?: boolean;
  }
): Promise<{ ok: true; data: ActivityLogRetentionOverviewResponse } | { ok: false; status: number; error: string }> {
  const policy = await loadActivityLogRetentionPolicy(adminClient);

  const [tenantsRes, branchesRes] = await Promise.all([
    adminClient.from('tenants').select('id, name, plan, status'),
    adminClient
      .from('branches')
      .select('id, tenant_id, name, code, is_default, is_active, created_at')
      .order('is_default', { ascending: false })
      .order('created_at', { ascending: true }),
  ]);

  if (tenantsRes.error) {
    return { ok: false, status: 500, error: `Gagal memuat daftar tenant: ${tenantsRes.error.message}` };
  }
  if (branchesRes.error) {
    return { ok: false, status: 500, error: `Gagal memuat daftar cabang: ${branchesRes.error.message}` };
  }

  const tenantMap = new Map<string, { name: string; plan: string; status: string }>();
  for (const t of tenantsRes.data || []) {
    if (t?.id) {
      tenantMap.set(String(t.id), {
        name: String(t.name || 'Toko Tanpa Nama'),
        plan: String(t.plan || 'trial'),
        status: String(t.status || 'trial'),
      });
    }
  }

  const allBranches = (branchesRes.data || []).map((b) => {
    const tenant = tenantMap.get(String(b.tenant_id)) || {
      name: 'Tenant Tidak Dikenal',
      plan: 'trial',
      status: 'active',
    };
    const override = policy.branchOverrides[String(b.id)];
    return {
      branchId: String(b.id),
      branchName: String(b.name || 'Cabang'),
      branchCode: String(b.code || 'PUSAT'),
      isDefaultBranch: Boolean(b.is_default),
      isBranchActive: b.is_active !== false,
      tenantId: String(b.tenant_id),
      tenantName: tenant.name,
      tenantPlan: tenant.plan,
      tenantStatus: tenant.status,
      retentionDays: override ? override.retentionDays : policy.defaultRetentionDays,
      isCustomOverride: Boolean(override),
      overrideUpdatedAt: override?.updatedAt || null,
      overrideUpdatedBy: override?.updatedBy || null,
    };
  });

  const cleanSearch = String(options.search || '').trim().toLowerCase();
  const filteredBranches = allBranches.filter((item) => {
    if (options.onlyCustom && !item.isCustomOverride) return false;
    if (!cleanSearch) return true;
    return (
      item.tenantName.toLowerCase().includes(cleanSearch) ||
      item.branchName.toLowerCase().includes(cleanSearch) ||
      item.branchCode.toLowerCase().includes(cleanSearch) ||
      item.tenantId.toLowerCase().includes(cleanSearch) ||
      item.branchId.toLowerCase().includes(cleanSearch)
    );
  });

  const safeLimit = Math.min(30, Math.max(5, Math.floor(options.limit || 10)));
  const total = filteredBranches.length;
  const totalPages = Math.max(1, Math.ceil(total / safeLimit));
  const safePage = Math.min(totalPages, Math.max(1, Math.floor(options.page || 1)));
  const from = (safePage - 1) * safeLimit;
  const pageItems = filteredBranches.slice(from, from + safeLimit);

  const probeRes = await adminClient
    .from('activity_logs')
    .select('id', { count: 'exact', head: true });

  if (probeRes.error) {
    if (isActivityLogTableMissingError(probeRes.error)) {
      const zeroBranches: ActivityLogBranchRetentionItem[] = pageItems.map((b) => ({
        ...b,
        totalLogs: 0,
        expiredLogs: 0,
        oldestLogAt: null,
      }));
      return {
        ok: true,
        data: {
          policy,
          tableMissing: true,
          summary: {
            totalBranches: allBranches.length,
            customBranchCount: Object.keys(policy.branchOverrides).length,
            globalTotalLogs: 0,
            globalExpiredEstimate: 0,
          },
          branches: zeroBranches,
          pagination: {
            page: safePage,
            limit: safeLimit,
            total,
            totalPages,
          },
        },
      };
    }
    return {
      ok: false,
      status: 500,
      error: `Gagal memeriksa tabel activity_logs: ${probeRes.error.message}`,
    };
  }

  const nowMs = Date.now();
  const [globalExpiredEstimate, enrichedBranches] = await Promise.all([
    computeGlobalExpiredCount(adminClient, policy, nowMs),
    Promise.all(
      pageItems.map(async (b): Promise<ActivityLogBranchRetentionItem> => {
        const cutoffIso = getCutoffIsoForDays(b.retentionDays, nowMs);
        const [totalRes, expiredRes, oldestRes] = await Promise.all([
          adminClient
            .from('activity_logs')
            .select('id', { count: 'exact', head: true })
            .eq('tenant_id', b.tenantId)
            .eq('branch_id', b.branchId),
          adminClient
            .from('activity_logs')
            .select('id', { count: 'exact', head: true })
            .eq('tenant_id', b.tenantId)
            .eq('branch_id', b.branchId)
            .lt('created_at', cutoffIso),
          adminClient
            .from('activity_logs')
            .select('created_at')
            .eq('tenant_id', b.tenantId)
            .eq('branch_id', b.branchId)
            .order('created_at', { ascending: true })
            .limit(1)
            .maybeSingle(),
        ]);

        return {
          ...b,
          totalLogs: totalRes.count || 0,
          expiredLogs: expiredRes.count || 0,
          oldestLogAt: oldestRes.data?.created_at || null,
        };
      })
    ),
  ]);

  return {
    ok: true,
    data: {
      policy,
      tableMissing: false,
      summary: {
        totalBranches: allBranches.length,
        customBranchCount: Object.keys(policy.branchOverrides).length,
        globalTotalLogs: probeRes.count || 0,
        globalExpiredEstimate,
      },
      branches: enrichedBranches,
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages,
      },
    },
  };
}

export async function updateActivityLogRetentionPolicy(
  adminClient: SupabaseClient,
  params: {
    confirmed?: unknown;
    autoDeleteEnabled?: unknown;
    defaultRetentionDays?: unknown;
    branchId?: unknown;
    retentionDays?: unknown;
    actorEmail: string;
  }
): Promise<
  | { ok: true; before: ActivityLogRetentionPolicy; after: ActivityLogRetentionPolicy }
  | { ok: false; status: number; error: string }
> {
  if (params.confirmed !== true) {
    return {
      ok: false,
      status: 400,
      error: 'Konfirmasi persetujuan eksplisit dari Developer wajib diberikan sebelum mengubah aturan retensi.',
    };
  }

  const beforePolicy = await loadActivityLogRetentionPolicy(adminClient);
  const nextPolicy: ActivityLogRetentionPolicy = {
    ...beforePolicy,
    branchOverrides: { ...beforePolicy.branchOverrides },
  };
  const nowIso = new Date().toISOString();

  const hasAutoDeleteUpdate = params.autoDeleteEnabled !== undefined;
  const hasBranchUpdate = typeof params.branchId === 'string' && params.branchId.trim().length > 0;
  const hasDefaultUpdate = params.defaultRetentionDays !== undefined;

  if (!hasAutoDeleteUpdate && !hasBranchUpdate && !hasDefaultUpdate) {
    return {
      ok: false,
      status: 400,
      error: 'Tidak ada perubahan aturan retensi yang dikirim.',
    };
  }

  if (hasAutoDeleteUpdate) {
    if (typeof params.autoDeleteEnabled !== 'boolean') {
      return {
        ok: false,
        status: 400,
        error: 'Status auto-delete harus berupa nilai aktif/nonaktif (boolean).',
      };
    }
    nextPolicy.autoDeleteEnabled = params.autoDeleteEnabled;
  }

  if (hasDefaultUpdate) {
    const check = validateRetentionDaysInput(params.defaultRetentionDays);
    if (check.ok === false) {
      return { ok: false, status: 400, error: check.error };
    }
    nextPolicy.defaultRetentionDays = check.value;
  }

  if (hasBranchUpdate) {
    const branchId = String(params.branchId).trim();
    if (!UUID_REGEX.test(branchId)) {
      return { ok: false, status: 400, error: 'ID cabang tidak valid.' };
    }

    const { data: branchRow, error: branchErr } = await adminClient
      .from('branches')
      .select('id, name')
      .eq('id', branchId)
      .maybeSingle();

    if (branchErr) {
      return { ok: false, status: 500, error: `Gagal memvalidasi cabang: ${branchErr.message}` };
    }
    if (!branchRow) {
      return { ok: false, status: 404, error: 'Cabang tidak ditemukan.' };
    }

    if (params.retentionDays === null || params.retentionDays === '') {
      delete nextPolicy.branchOverrides[branchId];
    } else {
      const check = validateRetentionDaysInput(params.retentionDays);
      if (check.ok === false) {
        return { ok: false, status: 400, error: check.error };
      }
      if (check.value === nextPolicy.defaultRetentionDays) {
        delete nextPolicy.branchOverrides[branchId];
      } else {
        nextPolicy.branchOverrides[branchId] = {
          retentionDays: check.value,
          updatedAt: nowIso,
          updatedBy: params.actorEmail,
        };
      }
    }
  }

  nextPolicy.updatedAt = nowIso;
  nextPolicy.updatedBy = params.actorEmail;

  const { error: upsertErr } = await adminClient
    .from('platform_settings')
    .upsert(
      {
        key: ACTIVITY_LOG_RETENTION_SETTINGS_KEY,
        value: nextPolicy,
        updated_at: nowIso,
      },
      { onConflict: 'key' }
    );

  if (upsertErr) {
    return {
      ok: false,
      status: 500,
      error: `Gagal menyimpan pengaturan retensi log: ${upsertErr.message}`,
    };
  }

  // Reset cooldown agar perubahan auto-delete atau durasi segera dievaluasi pada siklus berikutnya
  branchSweepNextAllowedMs.clear();
  allSweepNextAllowedMs = 0;

  return { ok: true, before: beforePolicy, after: nextPolicy };
}

export async function pruneExpiredActivityLogsInBatches(
  adminClient: SupabaseClient,
  params: {
    confirmed?: unknown;
    branchId?: unknown;
    actorEmail: string;
  }
): Promise<{ ok: true; result: ActivityLogPruneResponse } | { ok: false; status: number; error: string }> {
  if (params.confirmed !== true) {
    return {
      ok: false,
      status: 400,
      error: 'Konfirmasi persetujuan eksplisit dari Developer wajib diberikan sebelum membersihkan log aktivitas.',
    };
  }

  const rawBranchId = typeof params.branchId === 'string' ? params.branchId.trim() : '';
  const isSingleBranch = Boolean(rawBranchId);
  if (isSingleBranch && !UUID_REGEX.test(rawBranchId)) {
    return { ok: false, status: 400, error: 'ID cabang tidak valid.' };
  }

  const policy = await loadActivityLogRetentionPolicy(adminClient);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // Pastikan tabel activity_logs tersedia
  const probeRes = await adminClient
    .from('activity_logs')
    .select('id', { count: 'exact', head: true });

  if (probeRes.error) {
    if (isActivityLogTableMissingError(probeRes.error)) {
      return {
        ok: true,
        result: {
          ok: true,
          scope: isSingleBranch ? 'branch' : 'all',
          branchId: isSingleBranch ? rawBranchId : null,
          deletedCount: 0,
          batchesExecuted: 0,
          remainingExpiredCount: 0,
          hasMore: false,
          processedBranches: 0,
          tableMissing: true,
          policy,
        },
      };
    }
    return {
      ok: false,
      status: 500,
      error: `Gagal mengakses tabel activity_logs: ${probeRes.error.message}`,
    };
  }

  let targetBranches: Array<{ id: string; tenantId: string; retentionDays: number }> = [];
  if (isSingleBranch) {
    const { data: singleBranchRow, error: singleBranchErr } = await adminClient
      .from('branches')
      .select('id, tenant_id')
      .eq('id', rawBranchId)
      .maybeSingle();

    if (singleBranchErr) {
      return { ok: false, status: 500, error: `Gagal memuat data cabang: ${singleBranchErr.message}` };
    }
    if (!singleBranchRow) {
      return { ok: false, status: 404, error: 'Cabang tidak ditemukan.' };
    }

    const ov = policy.branchOverrides[rawBranchId];
    targetBranches = [
      {
        id: rawBranchId,
        tenantId: String(singleBranchRow.tenant_id),
        retentionDays: ov ? ov.retentionDays : policy.defaultRetentionDays,
      },
    ];
  } else {
    const { data: branchRows, error: branchesErr } = await adminClient
      .from('branches')
      .select('id, tenant_id')
      .order('created_at', { ascending: true });

    if (branchesErr) {
      return {
        ok: false,
        status: 500,
        error: `Gagal memuat daftar cabang: ${branchesErr.message}`,
      };
    }

    targetBranches = (branchRows || []).map((b) => {
      const id = String(b.id);
      const ov = policy.branchOverrides[id];
      return {
        id,
        tenantId: String(b.tenant_id),
        retentionDays: ov ? ov.retentionDays : policy.defaultRetentionDays,
      };
    });
  }

  let deletedCount = 0;
  let batchesExecuted = 0;
  let processedBranches = 0;

  for (const target of targetBranches) {
    if (deletedCount >= PRUNE_MAX_DELETE_PER_REQUEST) {
      break;
    }

    const cutoffIso = getCutoffIsoForDays(target.retentionDays, nowMs);
    const batchRes = await deleteBranchExpiredBatch(adminClient, {
      tenantId: target.tenantId,
      branchId: target.id,
      cutoffIso,
      maxDelete: PRUNE_MAX_DELETE_PER_REQUEST - deletedCount,
      fetchSize: PRUNE_BATCH_FETCH_SIZE,
      chunkSize: PRUNE_DELETE_CHUNK_SIZE,
    });

    if (batchRes.ok === false) {
      return {
        ok: false,
        status: 500,
        error: batchRes.error,
      };
    }

    if (batchRes.deletedCount > 0) {
      deletedCount += batchRes.deletedCount;
      batchesExecuted += batchRes.batchesExecuted;
      processedBranches += 1;
    }
  }

  let remainingExpiredCount = 0;
  if (isSingleBranch) {
    const target = targetBranches[0];
    const cutoffIso = getCutoffIsoForDays(target.retentionDays, nowMs);
    const { count } = await adminClient
      .from('activity_logs')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', target.tenantId)
      .eq('branch_id', target.id)
      .lt('created_at', cutoffIso);
    remainingExpiredCount = count || 0;
  } else {
    remainingExpiredCount = await computeGlobalExpiredCount(adminClient, policy, nowMs);
  }

  const nextPolicy: ActivityLogRetentionPolicy = {
    ...policy,
    lastPruneAt: nowIso,
    lastPruneBy: params.actorEmail,
    lastPruneDeletedCount: deletedCount,
  };

  await adminClient
    .from('platform_settings')
    .upsert(
      {
        key: ACTIVITY_LOG_RETENTION_SETTINGS_KEY,
        value: nextPolicy,
        updated_at: nowIso,
      },
      { onConflict: 'key' }
    );

  return {
    ok: true,
    result: {
      ok: true,
      scope: isSingleBranch ? 'branch' : 'all',
      branchId: isSingleBranch ? rawBranchId : null,
      deletedCount,
      batchesExecuted,
      remainingExpiredCount,
      hasMore: remainingExpiredCount > 0 && deletedCount >= PRUNE_MAX_DELETE_PER_REQUEST,
      processedBranches,
      tableMissing: false,
      policy: nextPolicy,
    },
  };
}

/**
 * Pembersihan otomatis ringan untuk 1 cabang aktif (aman dipanggil dari jalur request/tick aplikasi
 * termasuk di lingkungan Serverless seperti Vercel). Menggunakan indeks (tenant_id, branch_id, created_at)
 * dan cooldown in-memory agar tidak membebani database.
 */
export async function runAutoRetentionSweepForBranch(
  adminClient: SupabaseClient,
  params: { tenantId: string; branchId: string }
): Promise<{ ok: boolean; skipped?: boolean; deletedCount: number; hasMore: boolean; tableMissing?: boolean }> {
  const nowMs = Date.now();
  if (nowMs < cachedTableMissingUntilMs) {
    return { ok: true, skipped: true, deletedCount: 0, hasMore: false, tableMissing: true };
  }

  const cacheKey = `${params.tenantId}:${params.branchId}`;
  const nextAllowed = branchSweepNextAllowedMs.get(cacheKey) || 0;
  if (nowMs < nextAllowed) {
    return { ok: true, skipped: true, deletedCount: 0, hasMore: false };
  }

  const existing = branchSweepInFlight.get(cacheKey);
  if (existing) {
    return existing;
  }

  const runPromise = (async () => {
    try {
      const policy = await loadActivityLogRetentionPolicy(adminClient);
      if (!policy.autoDeleteEnabled) {
        branchSweepNextAllowedMs.set(cacheKey, Date.now() + AUTO_BRANCH_COOLDOWN_CLEAN_MS);
        return { ok: true, skipped: true, deletedCount: 0, hasMore: false };
      }

      const ov = policy.branchOverrides[params.branchId];
      const retentionDays = ov ? ov.retentionDays : policy.defaultRetentionDays;
      const cutoffIso = getCutoffIsoForDays(retentionDays, Date.now());

      const batchRes = await deleteBranchExpiredBatch(adminClient, {
        tenantId: params.tenantId,
        branchId: params.branchId,
        cutoffIso,
        maxDelete: AUTO_BRANCH_PRUNE_MAX_DELETE,
        fetchSize: AUTO_BRANCH_PRUNE_MAX_DELETE,
        chunkSize: PRUNE_DELETE_CHUNK_SIZE,
      });

      if (batchRes.ok === false) {
        if (batchRes.tableMissing) {
          cachedTableMissingUntilMs = Date.now() + 60 * 60 * 1000;
          return { ok: true, skipped: true, deletedCount: 0, hasMore: false, tableMissing: true };
        }
        branchSweepNextAllowedMs.set(cacheKey, Date.now() + AUTO_BRANCH_COOLDOWN_DRAIN_MS);
        return { ok: false, deletedCount: 0, hasMore: false };
      }

      const cooldownMs = batchRes.hasMore ? AUTO_BRANCH_COOLDOWN_DRAIN_MS : AUTO_BRANCH_COOLDOWN_CLEAN_MS;
      branchSweepNextAllowedMs.set(cacheKey, Date.now() + cooldownMs);

      if (batchRes.deletedCount > 0) {
        const nowIso = new Date().toISOString();
        const nextPolicy: ActivityLogRetentionPolicy = {
          ...policy,
          lastAutoPruneAt: nowIso,
          lastAutoPruneDeletedCount: batchRes.deletedCount,
        };
        await adminClient
          .from('platform_settings')
          .upsert(
            {
              key: ACTIVITY_LOG_RETENTION_SETTINGS_KEY,
              value: nextPolicy,
              updated_at: nowIso,
            },
            { onConflict: 'key' }
          );
      }

      return {
        ok: true,
        deletedCount: batchRes.deletedCount,
        hasMore: batchRes.hasMore,
      };
    } catch {
      branchSweepNextAllowedMs.set(cacheKey, Date.now() + AUTO_BRANCH_COOLDOWN_DRAIN_MS);
      return { ok: false, deletedCount: 0, hasMore: false };
    } finally {
      branchSweepInFlight.delete(cacheKey);
    }
  })();

  branchSweepInFlight.set(cacheKey, runPromise);
  return runPromise;
}

/**
 * Pembersihan otomatis berkala lintas cabang untuk runtime server Node.js.
 * Menghapus maks 400 baris per putaran dalam chunk 100 baris agar tetap ringan.
 */
export async function runAutoRetentionSweepAllBranches(
  adminClient: SupabaseClient
): Promise<{ ok: boolean; skipped?: boolean; deletedCount: number; hasMore: boolean; tableMissing?: boolean }> {
  const nowMs = Date.now();
  if (nowMs < cachedTableMissingUntilMs) {
    return { ok: true, skipped: true, deletedCount: 0, hasMore: false, tableMissing: true };
  }
  if (nowMs < allSweepNextAllowedMs) {
    return { ok: true, skipped: true, deletedCount: 0, hasMore: false };
  }
  if (allSweepInFlight) {
    return allSweepInFlight;
  }

  allSweepInFlight = (async () => {
    try {
      const policy = await loadActivityLogRetentionPolicy(adminClient);
      if (!policy.autoDeleteEnabled) {
        allSweepNextAllowedMs = Date.now() + AUTO_ALL_SWEEP_INTERVAL_MS;
        return { ok: true, skipped: true, deletedCount: 0, hasMore: false };
      }

      const { data: branchRows, error: branchesErr } = await adminClient
        .from('branches')
        .select('id, tenant_id')
        .order('created_at', { ascending: true });

      if (branchesErr || !Array.isArray(branchRows)) {
        allSweepNextAllowedMs = Date.now() + AUTO_ALL_DRAIN_INTERVAL_MS;
        return { ok: false, deletedCount: 0, hasMore: false };
      }

      let deletedCount = 0;
      let anyHasMore = false;
      const runNowMs = Date.now();

      for (const b of branchRows) {
        if (deletedCount >= AUTO_ALL_PRUNE_MAX_DELETE) {
          anyHasMore = true;
          break;
        }
        const branchId = String(b.id);
        const tenantId = String(b.tenant_id);
        const ov = policy.branchOverrides[branchId];
        const retentionDays = ov ? ov.retentionDays : policy.defaultRetentionDays;
        const cutoffIso = getCutoffIsoForDays(retentionDays, runNowMs);

        const batchRes = await deleteBranchExpiredBatch(adminClient, {
          tenantId,
          branchId,
          cutoffIso,
          maxDelete: AUTO_ALL_PRUNE_MAX_DELETE - deletedCount,
          fetchSize: 200,
          chunkSize: PRUNE_DELETE_CHUNK_SIZE,
        });

        if (batchRes.ok === false) {
          if (batchRes.tableMissing) {
            cachedTableMissingUntilMs = Date.now() + 60 * 60 * 1000;
            return { ok: true, skipped: true, deletedCount: 0, hasMore: false, tableMissing: true };
          }
          allSweepNextAllowedMs = Date.now() + AUTO_ALL_DRAIN_INTERVAL_MS;
          return { ok: false, deletedCount, hasMore: true };
        }

        deletedCount += batchRes.deletedCount;
        if (batchRes.hasMore) {
          anyHasMore = true;
        }
      }

      allSweepNextAllowedMs = Date.now() + (anyHasMore ? AUTO_ALL_DRAIN_INTERVAL_MS : AUTO_ALL_SWEEP_INTERVAL_MS);

      const nowIso = new Date().toISOString();
      if (deletedCount > 0 || !policy.lastAutoPruneAt) {
        const nextPolicy: ActivityLogRetentionPolicy = {
          ...policy,
          lastAutoPruneAt: nowIso,
          lastAutoPruneDeletedCount: deletedCount,
        };
        await adminClient
          .from('platform_settings')
          .upsert(
            {
              key: ACTIVITY_LOG_RETENTION_SETTINGS_KEY,
              value: nextPolicy,
              updated_at: nowIso,
            },
            { onConflict: 'key' }
          );
      }

      return { ok: true, deletedCount, hasMore: anyHasMore };
    } catch {
      allSweepNextAllowedMs = Date.now() + AUTO_ALL_DRAIN_INTERVAL_MS;
      return { ok: false, deletedCount: 0, hasMore: false };
    } finally {
      allSweepInFlight = null;
    }
  })();

  return allSweepInFlight;
}
