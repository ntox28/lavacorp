import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';
import type { Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { BillingCycle, BillingProviderType } from './types.js';
import { getPaymentProvider } from './server/payments/providerFactory.js';
import {
  approveInvoicePayment,
  confirmManualWhatsappProof,
  createInvoiceAndCharge,
  getActivePlans,
  getBillingPlatformConfigs,
  mapPlanRow,
  processVerifiedWebhook,
  rejectManualInvoice,
  submitManualTransferProof,
  writeAdminAuditLog,
} from './server/services/subscriptionService.js';
import {
  ACTIVE_APP_SETTINGS_KEYS,
  BACKUP_TABLE_SPEC_MAP,
  IMPORTABLE_TABLES_ALLOWLIST,
  RESET_ORDER_TABLES,
  coerceColumnValue,
} from './shared/backupImportSchema.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load local .env files reliably across Node 18/20/22+ & Windows/Linux (matches Vite .env.local > .env precedence)
function loadLocalEnvFile(filePath: string): boolean {
  if (!fs.existsSync(filePath)) return false;
  try {
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    for (const rawLine of raw.split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const cleanLine = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
      const eqIdx = cleanLine.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = cleanLine.slice(0, eqIdx).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

      let value = cleanLine.slice(eqIdx + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
        (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
      ) {
        value = value.slice(1, -1);
      } else {
        const commentIdx = value.indexOf(' #');
        if (commentIdx !== -1) {
          value = value.slice(0, commentIdx).trim();
        }
      }

      if (process.env[key] === undefined || process.env[key] === '') {
        process.env[key] = value;
      }
    }
    return true;
  } catch (err) {
    console.warn(`[Env] Gagal membaca ${path.basename(filePath)}:`, err instanceof Error ? err.message : err);
    return false;
  }
}

const loadedEnvLocal = loadLocalEnvFile(path.resolve(__dirname, '.env.local'));
const loadedEnvDefault = loadLocalEnvFile(path.resolve(__dirname, '.env'));

const ALLOWED_ROLES = new Set(['Kasir', 'Office', 'Produksi', 'Admin']);
const ALLOWED_TENANT_PLANS = new Set(['trial', 'basic', 'pro', 'enterprise']);
const ALLOWED_TENANT_STATUSES = new Set(['trial', 'active', 'past_due', 'suspended']);
const DEFAULT_SUPER_ADMIN_EMAILS = ['antokbosok@gmail.com'];
const DEFAULT_PLATFORM_BRANDING = {
  platformName: 'Aplikasi Digital Printing',
  platformSlogan: 'Sistem POS & Produksi Percetakan',
  platformLogoUrl: '',
  supportContact: '',
};
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cleanEnvValue(value: string | undefined): string {
  const trimmed = (value || '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function getSuperAdminEmails(): Set<string> {
  const raw = cleanEnvValue(process.env.SUPER_ADMIN_EMAILS);
  const parsed = raw
    ? raw
        .split(',')
        .map((email) => cleanEnvValue(email).toLowerCase())
        .filter((email) => EMAIL_REGEX.test(email))
    : DEFAULT_SUPER_ADMIN_EMAILS;
  return new Set(parsed.length > 0 ? parsed : DEFAULT_SUPER_ADMIN_EMAILS);
}

function isSafePlatformLogoUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.length > 400_000) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) return true;
  if (/^data:image\/svg\+xml(;charset=utf-8)?[,;]/i.test(trimmed)) {
    const decoded = (() => {
      try {
        return decodeURIComponent(trimmed);
      } catch {
        return trimmed;
      }
    })();
    if (/<script\b|\son[a-z]+\s*=|javascript:/i.test(decoded)) {
      return false;
    }
    return true;
  }
  return false;
}

