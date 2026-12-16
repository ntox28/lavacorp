import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  authStorageAdapter,
  devAuthStorageAdapter,
  DEV_PORTAL_AUTH_STORAGE_KEY,
} from './src/utils/authStorageAdapter';

// Konfigurasi Supabase dibaca dari environment variables (tidak di-hardcode di source code).
// Atur VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY di .env.local atau Environment Secrets platform Anda.
const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase: SupabaseClient = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        storage: authStorageAdapter,
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : (null as unknown as SupabaseClient);

/**
 * Klien Supabase terisolasi khusus Developer Portal (`/dev/admin` & `admin.nalamedia.com`).
 * Menggunakan storageKey & adapter `sessionStorage` murni terpisah dari klien POS (`supabase`)
 * agar sesi Developer tidak pernah bercampur dengan sesi POS, Ingat Perangkat, maupun Perangkat Tertaut.
 */
export const devSupabase: SupabaseClient = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        storage: devAuthStorageAdapter,
        storageKey: DEV_PORTAL_AUTH_STORAGE_KEY,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    })
  : (null as unknown as SupabaseClient);
