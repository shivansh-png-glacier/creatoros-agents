import { createClient } from '@supabase/supabase-js';

// Supabase is optional. If the env vars are missing (e.g. a fresh local
// checkout before setup), `supabase` is null and the app still loads:
// guests can generate campaigns, and sign-in / saving are disabled
// with a clear hint instead of crashing.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = supabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;
