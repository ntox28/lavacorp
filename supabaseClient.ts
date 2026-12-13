import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { authStorageAdapter } from './src/utils/authStorageAdapter';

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
