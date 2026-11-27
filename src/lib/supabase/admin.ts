import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { getAdminSupabaseEnv } from "@/lib/supabase/config";

export function createAdminClient() {
  if (typeof window !== "undefined") {
    throw new Error(
      "createAdminClient nunca pode ser executado em código client-side."
    );
  }

  const env = getAdminSupabaseEnv();
  if (!env) {
    throw new Error(
      "Variável SUPABASE_SERVICE_ROLE_KEY ou URL do Supabase não configurada."
    );
  }

  return createSupabaseClient(env.url, env.serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
