import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import {
  isAttendantAllowedAdminPath,
  isAttendantProfile,
  isStaffProfile,
} from "@/lib/auth/admin-guard";
import { isCourierProfile } from "@/lib/auth/courier-guard";
import { getPublicSupabaseEnv } from "@/lib/supabase/config";

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isCourierArea = pathname.startsWith("/entregador");
  const loginPath = isCourierArea ? "/entregador/login" : "/admin/login";
  const homePath = isCourierArea ? "/entregador" : "/admin";
  const isLoginPage = pathname === loginPath;

  const env = getPublicSupabaseEnv();
  if (!env) {
    if (isLoginPage) {
      return NextResponse.next();
    }
    const loginUrl = new URL(loginPath, request.url);
    loginUrl.searchParams.set("error", "config");
    return NextResponse.redirect(loginUrl);
  }

  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const supabase = createServerClient(env.url, env.anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        response = NextResponse.next({
          request,
        });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    if (isLoginPage) {
      return response;
    }
    const loginUrl = new URL(loginPath, request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role, active")
    .eq("id", user.id)
    .maybeSingle();

  const hasAccess = isCourierArea
    ? isCourierProfile(profile)
    : isStaffProfile(profile);

  if (isLoginPage) {
    if (hasAccess) {
      return NextResponse.redirect(new URL(homePath, request.url));
    }
    return response;
  }

  if (!hasAccess) {
    const loginUrl = new URL(loginPath, request.url);
    loginUrl.searchParams.set("error", "unauthorized");
    return NextResponse.redirect(loginUrl);
  }

  if (
    !isCourierArea &&
    isAttendantProfile(profile) &&
    !isAttendantAllowedAdminPath(pathname)
  ) {
    return NextResponse.redirect(new URL("/admin", request.url));
  }

  return response;
}

export const config = {
  matcher: ["/admin/:path*", "/entregador/:path*", "/garcom", "/garcom/:path*"],
};
