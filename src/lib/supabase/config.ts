export function isValidHttpUrl(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      !parsed.hostname.includes("your-project-ref")
    );
  } catch {
    return false;
  }
}

export function getPublicSupabaseEnv(): {
  url: string;
  anonKey: string;
} | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (
    !isValidHttpUrl(url) ||
    !anonKey ||
    anonKey.includes("your-anon-public-key")
  ) {
    return null;
  }

  return { url, anonKey };
}

export function hasPublicSupabaseEnv(): boolean {
  return getPublicSupabaseEnv() !== null;
}

export function getAdminSupabaseEnv(): {
  url: string;
  serviceRoleKey: string;
} | null {
  const pub = getPublicSupabaseEnv();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (
    !pub ||
    !serviceRoleKey ||
    serviceRoleKey.includes("your-service-role-secret-key")
  ) {
    return null;
  }

  return { url: pub.url, serviceRoleKey };
}

export function hasAdminSupabaseEnv(): boolean {
  return getAdminSupabaseEnv() !== null;
}