function parseOptionalIsoTimestamp(value: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (value === undefined || value === null || value === '') {
    return { ok: true, value: null };
  }
  if (typeof value !== 'string') {
    return { ok: false, error: 'Format tanggal tidak valid.' };
  }
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, value: null };
  // Jika format YYYY-MM-DD, jadikan akhir hari UTC agar inklusif
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T23:59:59.000Z` : trimmed;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    return { ok: false, error: 'Format tanggal masa aktif tidak valid.' };
  }
  return { ok: true, value: parsed.toISOString() };
}

function inspectServiceRoleKey(key: string): { configured: boolean; isWrongAnonKey: boolean } {
  const trimmed = key.trim();
  if (!trimmed) return { configured: false, isWrongAnonKey: false };
  const parts = trimmed.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as { role?: string };
      if (payload?.role === 'anon') {
        return { configured: true, isWrongAnonKey: true };
      }
    } catch {
      // Non-JWT or custom key format; allow client to validate
    }
  }
  return { configured: true, isWrongAnonKey: false };
}

function getSupabaseAdmin(): { client: SupabaseClient | null; reason?: string } {
  const supabaseUrl = cleanEnvValue(process.env.SUPABASE_URL) || cleanEnvValue(process.env.VITE_SUPABASE_URL);
  const serviceRoleKey = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (!supabaseUrl || !serviceRoleKey) {
    return {
      client: null,
      reason: 'Layanan server belum dikonfigurasi lengkap. Silakan hubungi tim developer.',
    };
  }
  const keyCheck = inspectServiceRoleKey(serviceRoleKey);
  if (keyCheck.isWrongAnonKey) {
    return {
      client: null,
      reason: 'Kunci akses server belum sesuai. Silakan hubungi tim developer.',
    };
  }
  return {
    client: createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    }),
  };
}

async function authenticateTenantAdmin(
  req: Request,
  res: Response,
  options?: { allowSuspended?: boolean }
) {
  const { client: adminClient, reason } = getSupabaseAdmin();
  if (!adminClient) {
    res.status(503).json({
      error: reason || 'Server belum terkonfigurasi untuk manajemen akun tim.',
    });
    return null;
  }

  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Token otentikasi tidak ditemukan. Silakan masuk ulang.' });
    return null;
  }

  const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
  if (userErr || !userData?.user) {
    res.status(401).json({ error: `Sesi login tidak valid atau telah berakhir (${userErr?.message || 'unauthorized'}).` });
    return null;
  }

  const { data: callerProfile, error: profErr } = await adminClient
    .from('profiles')
    .select('id, uuid, tenant_id, branch_id, name, level')
    .eq('uuid', userData.user.id)
    .maybeSingle();

  if (profErr) {
    res.status(500).json({ error: `Gagal membaca profil admin: ${profErr.message}` });
    return null;
  }

  if (!callerProfile) {
    res.status(403).json({ error: 'Profil pengguna tidak ditemukan.' });
    return null;
  }

  if (callerProfile.level !== 'Admin') {
    res.status(403).json({ error: 'Hanya Admin/Owner yang dapat mengelola operasi ini.' });
    return null;
  }

  let effectiveTenantId = callerProfile.tenant_id as string | null;
  let tenant: {
    id: string;
    name: string;
    plan: string;
    status: string;
    max_users: number | null;
    max_branches?: number | null;
    trial_ends_at?: string | null;
    current_period_end?: string | null;
    past_due_since?: string | null;
    grace_period_ends_at?: string | null;
    auto_renew?: boolean;
    cancelled_at?: string | null;
    cancel_at_period_end?: boolean;
  } | null = null;

  if (effectiveTenantId) {
    const { data: tenantRow } = await adminClient
      .from('tenants')
      .select(
        'id, name, plan, status, max_users, max_branches, trial_ends_at, current_period_end, past_due_since, grace_period_ends_at, auto_renew, cancelled_at, cancel_at_period_end'
      )
      .eq('id', effectiveTenantId)
      .maybeSingle();
    tenant = tenantRow;
  }

  // Self-heal jika admin lama belum memiliki baris tenant
  if (!tenant) {
    const fallbackStoreName = String(
      userData.user.user_metadata?.store_name || callerProfile.name || 'Percetakan Anda'
    ).trim() || 'Percetakan Anda';
    const trialEndsAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const { data: createdTenant, error: createTenantErr } = await adminClient
      .from('tenants')
      .insert({
        name: fallbackStoreName,
        owner_user_id: userData.user.id,
        plan: 'trial',
        status: 'trial',
        trial_ends_at: trialEndsAt,
        max_users: 4,
        max_branches: 1,
      })
      .select(
        'id, name, plan, status, max_users, max_branches, trial_ends_at, current_period_end, past_due_since, grace_period_ends_at, auto_renew, cancelled_at, cancel_at_period_end'
      )
      .single();

    if (createTenantErr || !createdTenant) {
      res.status(403).json({
        error: `Workspace toko tidak ditemukan dan gagal dibuat otomatis: ${createTenantErr?.message || 'periksa skema tabel tenants'}.`,
      });
      return null;
    }

    effectiveTenantId = createdTenant.id;
    tenant = createdTenant;

    const { data: defaultBranch } = await adminClient
      .from('branches')
      .upsert(
        {
          tenant_id: effectiveTenantId,
          name: 'Cabang Pusat',
          code: 'PUSAT',
          is_default: true,
          is_active: true,
        },
        { onConflict: 'tenant_id,code' }
      )
      .select('id')
      .maybeSingle();

    await adminClient
      .from('profiles')
      .update({
        tenant_id: effectiveTenantId,
        ...(defaultBranch?.id ? { branch_id: defaultBranch.id } : {}),
      })
      .eq('uuid', userData.user.id);
  }

  if (tenant.status === 'suspended' && !options?.allowSuspended) {
    res.status(403).json({ error: 'Workspace sedang dinonaktifkan. Buka menu Paket & Langganan untuk mengaktifkan kembali.' });
    return null;
  }

  return {
    adminClient,
    callerUser: userData.user,
    callerProfile: { ...callerProfile, tenant_id: effectiveTenantId! },
    tenant,
  };
}

async function authenticateSuperAdmin(req: Request, res: Response) {
  const { client: adminClient, reason } = getSupabaseAdmin();
  if (!adminClient) {
    res.status(503).json({
      error: reason || 'Server belum memiliki SUPABASE_SERVICE_ROLE_KEY untuk kontrol SaaS.',
    });
    return null;
  }

  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Token otentikasi tidak ditemukan. Silakan masuk ulang.' });
    return null;
  }

  const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
  if (userErr || !userData?.user) {
    res.status(401).json({ error: `Sesi login tidak valid atau telah berakhir (${userErr?.message || 'unauthorized'}).` });
    return null;
  }

  const callerEmail = (userData.user.email || '').trim().toLowerCase();
  const allowlist = getSuperAdminEmails();
  if (!callerEmail || !allowlist.has(callerEmail)) {
    res.status(403).json({ error: 'Akses ditolak. Akun Anda bukan Super Admin platform.' });
    return null;
  }

  return {
    adminClient,
    callerUser: userData.user,
    callerEmail,
  };
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '4mb' }));

  app.use((_req: Request, res: Response, next) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet');
    next();
  });

  app.get('/robots.txt', (_req: Request, res: Response) => {
    res.type('text/plain').send('User-agent: *\nDisallow: /\n');
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    const supabaseUrl = cleanEnvValue(process.env.SUPABASE_URL) || cleanEnvValue(process.env.VITE_SUPABASE_URL);
    const serviceRoleKey = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
    const keyCheck = inspectServiceRoleKey(serviceRoleKey);
    res.json({
      ok: true,
      teamAdminReady: Boolean(supabaseUrl && keyCheck.configured && !keyCheck.isWrongAnonKey),
      keyRoleValid: !keyCheck.isWrongAnonKey,
    });
  });

  // Katalog paket publik (read-only) untuk halaman pengenalan & permintaan demo (/register)
  app.get('/api/public/plans', async (_req: Request, res: Response) => {
    const fallbackPlans = [
      {
        code: 'trial',
        name: 'Trial',
        description: 'Uji coba gratis 1 hari penuh untuk mencoba seluruh fitur POS, produksi, piutang, dan laporan.',
        priceMonthly: 0,
        maxBranches: 1,
        maxUsersPerBranch: 4,
        enforceOnePerRole: true,
        isPurchasable: false,
      },
      {
        code: 'basic',
        name: 'Basic',
        description: 'Cocok untuk 1 cabang percetakan dengan tim inti (4 akun: 1 Admin, 1 Kasir, 1 Office, 1 Produksi).',
        priceMonthly: 299000,
        maxBranches: 1,
        maxUsersPerBranch: 4,
        enforceOnePerRole: true,
        isPurchasable: true,
      },
      {
        code: 'pro',
        name: 'Pro',
        description: 'Untuk percetakan berkembang dengan hingga 3 cabang dan manajemen tim per cabang.',
        priceMonthly: 499000,
        maxBranches: 3,
        maxUsersPerBranch: 15,
        enforceOnePerRole: false,
        isPurchasable: true,
      },
      {
        code: 'enterprise',
        name: 'Enterprise',
        description: 'Skala penuh hingga 5 cabang dan kapasitas tim besar di setiap cabang.',
        priceMonthly: 999000,
        maxBranches: 5,
        maxUsersPerBranch: 30,
        enforceOnePerRole: false,
        isPurchasable: true,
      },
    ];

    try {
      const { client: adminClient } = getSupabaseAdmin();
      if (!adminClient) {
        return res.json({ plans: fallbackPlans });
      }
      const plans = await getActivePlans(adminClient);
      const activePlans = plans
        .filter((p) => p.isActive)
        .map((p) => ({
          code: p.code,
          name: p.name,
          description: p.description,
          priceMonthly: p.priceMonthly,
          maxBranches: p.maxBranches,
          maxUsersPerBranch: p.maxUsersPerBranch,
          enforceOnePerRole: p.enforceOnePerRole,
          isPurchasable: p.isPurchasable,
        }));
      return res.json({ plans: activePlans.length > 0 ? activePlans : fallbackPlans });
    } catch {
      return res.json({ plans: fallbackPlans });
    }
  });

  // Owner/Admin membuat akun tim (email + password langsung) untuk tenant-nya
  app.post('/api/team/create-member', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res);
      if (!ctx) return;
      const { adminClient, callerProfile, tenant } = ctx;

      const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';
      const rawLevel = typeof req.body?.level === 'string' ? req.body.level.trim() : '';
      const rawPosition = typeof req.body?.position === 'string' ? req.body.position.trim().slice(0, 50) : '';
      const rawBranchId = typeof req.body?.branchId === 'string' ? req.body.branchId.trim() : '';

      if (!rawName || rawName.length > 80) {
        return res.status(400).json({ error: 'Nama anggota tim wajib diisi (maks 80 karakter).' });
      }
      if (!EMAIL_REGEX.test(rawEmail)) {
        return res.status(400).json({ error: 'Format email tidak valid.' });
      }
      if (rawPassword.length < 6 || rawPassword.length > 128) {
        return res.status(400).json({ error: 'Password minimal 6 karakter.' });
      }
      if (!ALLOWED_ROLES.has(rawLevel)) {
        return res.status(400).json({ error: 'Role tidak valid. Pilih Kasir, Office, Produksi, atau Admin.' });
      }

      // Resolusi & validasi branch_id milik tenant (Cara A)
      let targetBranchId = rawBranchId;
      if (targetBranchId) {
        if (!UUID_REGEX.test(targetBranchId)) {
          return res.status(400).json({ error: 'ID cabang tidak valid.' });
        }
        const { data: branchRow } = await adminClient
          .from('branches')
          .select('id, is_active')
          .eq('id', targetBranchId)
          .eq('tenant_id', callerProfile.tenant_id)
          .maybeSingle();
        if (!branchRow || !branchRow.is_active) {
          return res.status(400).json({ error: 'Cabang tidak ditemukan atau tidak aktif di toko Anda.' });
        }
      } else {
        const { data: defaultBranch } = await adminClient
          .from('branches')
          .select('id')
          .eq('tenant_id', callerProfile.tenant_id)
          .eq('is_active', true)
          .order('is_default', { ascending: false })
          .order('created_at', { ascending: true })
          .limit(1)
          .maybeSingle();
        if (!defaultBranch?.id) {
          return res.status(400).json({ error: 'Cabang default workspace tidak ditemukan.' });
        }
        targetBranchId = defaultBranch.id;
      }

      // Cek aturan paket (Trial & Basic: 1 akun per role; Pro/Enterprise: kuota per cabang)
      const planCode = String(tenant.plan || 'trial').toLowerCase();
      const { data: planRow } = await adminClient
        .from('subscription_plans')
        .select('max_users_per_branch, enforce_one_per_role')
        .eq('code', planCode)
        .maybeSingle();

      const enforceOnePerRole = planRow ? Boolean(planRow.enforce_one_per_role) : ['trial', 'basic'].includes(planCode);
      const maxUsersPerBranch = planRow ? Number(planRow.max_users_per_branch) : Number(tenant.max_users || 4);

      if (enforceOnePerRole) {
        const { data: sameRoleProfile } = await adminClient
          .from('profiles')
          .select('id')
          .eq('tenant_id', callerProfile.tenant_id)
          .eq('level', rawLevel)
          .maybeSingle();
        if (sameRoleProfile) {
          return res.status(403).json({
            error: `Paket ${planCode.toUpperCase()} hanya mengizinkan maksimal 1 akun untuk role ${rawLevel}.`,
          });
        }
      }

      const { count: branchUserCount, error: countErr } = await adminClient
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', callerProfile.tenant_id)
        .eq('branch_id', targetBranchId);

      if (!countErr && typeof branchUserCount === 'number' && branchUserCount >= maxUsersPerBranch) {
        return res.status(403).json({
          error: `Batas kuota tim cabang (${maxUsersPerBranch} akun) pada paket ${planCode.toUpperCase()} telah tercapai.`,
        });
      }

      const { data: existingMember } = await adminClient
        .from('profiles')
        .select('id')
        .eq('tenant_id', callerProfile.tenant_id)
        .eq('email', rawEmail)
        .maybeSingle();

      if (existingMember) {
        return res.status(400).json({ error: 'Email tersebut sudah terdaftar sebagai anggota tim di toko Anda.' });
      }

      const { data: createdAuth, error: createAuthErr } = await adminClient.auth.admin.createUser({
        email: rawEmail,
        password: rawPassword,
        email_confirm: true,
        user_metadata: {
          full_name: rawName,
          tenant_id: callerProfile.tenant_id,
          branch_id: targetBranchId,
          role: rawLevel,
        },
      });

      if (createAuthErr || !createdAuth?.user) {
        const msg = createAuthErr?.message || 'Gagal membuat akun login.';
        const lower = msg.toLowerCase();
        console.error('[TeamCreateMember] Auth error:', msg);
        const friendly = lower.includes('already') || lower.includes('registered')
          ? 'Email tersebut sudah terdaftar di sistem login. Gunakan email lain.'
          : lower.includes('not allowed') || lower.includes('invalid api key') || lower.includes('unauthorized')
            ? 'Konfigurasi kunci server ditolak. Silakan hubungi tim developer.'
            : lower.includes('database error')
              ? 'Gagal memproses pembuatan akun tim di server. Silakan hubungi tim developer.'
              : msg;
        return res.status(400).json({ error: friendly });
      }

      const newUserId = createdAuth.user.id;
      const { data: insertedProfile, error: profileInsertErr } = await adminClient
        .from('profiles')
        .upsert(
          {
            uuid: newUserId,
            tenant_id: callerProfile.tenant_id,
            branch_id: targetBranchId,
            name: rawName,
            level: rawLevel,
            position: rawPosition || null,
            email: rawEmail,
          },
          { onConflict: 'uuid' }
        )
        .select('id, uuid, tenant_id, branch_id, name, level, position, email')
        .single();

      if (profileInsertErr || !insertedProfile) {
        await adminClient.auth.admin.deleteUser(newUserId);
        return res.status(403).json({
          error: profileInsertErr?.message || 'Gagal menyimpan profil tim karena batasan kuota.',
        });
      }

      return res.status(201).json({
        profile: {
          id: insertedProfile.uuid,
          name: insertedProfile.name,
          level: insertedProfile.level,
          position: insertedProfile.position || undefined,
          email: insertedProfile.email || rawEmail,
          tenantId: insertedProfile.tenant_id,
          branchId: insertedProfile.branch_id || targetBranchId,
        },
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
      return res.status(500).json({ error: msg });
    }
  });

  // Owner/Admin reset password anggota tim di tenant yang sama
  app.post('/api/team/reset-password', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res);
      if (!ctx) return;
      const { adminClient, callerProfile } = ctx;

      const targetUserId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

      if (!UUID_REGEX.test(targetUserId)) {
        return res.status(400).json({ error: 'ID pengguna tidak valid.' });
      }
      if (newPassword.length < 6 || newPassword.length > 128) {
        return res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
      }

      const { data: targetProfile, error: targetErr } = await adminClient
        .from('profiles')
        .select('uuid, tenant_id')
        .eq('uuid', targetUserId)
        .eq('tenant_id', callerProfile.tenant_id)
        .single();

      if (targetErr || !targetProfile) {
        return res.status(404).json({ error: 'Anggota tim tidak ditemukan di toko Anda.' });
      }

      const { error: updateErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
        password: newPassword,
      });

      if (updateErr) {
        return res.status(400).json({ error: updateErr.message });
      }

      return res.json({ ok: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
      return res.status(500).json({ error: msg });
    }
  });

  // Owner/Admin menghapus anggota tim dari tenant yang sama
  app.post('/api/team/delete-member', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res);
      if (!ctx) return;
      const { adminClient, callerUser, callerProfile } = ctx;

      const targetUserId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
      if (!UUID_REGEX.test(targetUserId)) {
        return res.status(400).json({ error: 'ID pengguna tidak valid.' });
      }
      if (targetUserId === callerUser.id) {
        return res.status(400).json({ error: 'Anda tidak dapat menghapus akun Anda sendiri.' });
      }

      const { data: targetProfile, error: targetErr } = await adminClient
        .from('profiles')
        .select('uuid, tenant_id')
        .eq('uuid', targetUserId)
        .eq('tenant_id', callerProfile.tenant_id)
        .single();

      if (targetErr || !targetProfile) {
        return res.status(404).json({ error: 'Anggota tim tidak ditemukan di toko Anda.' });
      }

      const { error: delProfileErr } = await adminClient
        .from('profiles')
        .delete()
        .eq('uuid', targetUserId)
        .eq('tenant_id', callerProfile.tenant_id);

      if (delProfileErr) {
        return res.status(500).json({ error: delProfileErr.message });
      }

      const { error: delAuthErr } = await adminClient.auth.admin.deleteUser(targetUserId);
      if (delAuthErr) {
        return res.status(500).json({ error: delAuthErr.message });
      }

      return res.json({ ok: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
      return res.status(500).json({ error: msg });
    }
  });

  // ============================================================================
  // MANAJEMEN CABANG (BRANCHES) PER-TENANT
  // ============================================================================
  app.get('/api/branches', async (req: Request, res: Response) => {
    try {
      const { client: adminClient, reason } = getSupabaseAdmin();
      if (!adminClient) return res.status(503).json({ error: reason || 'Server belum terkonfigurasi.' });
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!token) return res.status(401).json({ error: 'Token otentikasi tidak ditemukan.' });

      const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
      if (userErr || !userData?.user) return res.status(401).json({ error: 'Sesi login tidak valid.' });

      const { data: callerProfile } = await adminClient
        .from('profiles')
        .select('tenant_id')
        .eq('uuid', userData.user.id)
        .maybeSingle();
      if (!callerProfile?.tenant_id) return res.status(403).json({ error: 'Workspace tenant tidak ditemukan.' });

      const [branchesRes, profilesRes] = await Promise.all([
        adminClient
          .from('branches')
          .select('*')
          .eq('tenant_id', callerProfile.tenant_id)
          .order('is_default', { ascending: false })
          .order('created_at', { ascending: true }),
        adminClient
          .from('profiles')
          .select('branch_id')
          .eq('tenant_id', callerProfile.tenant_id),
      ]);

      const counts = new Map<string, number>();
      for (const p of profilesRes.data || []) {
        if (p.branch_id) counts.set(p.branch_id, (counts.get(p.branch_id) || 0) + 1);
      }

      const branches = (branchesRes.data || []).map((b) => ({
        id: b.id,
        tenantId: b.tenant_id,
        name: b.name,
        code: b.code,
        address: b.address || '',
        phone: b.phone || '',
        isDefault: Boolean(b.is_default),
        isActive: Boolean(b.is_active),
        createdAt: b.created_at,
        userCount: counts.get(b.id) || 0,
      }));

      return res.json({ branches });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  app.post('/api/branches', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: false });
      if (!ctx) return;
      const { adminClient, callerProfile } = ctx;

      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const rawCode = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
      const code = rawCode.replace(/[^A-Z0-9_-]/g, '').slice(0, 20);
      const address = typeof req.body?.address === 'string' ? req.body.address.trim().slice(0, 250) : '';
      const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 40) : '';

      if (!name || name.length > 80) {
        return res.status(400).json({ error: 'Nama cabang wajib diisi (maks 80 karakter).' });
      }
      if (!code || code.length < 2) {
        return res.status(400).json({ error: 'Kode cabang wajib diisi (2-20 huruf/angka, contoh: CBG02).' });
      }

      const { data: created, error: createErr } = await adminClient
        .from('branches')
        .insert({
          tenant_id: callerProfile.tenant_id,
          name,
          code,
          address,
          phone,
          is_default: false,
          is_active: true,
        })
        .select('*')
        .single();

      if (createErr || !created) {
        const msg = createErr?.message || 'Gagal menambah cabang.';
        const statusCode = msg.toLowerCase().includes('kuota') ? 403 : 400;
        return res.status(statusCode).json({ error: msg });
      }

      return res.status(201).json({
        branch: {
          id: created.id,
          tenantId: created.tenant_id,
          name: created.name,
          code: created.code,
          address: created.address || '',
          phone: created.phone || '',
          isDefault: Boolean(created.is_default),
          isActive: Boolean(created.is_active),
          createdAt: created.created_at,
          userCount: 0,
        },
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  app.patch('/api/branches/:branchId', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: false });
      if (!ctx) return;
      const { adminClient, callerProfile } = ctx;

      const branchId = String(req.params.branchId || '').trim();
      if (!UUID_REGEX.test(branchId)) {
        return res.status(400).json({ error: 'ID cabang tidak valid.' });
      }

      const { data: existing } = await adminClient
        .from('branches')
        .select('*')
        .eq('id', branchId)
        .eq('tenant_id', callerProfile.tenant_id)
        .maybeSingle();

      if (!existing) {
        return res.status(404).json({ error: 'Cabang tidak ditemukan di workspace Anda.' });
      }

      const updates: Record<string, unknown> = {};
      if (req.body?.name !== undefined) {
        const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
        if (!name || name.length > 80) return res.status(400).json({ error: 'Nama cabang tidak valid.' });
        updates.name = name;
      }
      if (req.body?.address !== undefined) {
        updates.address = typeof req.body.address === 'string' ? req.body.address.trim().slice(0, 250) : '';
      }
      if (req.body?.phone !== undefined) {
        updates.phone = typeof req.body.phone === 'string' ? req.body.phone.trim().slice(0, 40) : '';
      }
      if (req.body?.isActive !== undefined) {
        const nextActive = Boolean(req.body.isActive);
        if (!nextActive && existing.is_default) {
          return res.status(400).json({ error: 'Cabang Pusat default tidak dapat dinonaktifkan.' });
        }
        updates.is_active = nextActive;
      }

      const { data: updated, error: updErr } = await adminClient
        .from('branches')
        .update(updates)
        .eq('id', branchId)
        .eq('tenant_id', callerProfile.tenant_id)
        .select('*')
        .single();

      if (updErr || !updated) {
        const msg = updErr?.message || 'Gagal memperbarui cabang.';
        return res.status(msg.toLowerCase().includes('kuota') ? 403 : 400).json({ error: msg });
      }

      return res.json({
        branch: {
          id: updated.id,
          tenantId: updated.tenant_id,
          name: updated.name,
          code: updated.code,
          address: updated.address || '',
          phone: updated.phone || '',
          isDefault: Boolean(updated.is_default),
          isActive: Boolean(updated.is_active),
          createdAt: updated.created_at,
        },
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  // ============================================================================
  // TENANT BILLING & SUBSCRIPTION (Admin/Owner tetap bisa akses meski SUSPENDED)
  // ============================================================================
  app.get('/api/billing/overview', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true });
      if (!ctx) return;
      const { adminClient, callerProfile, tenant } = ctx;

      const [plans, platformCfg, invoicesRes, txRes, historyRes, branchesRes] = await Promise.all([
        getActivePlans(adminClient),
        getBillingPlatformConfigs(adminClient),
        adminClient
          .from('subscription_invoices')
          .select('*')
          .eq('tenant_id', callerProfile.tenant_id)
          .order('created_at', { ascending: false })
          .limit(50),
        adminClient
          .from('payment_transactions')
          .select('*')
          .eq('tenant_id', callerProfile.tenant_id)
          .order('created_at', { ascending: false })
          .limit(50),
        adminClient
          .from('subscription_history')
          .select('*')
          .eq('tenant_id', callerProfile.tenant_id)
          .order('created_at', { ascending: false })
          .limit(50),
        adminClient
          .from('branches')
          .select('*')
          .eq('tenant_id', callerProfile.tenant_id)
          .order('is_default', { ascending: false })
          .order('created_at', { ascending: true }),
      ]);

      const txChannelByInvoice = new Map<string, 'bank_transfer' | 'qris'>();
      for (const tx of txRes.data || []) {
        if (tx.invoice_id && !txChannelByInvoice.has(tx.invoice_id)) {
          txChannelByInvoice.set(tx.invoice_id, tx.payment_type === 'qris' ? 'qris' : 'bank_transfer');
        }
      }

      const invoices = (invoicesRes.data || []).map((inv) => {
        const meta = (inv.metadata && typeof inv.metadata === 'object' ? inv.metadata : {}) as Record<string, unknown>;
        const metaChannel = meta.paymentChannel === 'qris' ? 'qris' : undefined;
        const paymentChannel: 'bank_transfer' | 'qris' =
          metaChannel || txChannelByInvoice.get(inv.id) || 'bank_transfer';
        return {
          id: inv.id,
          invoiceNumber: inv.invoice_number,
          tenantId: inv.tenant_id,
          planCode: inv.plan_code,
          billingCycle: inv.billing_cycle,
          amount: inv.amount,
          currency: inv.currency,
          status: inv.status,
          provider: inv.provider,
          paymentChannel,
          metadata: meta,
          paymentProofPath: inv.payment_proof_path,
          paymentProofSignedUrl: null,
          paymentNote: inv.payment_note,
          rejectionReason: inv.rejection_reason,
          submittedAt: inv.submitted_at,
          verifiedByEmail: inv.verified_by_email,
          periodStart: inv.period_start,
          periodEnd: inv.period_end,
          dueAt: inv.due_at,
          paidAt: inv.paid_at,
          createdAt: inv.created_at,
        };
      });

      return res.json({
        tenant: {
          id: tenant.id,
          name: tenant.name,
          plan: tenant.plan,
          status: tenant.status,
          maxUsers: tenant.max_users,
          maxBranches: tenant.max_branches ?? 1,
          trialEndsAt: tenant.trial_ends_at,
          currentPeriodEnd: tenant.current_period_end,
          pastDueSince: tenant.past_due_since,
          gracePeriodEndsAt: tenant.grace_period_ends_at,
          autoRenew: Boolean(tenant.auto_renew),
          cancelledAt: tenant.cancelled_at,
          cancelAtPeriodEnd: Boolean(tenant.cancel_at_period_end),
        },
        plans,
        branches: (branchesRes.data || []).map((b) => ({
          id: b.id,
          tenantId: b.tenant_id,
          name: b.name,
          code: b.code,
          address: b.address || '',
          phone: b.phone || '',
          isDefault: Boolean(b.is_default),
          isActive: Boolean(b.is_active),
          createdAt: b.created_at,
        })),
        invoices,
        transactions: (txRes.data || []).map((tx) => ({
          id: tx.id,
          invoiceId: tx.invoice_id,
          tenantId: tx.tenant_id,
          provider: tx.provider,
          externalOrderId: tx.external_order_id,
          externalTransactionId: tx.external_transaction_id,
          idempotencyKey: tx.idempotency_key,
          amount: tx.amount,
          currency: tx.currency,
          paymentType: tx.payment_type,
          status: tx.status,
          snapToken: tx.snap_token,
          redirectUrl: tx.redirect_url,
          verifiedAt: tx.verified_at,
          createdAt: tx.created_at,
        })),
        history: (historyRes.data || []).map((h) => ({
          id: h.id,
          tenantId: h.tenant_id,
          eventType: h.event_type,
          fromPlan: h.from_plan,
          toPlan: h.to_plan,
          fromStatus: h.from_status,
          toStatus: h.to_status,
          invoiceId: h.invoice_id,
          actorEmail: h.actor_email,
          notes: h.notes,
          createdAt: h.created_at,
        })),
        billingAccounts: platformCfg.accounts,
        enforcement: platformCfg.enforcement,
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  app.post('/api/billing/checkout', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true });
      if (!ctx) return;
      const { adminClient, callerUser, callerProfile, tenant } = ctx;

      const planCode = typeof req.body?.planCode === 'string' ? req.body.planCode.trim().toLowerCase() : '';
      const billingCycle: BillingCycle = req.body?.billingCycle === 'yearly' ? 'yearly' : 'monthly';
      const paymentChannel: 'bank_transfer' | 'qris' =
        req.body?.paymentChannel === 'qris' ? 'qris' : 'bank_transfer';
      const requesterName = typeof req.body?.requesterName === 'string' ? req.body.requesterName.trim() : '';
      const requesterCity = typeof req.body?.requesterCity === 'string' ? req.body.requesterCity.trim() : '';
      const businessName = typeof req.body?.businessName === 'string' ? req.body.businessName.trim() : '';
      // Simulasi & Midtrans dinonaktifkan sementara untuk member; seluruh checkout menggunakan Transfer Manual / QRIS
      const provider: BillingProviderType = 'manual_transfer';
      const idempotencyKey =
        (typeof req.headers['x-idempotency-key'] === 'string' ? req.headers['x-idempotency-key'] : '') ||
        (typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : '');

      if (!planCode) {
        return res.status(400).json({ error: 'Kode paket wajib dipilih.' });
      }

      const result = await createInvoiceAndCharge(adminClient, {
        tenantId: callerProfile.tenant_id,
        tenantName: tenant.name,
        callerUserId: callerUser.id,
        callerEmail: callerUser.email || '',
        callerName: callerProfile.name || tenant.name,
        planCode,
        billingCycle,
        provider,
        paymentChannel,
        requesterName,
        requesterCity,
        businessName,
        idempotencyKey,
      });

      return res.status(result.idempotent ? 200 : 201).json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat permintaan paket langganan.';
      return res.status(msg.includes('belum dikonfigurasi') ? 503 : 400).json({ error: msg });
    }
  });

  app.post('/api/billing/invoices/:invoiceId/confirm-whatsapp', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true });
      if (!ctx) return;
      const { adminClient, callerProfile } = ctx;

      const invoiceId = String(req.params.invoiceId || '').trim();
      if (!UUID_REGEX.test(invoiceId)) return res.status(400).json({ error: 'ID tagihan tidak valid.' });

      const paymentNote = typeof req.body?.paymentNote === 'string' ? req.body.paymentNote : '';
      const updated = await confirmManualWhatsappProof(adminClient, {
        invoiceId,
        tenantId: callerProfile.tenant_id,
        paymentNote,
      });

      return res.json({ invoice: updated });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mencatat konfirmasi WhatsApp.' });
    }
  });

  app.post('/api/billing/invoices/:invoiceId/submit-proof', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true });
      if (!ctx) return;
      const { adminClient, callerProfile } = ctx;

      const invoiceId = String(req.params.invoiceId || '').trim();
      if (!UUID_REGEX.test(invoiceId)) return res.status(400).json({ error: 'ID tagihan tidak valid.' });

      const paymentProofPath = typeof req.body?.paymentProofPath === 'string' ? req.body.paymentProofPath : '';
      const paymentNote = typeof req.body?.paymentNote === 'string' ? req.body.paymentNote : '';
      if (!paymentProofPath.trim()) {
        const updated = await confirmManualWhatsappProof(adminClient, {
          invoiceId,
          tenantId: callerProfile.tenant_id,
          paymentNote,
        });
        return res.json({ invoice: updated });
      }

      const updated = await submitManualTransferProof(adminClient, {
        invoiceId,
        tenantId: callerProfile.tenant_id,
        paymentProofPath,
        paymentNote,
      });

      return res.json({ invoice: updated });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengirim konfirmasi pembayaran.' });
    }
  });

  app.post('/api/billing/invoices/:invoiceId/simulate', async (_req: Request, res: Response) => {
    return res.status(403).json({
      error: 'Simulasi pembayaran tidak tersedia untuk member. Silakan lakukan konfirmasi pembayaran melalui WhatsApp tim developer.',
    });
  });

  app.post('/api/billing/invoices/:invoiceId/verify', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true });
      if (!ctx) return;
      const { adminClient, callerProfile, callerUser } = ctx;

      const invoiceId = String(req.params.invoiceId || '').trim();
      if (!UUID_REGEX.test(invoiceId)) return res.status(400).json({ error: 'ID tagihan tidak valid.' });

      const { data: txRow } = await adminClient
        .from('payment_transactions')
        .select('*')
        .eq('invoice_id', invoiceId)
        .eq('tenant_id', callerProfile.tenant_id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!txRow) return res.status(404).json({ error: 'Transaksi pembayaran tidak ditemukan.' });

      const provider = txRow.provider as BillingProviderType;
      const statusCheck = await getPaymentProvider(provider).checkStatus(txRow.external_order_id, {
        externalTransactionId: txRow.external_transaction_id,
        status: txRow.status,
        amount: Number(txRow.amount),
        paymentType: txRow.payment_type,
      });

      if (statusCheck.status === 'settled') {
        const result = await approveInvoicePayment(adminClient, {
          invoiceId,
          actorUserId: callerUser.id,
          actorEmail: `${provider}_verify`,
          paymentType: statusCheck.paymentType || provider,
          externalTransactionId: statusCheck.externalTransactionId,
          reason: `Rekonsiliasi status ${provider}`,
        });
        return res.json({ ok: true, status: 'settled', result });
      }

      return res.json({ ok: true, status: statusCheck.status });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal memverifikasi status transaksi.';
      return res.status(msg.includes('belum dikonfigurasi') ? 503 : 400).json({ error: msg });
    }
  });

  app.post('/api/billing/invoices/:invoiceId/cancel', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true });
      if (!ctx) return;
      const { adminClient, callerProfile } = ctx;

      const invoiceId = String(req.params.invoiceId || '').trim();
      if (!UUID_REGEX.test(invoiceId)) return res.status(400).json({ error: 'ID tagihan tidak valid.' });

      const { data: inv } = await adminClient
        .from('subscription_invoices')
        .select('id, status')
        .eq('id', invoiceId)
        .eq('tenant_id', callerProfile.tenant_id)
        .maybeSingle();

      if (!inv) return res.status(404).json({ error: 'Tagihan tidak ditemukan.' });
      if (!['pending', 'rejected'].includes(inv.status)) {
        return res.status(400).json({ error: `Tagihan berstatus "${inv.status}" tidak dapat dibatalkan.` });
      }

      await adminClient
        .from('subscription_invoices')
        .update({ status: 'cancelled', updated_at: new Date().toISOString() })
        .eq('id', invoiceId);
      await adminClient
        .from('payment_transactions')
        .update({ status: 'cancelled', updated_at: new Date().toISOString() })
        .eq('invoice_id', invoiceId);

      return res.json({ ok: true });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  app.post('/api/billing/subscription/cancel', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true });
      if (!ctx) return;
      const { adminClient, callerUser, tenant } = ctx;

      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
      const nowIso = new Date().toISOString();

      const { error: updErr } = await adminClient
        .from('tenants')
        .update({
          cancel_at_period_end: true,
          cancelled_at: nowIso,
          auto_renew: false,
          updated_at: nowIso,
        })
        .eq('id', tenant.id);

      if (updErr) return res.status(500).json({ error: updErr.message });

      await adminClient.from('subscription_history').insert({
        tenant_id: tenant.id,
        event_type: 'cancel_requested',
        from_plan: tenant.plan,
        to_plan: tenant.plan,
        from_status: tenant.status,
        to_status: tenant.status,
        actor_user_id: callerUser.id,
        actor_email: callerUser.email || null,
        notes: reason || 'Owner meminta penghentian perpanjangan di akhir periode.',
      });

      return res.json({ ok: true, cancelledAt: nowIso });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  app.patch('/api/billing/subscription/auto-renew', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true });
      if (!ctx) return;
      const { adminClient, callerUser, tenant } = ctx;

      const autoRenew = Boolean(req.body?.autoRenew);
      const { error: updErr } = await adminClient
        .from('tenants')
        .update({
          auto_renew: autoRenew,
          ...(autoRenew ? { cancel_at_period_end: false } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq('id', tenant.id);

      if (updErr) return res.status(500).json({ error: updErr.message });

      await adminClient.from('subscription_history').insert({
        tenant_id: tenant.id,
        event_type: autoRenew ? 'auto_renew_enabled' : 'auto_renew_disabled',
        from_plan: tenant.plan,
        to_plan: tenant.plan,
        from_status: tenant.status,
        to_status: tenant.status,
        actor_user_id: callerUser.id,
        actor_email: callerUser.email || null,
        notes: autoRenew
          ? 'Preferensi pengingat/perpanjangan otomatis diaktifkan (menunggu dukungan recurring gateway).'
          : 'Preferensi perpanjangan otomatis dimatikan.',
      });

      return res.json({ ok: true, autoRenew });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  // ============================================================================
  // WEBHOOK PAYMENT GATEWAY (MIDTRANS & SIMULATION) - VERIFIKASI SIGNATURE
  // ============================================================================
  app.post('/api/payments/webhook/:provider', async (req: Request, res: Response) => {
    try {
      const { client: adminClient, reason } = getSupabaseAdmin();
      if (!adminClient) {
        return res.status(503).json({ error: reason || 'Server belum terkonfigurasi.' });
      }
      const rawProvider = String(req.params.provider || '').trim().toLowerCase();
      if (rawProvider !== 'midtrans' && rawProvider !== 'simulation') {
        return res.status(400).json({ error: 'Provider webhook tidak didukung.' });
      }

      const processed = await processVerifiedWebhook(adminClient, {
        provider: rawProvider,
        headers: req.headers,
        body: req.body,
      });

      if (!processed.ok) {
        return res.status(processed.statusCode).json({ error: processed.error });
      }
      return res.json({ ok: true, result: processed.result });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Webhook error.' });
    }
  });

  // ============================================================================
  // DEVELOPER / SUPER ADMIN ENDPOINTS
  // ============================================================================
  // Cek status Super Admin dari token login aktif (selalu diverifikasi server)
  app.get('/api/super-admin/check', async (req: Request, res: Response) => {
    try {
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!token) {
        return res.status(401).json({ isSuperAdmin: false, error: 'Token otentikasi tidak ditemukan.' });
      }

      const supabaseUrl = cleanEnvValue(process.env.SUPABASE_URL) || cleanEnvValue(process.env.VITE_SUPABASE_URL);
      const serviceRoleKey = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
      const anonKey = cleanEnvValue(process.env.VITE_SUPABASE_ANON_KEY);
      const keyCheck = inspectServiceRoleKey(serviceRoleKey);
      const serviceRoleReady = Boolean(supabaseUrl && keyCheck.configured && !keyCheck.isWrongAnonKey);

      const { client: adminClient } = getSupabaseAdmin();
      const verifierClient =
        adminClient ||
        (supabaseUrl && anonKey
          ? createClient(supabaseUrl, anonKey, { auth: { autoRefreshToken: false, persistSession: false } })
          : null);

      if (!verifierClient) {
        return res.status(503).json({
          isSuperAdmin: false,
          serviceRoleReady,
          keyRoleValid: !keyCheck.isWrongAnonKey,
          error: 'Konfigurasi Supabase server belum lengkap.',
        });
      }

      const { data: userData, error: userErr } = await verifierClient.auth.getUser(token);
      if (userErr || !userData?.user) {
        return res.status(401).json({
          isSuperAdmin: false,
          serviceRoleReady,
          keyRoleValid: !keyCheck.isWrongAnonKey,
          error: 'Sesi login tidak valid.',
        });
      }

      const callerEmail = (userData.user.email || '').trim().toLowerCase();
      const isSuperAdmin = Boolean(callerEmail && getSuperAdminEmails().has(callerEmail));

      return res.json({
        isSuperAdmin,
        email: isSuperAdmin ? callerEmail : undefined,
        serviceRoleReady,
        keyRoleValid: !keyCheck.isWrongAnonKey,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
      return res.status(500).json({ isSuperAdmin: false, error: msg });
    }
  });

  // Ringkasan tenant, statistik SaaS, dan branding platform untuk Super Admin
  app.get('/api/super-admin/overview', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res);
      if (!ctx) return;
      const { adminClient, callerEmail } = ctx;

      const [tenantsRes, profilesRes, branchesRes, ordersRes, brandingRes] = await Promise.all([
        adminClient
          .from('tenants')
          .select(
            'id, name, owner_user_id, plan, status, trial_ends_at, current_period_end, past_due_since, grace_period_ends_at, max_users, max_branches, auto_renew, cancelled_at, cancel_at_period_end, created_at'
          )
          .order('created_at', { ascending: false }),
        adminClient
          .from('profiles')
          .select('tenant_id, uuid, name, level, email, created_at'),
        adminClient
          .from('branches')
          .select('tenant_id, is_active'),
        adminClient
          .from('orders')
          .select('tenant_id'),
        adminClient
          .from('platform_settings')
          .select('value, updated_at')
          .eq('key', 'branding')
          .maybeSingle(),
      ]);

      if (tenantsRes.error) {
        return res.status(500).json({ error: `Gagal memuat daftar tenant: ${tenantsRes.error.message}` });
      }
      if (profilesRes.error) {
        return res.status(500).json({ error: `Gagal memuat data profil pengguna: ${profilesRes.error.message}` });
      }

      const profilesByTenant = new Map<string, Array<{ tenant_id: string; uuid: string | null; name: string; level: string; email: string | null }>>();
      const profileByUuid = new Map<string, { name: string; email: string | null }>();

      for (const p of profilesRes.data || []) {
        if (p.uuid) {
          profileByUuid.set(p.uuid, { name: p.name || '', email: p.email || null });
        }
        if (p.tenant_id) {
          const list = profilesByTenant.get(p.tenant_id) || [];
          list.push(p);
          profilesByTenant.set(p.tenant_id, list);
        }
      }

      const branchCountsByTenant = new Map<string, number>();
      if (!branchesRes.error && branchesRes.data) {
        for (const b of branchesRes.data) {
          if (b.tenant_id && b.is_active !== false) {
            branchCountsByTenant.set(b.tenant_id, (branchCountsByTenant.get(b.tenant_id) || 0) + 1);
          }
        }
      }

      const orderCountsByTenant = new Map<string, number>();
      let totalOrders = 0;
      if (!ordersRes.error && ordersRes.data) {
        for (const o of ordersRes.data) {
          totalOrders += 1;
          if (o.tenant_id) {
            orderCountsByTenant.set(o.tenant_id, (orderCountsByTenant.get(o.tenant_id) || 0) + 1);
          }
        }
      }

      const tenants = (tenantsRes.data || []).map((t) => {
        const tenantProfiles = profilesByTenant.get(t.id) || [];
        const ownerFromUid = t.owner_user_id ? profileByUuid.get(t.owner_user_id) : undefined;
        const ownerFallback = tenantProfiles.find((p) => p.level === 'Admin') || tenantProfiles[0];
        return {
          id: t.id,
          name: t.name,
          plan: t.plan,
          status: t.status,
          trialEndsAt: t.trial_ends_at,
          currentPeriodEnd: t.current_period_end,
          pastDueSince: t.past_due_since,
          gracePeriodEndsAt: t.grace_period_ends_at,
          maxUsers: t.max_users,
          maxBranches: t.max_branches ?? 1,
          autoRenew: Boolean(t.auto_renew),
          cancelledAt: t.cancelled_at,
          cancelAtPeriodEnd: Boolean(t.cancel_at_period_end),
          createdAt: t.created_at,
          ownerUserId: t.owner_user_id,
          ownerName: ownerFromUid?.name || ownerFallback?.name || null,
          ownerEmail: ownerFromUid?.email || ownerFallback?.email || null,
          userCount: tenantProfiles.length,
          branchCount: branchCountsByTenant.get(t.id) || 1,
          orderCount: orderCountsByTenant.get(t.id) || 0,
        };
      });

      const stats = {
        totalTenants: tenants.length,
        activeTenants: tenants.filter((t) => t.status === 'active').length,
        trialTenants: tenants.filter((t) => t.status === 'trial').length,
        pastDueTenants: tenants.filter((t) => t.status === 'past_due').length,
        suspendedTenants: tenants.filter((t) => t.status === 'suspended').length,
        totalUsers: (profilesRes.data || []).length,
        totalOrders,
      };

      const rawBranding = (brandingRes.data?.value || {}) as Record<string, unknown>;
      const platformBranding = {
        platformName: typeof rawBranding.platformName === 'string' && rawBranding.platformName.trim()
          ? rawBranding.platformName.trim()
          : DEFAULT_PLATFORM_BRANDING.platformName,
        platformSlogan: typeof rawBranding.platformSlogan === 'string' && rawBranding.platformSlogan.trim()
          ? rawBranding.platformSlogan.trim()
          : DEFAULT_PLATFORM_BRANDING.platformSlogan,
        platformLogoUrl: typeof rawBranding.platformLogoUrl === 'string' ? rawBranding.platformLogoUrl.trim() : '',
        supportContact: typeof rawBranding.supportContact === 'string' ? rawBranding.supportContact.trim() : '',
      };

      return res.json({
        callerEmail,
        stats,
        tenants,
        platformBranding,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
      return res.status(500).json({ error: msg });
    }
  });

  // Update brand SaaS global (platform_settings key='branding')
  app.patch('/api/super-admin/branding', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res);
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail } = ctx;

      const platformName = typeof req.body?.platformName === 'string' ? req.body.platformName.trim() : '';
      const platformSlogan = typeof req.body?.platformSlogan === 'string' ? req.body.platformSlogan.trim() : '';
      const platformLogoUrl = typeof req.body?.platformLogoUrl === 'string' ? req.body.platformLogoUrl.trim() : '';
      const supportContact = typeof req.body?.supportContact === 'string' ? req.body.supportContact.trim() : '';

      if (!platformName || platformName.length > 60) {
        return res.status(400).json({ error: 'Nama platform SaaS wajib diisi (maks 60 karakter).' });
      }
      if (platformSlogan.length > 120) {
        return res.status(400).json({ error: 'Slogan platform maksimal 120 karakter.' });
      }
      if (supportContact.length > 100) {
        return res.status(400).json({ error: 'Kontak dukungan maksimal 100 karakter.' });
      }
      if (!isSafePlatformLogoUrl(platformLogoUrl)) {
        return res.status(400).json({ error: 'URL atau data gambar logo platform tidak valid atau melebihi batas ukuran.' });
      }

      const nextBranding = {
        platformName,
        platformSlogan,
        platformLogoUrl,
        supportContact,
      };

      const { error: upsertErr } = await adminClient
        .from('platform_settings')
        .upsert(
          {
            key: 'branding',
            value: nextBranding,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'key' }
        );

      if (upsertErr) {
        return res.status(500).json({ error: `Gagal menyimpan brand platform: ${upsertErr.message}` });
      }

      await writeAdminAuditLog(adminClient, {
        actorUserId: callerUser.id,
        actorEmail: callerEmail,
        action: 'platform_branding_updated',
        targetType: 'platform_settings',
        targetId: 'branding',
        afterData: { platformName, platformSlogan, supportContact, hasLogo: Boolean(platformLogoUrl) },
        ipAddress: req.ip || null,
      });

      return res.json({ platformBranding: nextBranding });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
      return res.status(500).json({ error: msg });
    }
  });

  // Update paket, status, kuota user, dan masa berlaku tenant tertentu (manual override dengan audit log)
  app.patch('/api/super-admin/tenants/:tenantId', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res);
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail } = ctx;

      const tenantId = String(req.params.tenantId || '').trim();
      if (!UUID_REGEX.test(tenantId)) {
        return res.status(400).json({ error: 'ID tenant tidak valid.' });
      }

      const { data: beforeTenant } = await adminClient
        .from('tenants')
        .select('*')
        .eq('id', tenantId)
        .maybeSingle();

      if (!beforeTenant) {
        return res.status(404).json({ error: 'Tenant / toko tidak ditemukan.' });
      }

      const updates: Record<string, unknown> = {};

      if (req.body?.name !== undefined) {
        const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
        if (!name || name.length > 100) {
          return res.status(400).json({ error: 'Nama toko wajib diisi (maks 100 karakter).' });
        }
        updates.name = name;
      }

      if (req.body?.plan !== undefined) {
        const plan = typeof req.body.plan === 'string' ? req.body.plan.trim().toLowerCase() : '';
        if (!ALLOWED_TENANT_PLANS.has(plan)) {
          return res.status(400).json({ error: 'Paket tidak valid. Pilih trial, basic, pro, atau enterprise.' });
        }
        updates.plan = plan;
      }

      if (req.body?.status !== undefined) {
        const status = typeof req.body.status === 'string' ? req.body.status.trim().toLowerCase() : '';
        if (!ALLOWED_TENANT_STATUSES.has(status)) {
          return res.status(400).json({ error: 'Status tenant tidak valid. Pilih trial, active, past_due, atau suspended.' });
        }
        updates.status = status;
      }

      if (req.body?.maxUsers !== undefined) {
        const maxUsersNum = Number(req.body.maxUsers);
        if (!Number.isInteger(maxUsersNum) || maxUsersNum < 1 || maxUsersNum > 1000) {
          return res.status(400).json({ error: 'Batas jumlah akun tim (maxUsers) harus bilangan bulat 1 - 1000.' });
        }
        updates.max_users = maxUsersNum;
      }

      if (req.body?.maxBranches !== undefined) {
        const maxBranchesNum = Number(req.body.maxBranches);
        if (!Number.isInteger(maxBranchesNum) || maxBranchesNum < 1 || maxBranchesNum > 100) {
          return res.status(400).json({ error: 'Batas jumlah cabang harus bilangan bulat 1 - 100.' });
        }
        updates.max_branches = maxBranchesNum;
      }

      if (req.body?.trialEndsAt !== undefined) {
        const parsedTrial = parseOptionalIsoTimestamp(req.body.trialEndsAt);
        if (parsedTrial.ok === false) {
          return res.status(400).json({ error: parsedTrial.error });
        }
        updates.trial_ends_at = parsedTrial.value;
      }

      if (req.body?.currentPeriodEnd !== undefined) {
        const parsedPeriod = parseOptionalIsoTimestamp(req.body.currentPeriodEnd);
        if (parsedPeriod.ok === false) {
          return res.status(400).json({ error: parsedPeriod.error });
        }
        updates.current_period_end = parsedPeriod.value;
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ error: 'Tidak ada perubahan data tenant yang dikirim.' });
      }

      const { data: updatedTenant, error: updateErr } = await adminClient
        .from('tenants')
        .update(updates)
        .eq('id', tenantId)
        .select(
          'id, name, owner_user_id, plan, status, trial_ends_at, current_period_end, past_due_since, grace_period_ends_at, max_users, max_branches, auto_renew, cancelled_at, cancel_at_period_end, created_at'
        )
        .single();

      if (updateErr || !updatedTenant) {
        return res.status(500).json({ error: `Gagal memperbarui data tenant: ${updateErr?.message || 'unknown error'}` });
      }

      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';

      await Promise.all([
        adminClient.from('subscription_history').insert({
          tenant_id: tenantId,
          event_type: 'manual_override',
          from_plan: beforeTenant.plan,
          to_plan: updatedTenant.plan,
          from_status: beforeTenant.status,
          to_status: updatedTenant.status,
          actor_user_id: callerUser.id,
          actor_email: callerEmail,
          notes: reason || 'Pembaruan manual oleh Super Admin',
        }),
        writeAdminAuditLog(adminClient, {
          actorUserId: callerUser.id,
          actorEmail: callerEmail,
          action: 'tenant_manual_updated',
          targetType: 'tenant',
          targetId: tenantId,
          beforeData: {
            plan: beforeTenant.plan,
            status: beforeTenant.status,
            maxUsers: beforeTenant.max_users,
            maxBranches: beforeTenant.max_branches,
            trialEndsAt: beforeTenant.trial_ends_at,
            currentPeriodEnd: beforeTenant.current_period_end,
          },
          afterData: {
            plan: updatedTenant.plan,
            status: updatedTenant.status,
            maxUsers: updatedTenant.max_users,
            maxBranches: updatedTenant.max_branches,
            trialEndsAt: updatedTenant.trial_ends_at,
            currentPeriodEnd: updatedTenant.current_period_end,
          },
          reason: reason || null,
          ipAddress: req.ip || null,
        }),
      ]);

      return res.json({
        tenant: {
          id: updatedTenant.id,
          name: updatedTenant.name,
          plan: updatedTenant.plan,
          status: updatedTenant.status,
          trialEndsAt: updatedTenant.trial_ends_at,
          currentPeriodEnd: updatedTenant.current_period_end,
          pastDueSince: updatedTenant.past_due_since,
          gracePeriodEndsAt: updatedTenant.grace_period_ends_at,
          maxUsers: updatedTenant.max_users,
          maxBranches: updatedTenant.max_branches,
          autoRenew: Boolean(updatedTenant.auto_renew),
          cancelledAt: updatedTenant.cancelled_at,
          cancelAtPeriodEnd: Boolean(updatedTenant.cancel_at_period_end),
          createdAt: updatedTenant.created_at,
        },
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
      return res.status(500).json({ error: msg });
    }
  });

  // Super Admin Billing Monitoring (Invoices, Transaksi, Paket, Rekening SaaS, Shadow Logs, Audit Logs)
  app.get('/api/super-admin/billing', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res);
      if (!ctx) return;
      const { adminClient } = ctx;

      const [plansRes, platformCfg, tenantsRes, profilesRes, invoicesRes, txRes, shadowRes, auditRes] =
        await Promise.all([
          adminClient.from('subscription_plans').select('*').order('sort_order', { ascending: true }),
          getBillingPlatformConfigs(adminClient),
          adminClient.from('tenants').select('id, name, owner_user_id'),
          adminClient.from('profiles').select('tenant_id, uuid, level, email'),
          adminClient.from('subscription_invoices').select('*').order('created_at', { ascending: false }).limit(200),
          adminClient.from('payment_transactions').select('*').order('created_at', { ascending: false }).limit(200),
          adminClient.from('subscription_shadow_logs').select('*').order('evaluated_at', { ascending: false }).limit(100),
          adminClient.from('admin_audit_logs').select('*').order('created_at', { ascending: false }).limit(150),
        ]);

      const tenantMap = new Map<string, { name: string; ownerEmail: string | null }>();
      const profileByUuid = new Map<string, string>();
      const adminEmailByTenant = new Map<string, string>();

      for (const p of profilesRes.data || []) {
        if (p.uuid && p.email) profileByUuid.set(p.uuid, p.email);
        if (p.tenant_id && p.level === 'Admin' && p.email && !adminEmailByTenant.has(p.tenant_id)) {
          adminEmailByTenant.set(p.tenant_id, p.email);
        }
      }

      for (const t of tenantsRes.data || []) {
        const ownerEmail = (t.owner_user_id && profileByUuid.get(t.owner_user_id)) || adminEmailByTenant.get(t.id) || null;
        tenantMap.set(t.id, { name: t.name, ownerEmail });
      }

      const txChannelByInvoice = new Map<string, 'bank_transfer' | 'qris'>();
      for (const tx of txRes.data || []) {
        if (tx.invoice_id && !txChannelByInvoice.has(tx.invoice_id)) {
          txChannelByInvoice.set(tx.invoice_id, tx.payment_type === 'qris' ? 'qris' : 'bank_transfer');
        }
      }

      const invoices = await Promise.all(
        (invoicesRes.data || []).map(async (inv) => {
          let signedUrl: string | null = null;
          if (inv.payment_proof_path) {
            const { data: signed } = await adminClient.storage
              .from('billing-proofs')
              .createSignedUrl(inv.payment_proof_path, 3600);
            signedUrl = signed?.signedUrl || null;
          }
          const tMeta = tenantMap.get(inv.tenant_id);
          const meta = (inv.metadata && typeof inv.metadata === 'object' ? inv.metadata : {}) as Record<string, unknown>;
          const metaChannel = meta.paymentChannel === 'qris' ? 'qris' : undefined;
          const paymentChannel: 'bank_transfer' | 'qris' =
            metaChannel || txChannelByInvoice.get(inv.id) || 'bank_transfer';
          return {
            id: inv.id,
            invoiceNumber: inv.invoice_number,
            tenantId: inv.tenant_id,
            tenantName: tMeta?.name || '-',
            ownerEmail: tMeta?.ownerEmail || null,
            planCode: inv.plan_code,
            billingCycle: inv.billing_cycle,
            amount: inv.amount,
            currency: inv.currency,
            status: inv.status,
            provider: inv.provider,
            paymentChannel,
            metadata: meta,
            paymentProofPath: inv.payment_proof_path,
            paymentProofSignedUrl: signedUrl,
            paymentNote: inv.payment_note,
            rejectionReason: inv.rejection_reason,
            submittedAt: inv.submitted_at,
            verifiedByEmail: inv.verified_by_email,
            periodStart: inv.period_start,
            periodEnd: inv.period_end,
            dueAt: inv.due_at,
            paidAt: inv.paid_at,
            createdAt: inv.created_at,
          };
        })
      );

      return res.json({
        plans: (plansRes.data || []).map(mapPlanRow),
        billingAccounts: platformCfg.accounts,
        enforcement: platformCfg.enforcement,
        invoices,
        transactions: (txRes.data || []).map((tx) => ({
          id: tx.id,
          invoiceId: tx.invoice_id,
          tenantId: tx.tenant_id,
          provider: tx.provider,
          externalOrderId: tx.external_order_id,
          externalTransactionId: tx.external_transaction_id,
          idempotencyKey: tx.idempotency_key,
          amount: tx.amount,
          currency: tx.currency,
          paymentType: tx.payment_type,
          status: tx.status,
          snapToken: tx.snap_token,
          redirectUrl: tx.redirect_url,
          verifiedAt: tx.verified_at,
          createdAt: tx.created_at,
        })),
        shadowLogs: (shadowRes.data || []).map((s) => ({
          id: s.id,
          tenantId: s.tenant_id,
          tenantName: tenantMap.get(s.tenant_id)?.name || '-',
          currentStatus: s.current_status,
          candidateStatus: s.candidate_status,
          reason: s.reason,
          evaluatedAt: s.evaluated_at,
        })),
        auditLogs: (auditRes.data || []).map((a) => ({
          id: a.id,
          actorEmail: a.actor_email,
          action: a.action,
          targetType: a.target_type,
          targetId: a.target_id,
          beforeData: a.before_data,
          afterData: a.after_data,
          reason: a.reason,
          createdAt: a.created_at,
        })),
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  // Super Admin kelola harga & kuota paket secara dinamis
  app.patch('/api/super-admin/plans/:code', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res);
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail } = ctx;

      const code = String(req.params.code || '').trim().toLowerCase();
      if (!ALLOWED_TENANT_PLANS.has(code)) {
        return res.status(400).json({ error: 'Kode paket tidak valid.' });
      }

      const { data: beforePlan } = await adminClient
        .from('subscription_plans')
        .select('*')
        .eq('code', code)
        .maybeSingle();

      if (!beforePlan) return res.status(404).json({ error: 'Paket tidak ditemukan.' });

      const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (req.body?.name !== undefined) {
        const name = String(req.body.name).trim();
        if (!name || name.length > 50) return res.status(400).json({ error: 'Nama paket tidak valid.' });
        updates.name = name;
      }
      if (req.body?.description !== undefined) {
        updates.description = String(req.body.description).trim().slice(0, 250);
      }
      if (req.body?.priceMonthly !== undefined) {
        const price = Number(req.body.priceMonthly);
        if (!Number.isInteger(price) || price < 0 || price > 100_000_000) {
          return res.status(400).json({ error: 'Harga bulanan harus bilangan bulat >= 0.' });
        }
        updates.price_monthly = price;
      }
      if (req.body?.maxBranches !== undefined) {
        const maxBranches = Number(req.body.maxBranches);
        if (!Number.isInteger(maxBranches) || maxBranches < 1 || maxBranches > 100) {
          return res.status(400).json({ error: 'Kuota cabang harus 1 - 100.' });
        }
        updates.max_branches = maxBranches;
      }
      if (req.body?.maxUsersPerBranch !== undefined) {
        const maxUsersPerBranch = Number(req.body.maxUsersPerBranch);
        if (!Number.isInteger(maxUsersPerBranch) || maxUsersPerBranch < 1 || maxUsersPerBranch > 500) {
          return res.status(400).json({ error: 'Kuota user per cabang harus 1 - 500.' });
        }
        updates.max_users_per_branch = maxUsersPerBranch;
      }
      if (req.body?.enforceOnePerRole !== undefined) {
        updates.enforce_one_per_role = Boolean(req.body.enforceOnePerRole);
      }
      if (req.body?.isActive !== undefined) {
        updates.is_active = Boolean(req.body.isActive);
      }

      const { data: updatedPlan, error: updErr } = await adminClient
        .from('subscription_plans')
        .update(updates)
        .eq('code', code)
        .select('*')
        .single();

      if (updErr || !updatedPlan) {
        return res.status(500).json({ error: updErr?.message || 'Gagal memperbarui paket.' });
      }

      await writeAdminAuditLog(adminClient, {
        actorUserId: callerUser.id,
        actorEmail: callerEmail,
        action: 'plan_updated',
        targetType: 'subscription_plan',
        targetId: code,
        beforeData: {
          priceMonthly: beforePlan.price_monthly,
          maxBranches: beforePlan.max_branches,
          maxUsersPerBranch: beforePlan.max_users_per_branch,
          enforceOnePerRole: beforePlan.enforce_one_per_role,
        },
        afterData: {
          priceMonthly: updatedPlan.price_monthly,
          maxBranches: updatedPlan.max_branches,
          maxUsersPerBranch: updatedPlan.max_users_per_branch,
          enforceOnePerRole: updatedPlan.enforce_one_per_role,
        },
        ipAddress: req.ip || null,
      });

      return res.json({ plan: mapPlanRow(updatedPlan) });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  // Super Admin kelola rekening transfer bank / QRIS SaaS resmi (platform_settings key='billing_accounts')
  app.patch('/api/super-admin/billing-accounts', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res);
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail } = ctx;

      const rawAccounts = Array.isArray(req.body?.accounts) ? req.body.accounts : [];
      const qrisImageUrl = typeof req.body?.qrisImageUrl === 'string' ? req.body.qrisImageUrl.trim() : '';
      const instructions = typeof req.body?.instructions === 'string' ? req.body.instructions.trim().slice(0, 500) : '';

      if (!isSafePlatformLogoUrl(qrisImageUrl)) {
        return res.status(400).json({ error: 'URL atau gambar QRIS tidak valid atau terlalu besar.' });
      }

      const accounts = rawAccounts.slice(0, 10).map((acc: any, idx: number) => ({
        id: typeof acc?.id === 'string' && acc.id.trim() ? acc.id.trim().slice(0, 40) : `bank-${idx + 1}`,
        bankName: typeof acc?.bankName === 'string' ? acc.bankName.trim().slice(0, 60) : '',
        accountNumber: typeof acc?.accountNumber === 'string' ? acc.accountNumber.trim().slice(0, 50) : '',
        accountHolder: typeof acc?.accountHolder === 'string' ? acc.accountHolder.trim().slice(0, 80) : '',
        notes: typeof acc?.notes === 'string' ? acc.notes.trim().slice(0, 120) : '',
        isActive: acc?.isActive !== false,
      })).filter((acc: { bankName: string; accountNumber: string; accountHolder: string }) =>
        acc.bankName && acc.accountNumber && acc.accountHolder
      );

      const nextAccounts = {
        accounts,
        qrisImageUrl,
        instructions:
          instructions ||
          'Transfer sesuai nominal tagihan beserta kode invoice unik, lalu unggah bukti pembayaran.',
      };

      const { error: upsertErr } = await adminClient
        .from('platform_settings')
        .upsert(
          {
            key: 'billing_accounts',
            value: nextAccounts,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'key' }
        );

      if (upsertErr) return res.status(500).json({ error: upsertErr.message });

      await writeAdminAuditLog(adminClient, {
        actorUserId: callerUser.id,
        actorEmail: callerEmail,
        action: 'billing_accounts_updated',
        targetType: 'platform_settings',
        targetId: 'billing_accounts',
        afterData: { accountCount: accounts.length, hasQris: Boolean(qrisImageUrl) },
        ipAddress: req.ip || null,
      });

      return res.json({ billingAccounts: nextAccounts });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  // Super Admin menyetujui bukti pembayaran manual (idempoten via apply_verified_subscription_payment)
  app.post('/api/super-admin/invoices/:invoiceId/approve', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res);
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail } = ctx;

      const invoiceId = String(req.params.invoiceId || '').trim();
      if (!UUID_REGEX.test(invoiceId)) return res.status(400).json({ error: 'ID tagihan tidak valid.' });

      const { data: invRow } = await adminClient
        .from('subscription_invoices')
        .select('metadata')
        .eq('id', invoiceId)
        .maybeSingle();
      const invMeta = (invRow?.metadata && typeof invRow.metadata === 'object' ? invRow.metadata : {}) as Record<string, unknown>;
      const paymentType = invMeta.paymentChannel === 'qris' ? 'qris' : 'manual_transfer';

      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
      const result = await approveInvoicePayment(adminClient, {
        invoiceId,
        actorUserId: callerUser.id,
        actorEmail: callerEmail,
        paymentType,
        reason: reason || `Disetujui Super Admin setelah cek konfirmasi (${paymentType === 'qris' ? 'QRIS' : 'Transfer Manual'})`,
        ipAddress: req.ip || null,
      });

      return res.json({ ok: true, result });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyetujui pembayaran.' });
    }
  });

  // Super Admin menolak bukti transfer manual dengan alasan
  app.post('/api/super-admin/invoices/:invoiceId/reject', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res);
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail } = ctx;

      const invoiceId = String(req.params.invoiceId || '').trim();
      if (!UUID_REGEX.test(invoiceId)) return res.status(400).json({ error: 'ID tagihan tidak valid.' });

      const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
      const updated = await rejectManualInvoice(adminClient, {
        invoiceId,
        actorUserId: callerUser.id,
        actorEmail: callerEmail,
        reason,
        ipAddress: req.ip || null,
      });

      return res.json({ ok: true, invoice: updated });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menolak pembayaran.' });
    }
  });

  // Super Admin memperpanjang masa trial tenant (untuk pengujian)
  app.post('/api/super-admin/tenants/:tenantId/extend-trial', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res);
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail } = ctx;

      const tenantId = String(req.params.tenantId || '').trim();
      if (!UUID_REGEX.test(tenantId)) return res.status(400).json({ error: 'ID tenant tidak valid.' });

      const days = Number(req.body?.days || 1);
      if (!Number.isInteger(days) || days < 1 || days > 90) {
        return res.status(400).json({ error: 'Jumlah hari perpanjangan trial harus 1 - 90 hari.' });
      }

      const { data: beforeTenant } = await adminClient
        .from('tenants')
        .select('*')
        .eq('id', tenantId)
        .maybeSingle();

      if (!beforeTenant) return res.status(404).json({ error: 'Tenant tidak ditemukan.' });

      const baseMs = Math.max(
        Date.now(),
        beforeTenant.trial_ends_at ? new Date(beforeTenant.trial_ends_at).getTime() : 0
      );
      const nextTrialEnd = new Date(baseMs + days * 24 * 60 * 60 * 1000).toISOString();

      const { data: updatedTenant, error: updErr } = await adminClient
        .from('tenants')
        .update({
          status: 'trial',
          plan: 'trial',
          trial_ends_at: nextTrialEnd,
          updated_at: new Date().toISOString(),
        })
        .eq('id', tenantId)
        .select('*')
        .single();

      if (updErr || !updatedTenant) return res.status(500).json({ error: updErr?.message || 'Gagal memperpanjang trial.' });

      const reason = typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 300)
        : `Perpanjang masa uji coba +${days} hari oleh Developer`;

      await Promise.all([
        adminClient.from('subscription_history').insert({
          tenant_id: tenantId,
          event_type: 'trial_extended',
          from_plan: beforeTenant.plan,
          to_plan: 'trial',
          from_status: beforeTenant.status,
          to_status: 'trial',
          actor_user_id: callerUser.id,
          actor_email: callerEmail,
          notes: reason,
        }),
        writeAdminAuditLog(adminClient, {
          actorUserId: callerUser.id,
          actorEmail: callerEmail,
          action: 'tenant_trial_extended',
          targetType: 'tenant',
          targetId: tenantId,
          beforeData: { status: beforeTenant.status, trialEndsAt: beforeTenant.trial_ends_at },
          afterData: { status: 'trial', trialEndsAt: nextTrialEnd },
          reason,
          ipAddress: req.ip || null,
        }),
      ]);

      return res.json({ ok: true, trialEndsAt: nextTrialEnd });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  // Super Admin jalankan evaluasi shadow mode (hanya mencatat kandidat tanpa mengubah status tenant)
  app.post('/api/super-admin/lifecycle/evaluate-shadow', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res);
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail } = ctx;

      const platformCfg = await getBillingPlatformConfigs(adminClient);
      const graceDays = Math.max(1, Number(platformCfg.enforcement.gracePeriodDays || 1));

      const { data: loggedCount, error: rpcErr } = await adminClient.rpc(
        'evaluate_tenant_subscription_shadow',
        { p_grace_days: graceDays }
      );

      if (rpcErr) return res.status(500).json({ error: rpcErr.message });

      await writeAdminAuditLog(adminClient, {
        actorUserId: callerUser.id,
        actorEmail: callerEmail,
        action: 'lifecycle_shadow_evaluated',
        targetType: 'system',
        targetId: 'subscription_shadow_logs',
        afterData: { newlyLogged: loggedCount || 0, graceDays },
        ipAddress: req.ip || null,
      });

      return res.json({ ok: true, newlyLogged: loggedCount || 0, mode: 'shadow' });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  // Super Admin membuat workspace tenant baru + akun Owner awal (onboarding terkontrol pasca-demo WhatsApp)
  app.post('/api/super-admin/tenants/create', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateSuperAdmin(req, res);
      if (!ctx) return;
      const { adminClient, callerUser, callerEmail } = ctx;

      const storeName = typeof req.body?.storeName === 'string' ? req.body.storeName.trim() : '';
      const ownerName = typeof req.body?.ownerName === 'string' ? req.body.ownerName.trim() : '';
      const ownerEmail = typeof req.body?.ownerEmail === 'string' ? req.body.ownerEmail.trim().toLowerCase() : '';
      const ownerPassword = typeof req.body?.ownerPassword === 'string' ? req.body.ownerPassword : '';
      const rawPlan = typeof req.body?.plan === 'string' ? req.body.plan.trim().toLowerCase() : 'trial';
      const rawStatus = typeof req.body?.status === 'string' ? req.body.status.trim().toLowerCase() : '';
      const durationDaysRaw = Number(req.body?.durationDays);
      const reason =
        typeof req.body?.reason === 'string' && req.body.reason.trim()
          ? req.body.reason.trim().slice(0, 300)
          : 'Pembuatan tenant & akun owner baru oleh Super Admin';

      if (!storeName || storeName.length < 2 || storeName.length > 100) {
        return res.status(400).json({ error: 'Nama usaha wajib diisi (2 - 100 karakter).' });
      }
      if (!ownerName || ownerName.length < 2 || ownerName.length > 80) {
        return res.status(400).json({ error: 'Nama pemilik wajib diisi (2 - 80 karakter).' });
      }
      if (!EMAIL_REGEX.test(ownerEmail)) {
        return res.status(400).json({ error: 'Format email pemilik tidak valid.' });
      }
      if (ownerPassword.length < 6 || ownerPassword.length > 128) {
        return res.status(400).json({ error: 'Password awal minimal 6 karakter (maks 128 karakter).' });
      }
      if (!ALLOWED_TENANT_PLANS.has(rawPlan)) {
        return res.status(400).json({ error: 'Paket awal tidak valid. Pilih trial, basic, pro, atau enterprise.' });
      }

      const targetStatus = rawStatus || (rawPlan === 'trial' ? 'trial' : 'active');
      if (targetStatus !== 'trial' && targetStatus !== 'active') {
        return res.status(400).json({ error: 'Status awal tenant hanya boleh trial atau active.' });
      }

      const defaultDuration = rawPlan === 'trial' ? 1 : 30;
      const durationDays =
        Number.isInteger(durationDaysRaw) && durationDaysRaw >= 1 && durationDaysRaw <= 3650
          ? durationDaysRaw
          : defaultDuration;

      // Pastikan email belum dipakai profil lain atau daftar developer
      if (getSuperAdminEmails().has(ownerEmail)) {
        return res.status(409).json({
          error: 'Email ini terdaftar sebagai akun Developer / Super Admin. Gunakan email khusus pemilik toko.',
        });
      }

      const { data: existingProfile } = await adminClient
        .from('profiles')
        .select('id')
        .ilike('email', ownerEmail)
        .maybeSingle();
      if (existingProfile) {
        return res.status(409).json({ error: 'Email tersebut sudah terdaftar pada toko lain.' });
      }

      // Ambil kuota dari tabel subscription_plans agar dinamis sesuai database
      const { data: planRow } = await adminClient
        .from('subscription_plans')
        .select('code, max_branches, max_users_per_branch')
        .eq('code', rawPlan)
        .maybeSingle();

      const fallbackQuotas: Record<string, { branches: number; usersPerBranch: number }> = {
        trial: { branches: 1, usersPerBranch: 4 },
        basic: { branches: 1, usersPerBranch: 4 },
        pro: { branches: 3, usersPerBranch: 15 },
        enterprise: { branches: 5, usersPerBranch: 30 },
      };
      const q = fallbackQuotas[rawPlan] || fallbackQuotas.trial;
      const maxBranches = Math.max(1, Number(planRow?.max_branches ?? q.branches));
      const maxUsersPerBranch = Math.max(1, Number(planRow?.max_users_per_branch ?? q.usersPerBranch));
      const maxUsers = maxBranches * maxUsersPerBranch;

      // 1. Buat akun Auth di Supabase (langsung confirmed agar bisa langsung login)
      const { data: createdAuth, error: authErr } = await adminClient.auth.admin.createUser({
        email: ownerEmail,
        password: ownerPassword,
        email_confirm: true,
        user_metadata: {
          store_name: storeName,
          full_name: ownerName,
          provisioned_by_super_admin: true,
        },
      });

      if (authErr || !createdAuth?.user) {
        const msg = (authErr?.message || '').toLowerCase();
        if (msg.includes('already') || msg.includes('registered') || msg.includes('exists')) {
          return res.status(409).json({ error: 'Email tersebut sudah terdaftar di sistem autentikasi.' });
        }
        return res.status(500).json({ error: authErr?.message || 'Gagal membuat akun login pemilik.' });
      }

      const newUserId = createdAuth.user.id;
      let createdTenantId: string | null = null;

      try {
        const endIso = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString();

        // 2. Buat baris tenant
        const { data: newTenant, error: tenantErr } = await adminClient
          .from('tenants')
          .insert({
            name: storeName,
            owner_user_id: newUserId,
            plan: rawPlan,
            status: targetStatus,
            trial_ends_at: targetStatus === 'trial' ? endIso : null,
            current_period_end: targetStatus === 'active' ? endIso : null,
            max_users: maxUsers,
            max_branches: maxBranches,
            auto_renew: false,
          })
          .select(
            'id, name, owner_user_id, plan, status, trial_ends_at, current_period_end, past_due_since, grace_period_ends_at, max_users, max_branches, auto_renew, cancelled_at, cancel_at_period_end, created_at'
          )
          .single();

        if (tenantErr || !newTenant) {
          throw new Error(tenantErr?.message || 'Gagal membuat workspace tenant.');
        }
        createdTenantId = newTenant.id;

        // 3. Buat cabang pusat default
        const { data: defaultBranch, error: branchErr } = await adminClient
          .from('branches')
          .insert({
            tenant_id: createdTenantId,
            name: 'Cabang Pusat',
            code: 'PUSAT',
            is_default: true,
            is_active: true,
          })
          .select('id')
          .single();

        if (branchErr || !defaultBranch) {
          throw new Error(branchErr?.message || 'Gagal membuat cabang pusat default.');
        }

        // 4. Buat profil Admin / Owner
        const { error: profileErr } = await adminClient.from('profiles').insert({
          uuid: newUserId,
          tenant_id: createdTenantId,
          branch_id: defaultBranch.id,
          name: ownerName,
          level: 'Admin',
          position: 'Owner',
          email: ownerEmail,
        });
        if (profileErr) {
          throw new Error(profileErr.message || 'Gagal membuat profil owner.');
        }

        // 5. Inisialisasi sequence & pengaturan toko dasar
        const shortTitle = storeName.slice(0, 10) || 'Toko Cetak';
        await Promise.all([
          adminClient.from('app_sequences').upsert(
            { name: 'order_nota', tenant_id: createdTenantId, current_value: 1, prefix: 'INV-' },
            { onConflict: 'tenant_id,name' }
          ),
          adminClient.from('app_settings').upsert(
            [
              {
                key: 'storeInfo',
                tenant_id: createdTenantId,
                value: {
                  name: storeName,
                  shortTitle,
                  slogan: 'Slogan Percetakan Anda',
                  logoUrl: '',
                  address: '',
                  phone: '',
                  email: ownerEmail,
                  openHours: '',
                },
              },
              {
                key: 'themeSettings',
                tenant_id: createdTenantId,
                value: { primaryHex: '#db2777', presetId: 'magenta' },
              },
              {
                key: 'paymentMethods',
                tenant_id: createdTenantId,
                value: [{ id: 'cash-default', name: 'Tunai', type: 'Tunai', details: 'Pembayaran tunai di kasir' }],
              },
            ],
            { onConflict: 'tenant_id,key' }
          ),
          adminClient.from('subscription_history').insert({
            tenant_id: createdTenantId,
            event_type: targetStatus === 'trial' ? 'trial_started' : 'manual_override',
            from_plan: null,
            to_plan: rawPlan,
            from_status: null,
            to_status: targetStatus,
            actor_user_id: callerUser.id,
            actor_email: callerEmail,
            notes: `${reason} (${durationDays} hari)`,
          }),
          writeAdminAuditLog(adminClient, {
            actorUserId: callerUser.id,
            actorEmail: callerEmail,
            action: 'tenant_created_by_super_admin',
            targetType: 'tenant',
            targetId: createdTenantId,
            afterData: {
              storeName,
              ownerName,
              ownerEmail,
              plan: rawPlan,
              status: targetStatus,
              durationDays,
              maxUsers,
              maxBranches,
            },
            reason,
            ipAddress: req.ip || null,
          }),
        ]);

        return res.status(201).json({
          ok: true,
          tenant: {
            id: newTenant.id,
            name: newTenant.name,
            ownerUserId: newTenant.owner_user_id,
            ownerEmail,
            ownerName,
            plan: newTenant.plan,
            status: newTenant.status,
            trialEndsAt: newTenant.trial_ends_at,
            currentPeriodEnd: newTenant.current_period_end,
            maxUsers: newTenant.max_users,
            maxBranches: newTenant.max_branches,
            userCount: 1,
            branchCount: 1,
            orderCount: 0,
            createdAt: newTenant.created_at,
          },
        });
      } catch (provisionErr: unknown) {
        if (createdTenantId) {
          await adminClient.from('tenants').delete().eq('id', createdTenantId);
        }
        await adminClient.auth.admin.deleteUser(newUserId);
        const msg = provisionErr instanceof Error ? provisionErr.message : 'Gagal menyiapkan workspace toko baru.';
        return res.status(500).json({ error: msg });
      }
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Terjadi kesalahan server.' });
    }
  });

  // ============================================================================
  // TENANT EXCEL BACKUP IMPORT ROUTES (Hanya Admin/Owner Toko Aktif)
  // ============================================================================
  app.get('/api/tenant/import-backup/status', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res);
      if (!ctx) return;
      const { adminClient, callerProfile, tenant } = ctx;
      const tenantId = callerProfile.tenant_id as string;

      const countTables = [
        'categories',
        'products',
        'finishings',
        'customers',
        'suppliers',
        'inventory',
        'employees',
        'orders',
        'receivables',
        'expenses',
        'attendance',
      ];

      const [countResults, defaultBranchRes, storeInfoRes] = await Promise.all([
        Promise.all(
          countTables.map(async (tbl) => {
            const { count, error } = await adminClient
              .from(tbl)
              .select('*', { count: 'exact', head: true })
              .eq('tenant_id', tenantId);
            return { table: tbl, count: error ? 0 : (count || 0) };
          })
        ),
        adminClient
          .from('branches')
          .select('id, name, code')
          .eq('tenant_id', tenantId)
          .eq('is_active', true)
          .order('is_default', { ascending: false })
          .order('created_at', { ascending: true })
          .limit(1)
          .maybeSingle(),
        adminClient
          .from('app_settings')
          .select('value')
          .eq('tenant_id', tenantId)
          .eq('key', 'storeInfo')
          .maybeSingle(),
      ]);

      const existingCounts: Record<string, number> = {};
      let totalExistingKeyRows = 0;
      for (const item of countResults) {
        existingCounts[item.table] = item.count;
        totalExistingKeyRows += item.count;
      }

      return res.json({
        ok: true,
        tenantId,
        tenantName: tenant.name,
        defaultBranchId: defaultBranchRes.data?.id || null,
        defaultBranchName: defaultBranchRes.data?.name || 'Cabang Pusat',
        existingCounts,
        totalExistingKeyRows,
        existingStoreInfo:
          storeInfoRes.data?.value && typeof storeInfoRes.data.value === 'object'
            ? storeInfoRes.data.value
            : null,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memeriksa status data toko aktif.',
      });
    }
  });

  app.get('/api/tenant/export-backup/table', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res, { allowSuspended: true });
      if (!ctx) return;
      const { adminClient, callerProfile } = ctx;
      const tenantId = callerProfile.tenant_id as string;

      const rawTable = typeof req.query?.table === 'string' ? req.query.table.trim() : '';
      const isAllowedExportTable = rawTable === 'profiles' || IMPORTABLE_TABLES_ALLOWLIST.has(rawTable);
      if (!rawTable || !isAllowedExportTable) {
        return res.status(400).json({ error: 'Jenis data tidak valid untuk diekspor.' });
      }

      const spec = BACKUP_TABLE_SPEC_MAP[rawTable];
      if (!spec) {
        return res.status(400).json({ error: 'Konfigurasi data tidak ditemukan.' });
      }

      const rawOffset = Number(req.query?.offset ?? 0);
      const rawLimit = Number(req.query?.limit ?? 1000);
      const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.trunc(rawOffset) : 0;
      const limit = Number.isFinite(rawLimit) ? Math.min(1000, Math.max(1, Math.trunc(rawLimit))) : 1000;

      const selectCols =
        rawTable === 'profiles'
          ? 'id, uuid, name, level, position, email, created_at'
          : spec.pkMode === 'auto_id'
          ? ['id', ...spec.columns.map((c) => c.name)].map((c) => `"${c}"`).join(', ')
          : spec.columns.map((c) => `"${c.name}"`).join(', ');

      const orderCol = spec.pkMode === 'auto_id' || rawTable === 'profiles'
        ? 'id'
        : spec.compositePkCol || spec.columns[0].name;

      const { data, count, error } = await adminClient
        .from(rawTable)
        .select(selectCols, { count: 'exact' })
        .eq('tenant_id', tenantId)
        .order(orderCol, { ascending: true })
        .range(offset, offset + limit - 1);

      if (error) {
        return res.status(500).json({ error: `Gagal mengambil data ${spec.displayName}.` });
      }

      const rows = Array.isArray(data) ? data : [];
      const totalCount = typeof count === 'number' ? count : offset + rows.length;
      const hasMore = offset + rows.length < totalCount;

      return res.json({
        ok: true,
        table: rawTable,
        rows,
        totalCount,
        hasMore,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menyiapkan data cadangan.',
      });
    }
  });

  app.post('/api/tenant/import-backup/reset', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res);
      if (!ctx) return;
      const { adminClient, callerProfile, tenant } = ctx;
      const tenantId = callerProfile.tenant_id as string;

      if (req.body?.confirmReset !== true) {
        return res.status(400).json({ error: 'Konfirmasi pembersihan data wajib dikirim.' });
      }

      const mode = req.body?.mode === 'standalone_reset' ? 'standalone_reset' : 'before_import';

      if (mode === 'standalone_reset') {
        const typedName = typeof req.body?.confirmStoreName === 'string' ? req.body.confirmStoreName.trim() : '';
        const { data: storeInfoRow } = await adminClient
          .from('app_settings')
          .select('value')
          .eq('tenant_id', tenantId)
          .eq('key', 'storeInfo')
          .maybeSingle();

        const allowedNames = new Set<string>();
        if (tenant.name && tenant.name.trim()) allowedNames.add(tenant.name.trim());
        const storeInfoObj =
          storeInfoRow?.value && typeof storeInfoRow.value === 'object'
            ? (storeInfoRow.value as { name?: unknown })
            : null;
        if (typeof storeInfoObj?.name === 'string' && storeInfoObj.name.trim()) {
          allowedNames.add(storeInfoObj.name.trim());
        }

        if (!typedName || !allowedNames.has(typedName)) {
          return res.status(400).json({
            error: 'Nama toko konfirmasi tidak sesuai. Ketik nama toko dengan tepat untuk melanjutkan reset.',
          });
        }
      }

      const clearedTables: string[] = [];
      const errors: Array<{ table: string; error: string }> = [];

      // Hapus seluruh data operasional tenant ini secara berurutan (anak -> induk),
      // tidak menyentuh tenants, branches, profiles (tim toko), maupun data tenant lain.
      for (const table of RESET_ORDER_TABLES) {
        let query = adminClient.from(table).delete().eq('tenant_id', tenantId);
        if (table === 'app_settings') {
          if (mode === 'standalone_reset') {
            query = query.not('key', 'in', '("themeSettings","storeInfo")');
          } else {
            query = query.neq('key', 'themeSettings');
          }
        }
        const { error } = await query;
        if (error) {
          errors.push({ table, error: error.message });
        } else {
          clearedTables.push(table);
        }
      }

      // Pada reset penuh mandiri, siapkan kembali nomor nota mulai 1 dan metode bayar dasar Tunai
      if (mode === 'standalone_reset') {
        await Promise.all([
          adminClient.from('app_sequences').upsert(
            { name: 'order_nota', tenant_id: tenantId, current_value: 1, prefix: 'INV-' },
            { onConflict: 'tenant_id,name' }
          ),
          adminClient.from('app_settings').upsert(
            {
              key: 'paymentMethods',
              tenant_id: tenantId,
              value: [{ id: 'cash-default', name: 'Tunai', type: 'Tunai', details: 'Pembayaran tunai di kasir' }],
            },
            { onConflict: 'tenant_id,key' }
          ),
        ]);
      }

      return res.json({
        ok: errors.length === 0,
        clearedTables,
        errors,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal membersihkan data operasional toko.',
      });
    }
  });

  app.post('/api/tenant/import-backup/batch', async (req: Request, res: Response) => {
    try {
      const ctx = await authenticateTenantAdmin(req, res);
      if (!ctx) return;
      const { adminClient, callerProfile } = ctx;
      const tenantId = callerProfile.tenant_id as string;

      const rawTable = typeof req.body?.table === 'string' ? req.body.table.trim() : '';
      if (!rawTable || !IMPORTABLE_TABLES_ALLOWLIST.has(rawTable)) {
        return res.status(400).json({ error: `Tabel "${rawTable}" tidak diizinkan untuk impor backup.` });
      }

      const spec = BACKUP_TABLE_SPEC_MAP[rawTable];
      if (!spec || spec.pkMode === 'skip_profiles') {
        return res.status(400).json({ error: `Spesifikasi tabel "${rawTable}" tidak valid.` });
      }

      const rawRows = req.body?.rows;
      if (!Array.isArray(rawRows) || rawRows.length === 0) {
        return res.status(400).json({ error: 'Batch baris tidak boleh kosong.' });
      }
      if (rawRows.length > 500) {
        return res.status(400).json({ error: 'Maksimal 500 baris per permintaan batch.' });
      }

      let defaultBranchId: string | null = null;
      if (rawTable === 'orders') {
        const { data: branchRow } = await adminClient
          .from('branches')
          .select('id')
          .eq('tenant_id', tenantId)
          .eq('is_active', true)
          .order('is_default', { ascending: false })
          .order('created_at', { ascending: true })
          .limit(1)
          .maybeSingle();
        defaultBranchId = branchRow?.id || null;
      }

      interface PreparedBatchRow {
        rowNumber: number;
        oldId: number | string | null;
        payload: Record<string, unknown>;
      }

      const prepared: PreparedBatchRow[] = [];
      const rowErrors: Array<{ rowNumber: number; error: string }> = [];

      for (let i = 0; i < rawRows.length; i++) {
        const entry = rawRows[i];
        if (!entry || typeof entry !== 'object') {
          rowErrors.push({ rowNumber: i + 1, error: 'Format baris bukan objek valid.' });
          continue;
        }
        const entryObj = entry as Record<string, unknown>;
        const rowNumber =
          typeof entryObj.__rowNumber === 'number' && Number.isFinite(entryObj.__rowNumber)
            ? entryObj.__rowNumber
            : i + 1;
        const oldId =
          typeof entryObj.__oldId === 'number' || typeof entryObj.__oldId === 'string'
            ? entryObj.__oldId
            : null;
        const sourceData =
          entryObj.data && typeof entryObj.data === 'object'
            ? (entryObj.data as Record<string, unknown>)
            : entryObj;

        // Filter ketat app_settings hanya untuk key aktif SaaS
        if (rawTable === 'app_settings') {
          const settingKey = typeof sourceData.key === 'string' ? sourceData.key.trim() : '';
          if (!ACTIVE_APP_SETTINGS_KEYS.has(settingKey)) {
            continue;
          }
        }

        const sanitized: Record<string, unknown> = {
          tenant_id: tenantId,
        };

        if (rawTable === 'orders' && defaultBranchId) {
          sanitized.branch_id = defaultBranchId;
        }

        let rowValid = true;
        for (const col of spec.columns) {
          const coerced = coerceColumnValue(sourceData[col.name], col);
          if (!coerced.ok) {
            rowErrors.push({ rowNumber, error: coerced.error });
            rowValid = false;
            break;
          }
          sanitized[col.name] = coerced.value;
        }

        if (!rowValid) continue;

        // Pastikan kolom id tidak pernah dikirim untuk tabel auto_id agar bebas bentrok antar tenant
        if (spec.pkMode === 'auto_id') {
          delete sanitized.id;
        }

        prepared.push({ rowNumber, oldId, payload: sanitized });
      }

      if (prepared.length === 0) {
        return res.json({
          ok: rowErrors.length === 0,
          table: rawTable,
          insertedCount: 0,
          failedCount: rowErrors.length,
          idMappings: [],
          rowErrors,
        });
      }

      let insertedCount = 0;
      const idMappings: Array<{ oldId: number | string; newId: number }> = [];

      if (spec.pkMode === 'auto_id') {
        const writeAutoChunk = async (chunk: PreparedBatchRow[]): Promise<void> => {
          const { data, error } = await adminClient
            .from(rawTable)
            .insert(chunk.map((item) => item.payload))
            .select('id');

          if (!error && Array.isArray(data)) {
            insertedCount += data.length;
            if (spec.needsIdMap) {
              for (let idx = 0; idx < Math.min(chunk.length, data.length); idx++) {
                const oldKey = chunk[idx].oldId;
                const newIdVal = Number((data[idx] as { id?: unknown }).id);
                if (oldKey !== null && Number.isFinite(newIdVal)) {
                  idMappings.push({ oldId: oldKey, newId: newIdVal });
                }
              }
            }
            return;
          }

          if (chunk.length > 50) {
            for (let s = 0; s < chunk.length; s += 50) {
              await writeAutoChunk(chunk.slice(s, s + 50));
            }
            return;
          }

          if (chunk.length > 1) {
            for (const single of chunk) {
              await writeAutoChunk([single]);
            }
            return;
          }

          rowErrors.push({
            rowNumber: chunk[0].rowNumber,
            error: error?.message || 'Gagal menyimpan baris.',
          });
        };

        await writeAutoChunk(prepared);
      } else {
        // Composite PK (tenant_id, compositePkCol): deduplikasi dalam 1 batch agar upsert Postgres tidak error
        const pkCol = spec.compositePkCol!;
        const dedupMap = new Map<string, PreparedBatchRow>();
        for (const item of prepared) {
          const pkVal = String(item.payload[pkCol] ?? '');
          dedupMap.set(pkVal, item);
        }
        const dedupedRows = Array.from(dedupMap.values());
        const onConflictTarget = `tenant_id,${pkCol}`;

        const writeUpsertChunk = async (chunk: PreparedBatchRow[]): Promise<void> => {
          const { error } = await adminClient
            .from(rawTable)
            .upsert(
              chunk.map((item) => item.payload),
              { onConflict: onConflictTarget }
            );

          if (!error) {
            insertedCount += chunk.length;
            return;
          }

          if (chunk.length > 50) {
            for (let s = 0; s < chunk.length; s += 50) {
              await writeUpsertChunk(chunk.slice(s, s + 50));
            }
            return;
          }

          if (chunk.length > 1) {
            for (const single of chunk) {
              await writeUpsertChunk([single]);
            }
            return;
          }

          rowErrors.push({
            rowNumber: chunk[0].rowNumber,
            error: error?.message || 'Gagal menyimpan baris.',
          });
        };

        await writeUpsertChunk(dedupedRows);
      }

      return res.json({
        ok: rowErrors.length === 0,
        table: rawTable,
        insertedCount,
        failedCount: rowErrors.length,
        idMappings,
        rowErrors,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Terjadi kesalahan saat memproses batch impor.',
      });
    }
  });

  return app;
}

async function startServer() {
  const app = createApiApp();
  const PORT = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== 'production') {
    const vitePkg = 'vite';
    const { createServer: createViteServer } = (await import(vitePkg)) as typeof import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
    const hasUrl = Boolean((process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim());
    const serviceKeyStatus = inspectServiceRoleKey(process.env.SUPABASE_SERVICE_ROLE_KEY || '');
    const envSource =
      [loadedEnvLocal ? '.env.local' : '', loadedEnvDefault ? '.env' : ''].filter(Boolean).join(', ') ||
      'process.env';
    if (!hasUrl || !serviceKeyStatus.configured || serviceKeyStatus.isWrongAnonKey) {
      console.warn(
        `[Env:${envSource}] Peringatan: Konfigurasi Supabase server belum siap (URL=${hasUrl ? 'OK' : 'KOSONG'}, SERVICE_ROLE_KEY=${
          !serviceKeyStatus.configured
            ? 'KOSONG'
            : serviceKeyStatus.isWrongAnonKey
            ? 'SALAH (terisi anon key)'
            : 'OK'
        }).`
      );
    } else {
      console.log(`[Env:${envSource}] Supabase Admin server siap.`);
    }
  });
}

const isServerlessRuntime = Boolean(
  process.env.VERCEL || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NOW_REGION
);

if (!isServerlessRuntime) {
  void startServer();
}
