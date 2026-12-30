// /middleware.ts
//
// Pages: signed in, right company, temporary password changed first.
// API: each route checks the session and permissions itself; here only a login that must change
// its password, or set up two-factor authentication, is held to its own routes until it does.

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

/** API routes a login with a temporary or expired password can still call. */
const API_WHILE_CHANGING_PASSWORD = ["/api/auth/", "/api/me"];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (pathname.startsWith("/api")) {
    if (pathname.startsWith("/api/auth/") || pathname.startsWith("/api/uploadthing")) return NextResponse.next();
    const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
    if (token?.must_change_password && !API_WHILE_CHANGING_PASSWORD.some((p) => pathname.startsWith(p))) {
      return NextResponse.json({ error: "Change your password first." }, { status: 403 });
    }
    if (token?.mfa_setup_required && !API_WHILE_CHANGING_PASSWORD.some((p) => pathname.startsWith(p))) {
      return NextResponse.json({ error: "Set up two-factor authentication first." }, { status: 403 });
    }
    return NextResponse.next();
  }

  const isPublicRoute =
    pathname === "/login" ||
    pathname.startsWith("/_next") ||
    pathname.includes(".");

  if (isPublicRoute) return NextResponse.next();

  const token = await getToken({
    req,
    secret: process.env.NEXTAUTH_SECRET,
  });

  // No token, or a signed-out one (password changed elsewhere, login blocked, company suspended)
  if (!token || token.revoked || !token.sub) {
    return NextResponse.redirect(new URL("/login", req.url));
  }

  // ADMIN ROUTES
  if (pathname.startsWith("/admin")) {
    if (!token.is_platform_admin) {
      return NextResponse.redirect(new URL("/login", req.url));
    }
  }

  // COMPANY ROUTES
  const slug = pathname.split("/")[1];

  if (slug && slug !== "admin") {
    if (token.company_slug !== slug && !token.is_platform_admin) {
      return NextResponse.redirect(new URL("/login", req.url));
    }
  }

  // TEMPORARY PASSWORD: change it before using the system.
  if (token.must_change_password && token.company_slug) {
    const profilePath = `/${token.company_slug}/profile`;

    if (pathname !== profilePath) {
      const url = new URL(profilePath, req.url);
      url.searchParams.set("change-password", "1");
      return NextResponse.redirect(url);
    }
  }

  // TWO-FACTOR REQUIRED by the company and not set up yet: My Profile only.
  if (token.mfa_setup_required && token.company_slug) {
    const profilePath = `/${token.company_slug}/profile`;

    if (pathname !== profilePath) {
      const url = new URL(profilePath, req.url);
      url.searchParams.set("setup-2fa", "1");
      return NextResponse.redirect(url);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
