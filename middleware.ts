// /middleware.ts

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  const isPublicRoute =
    pathname === "/login" ||
    pathname.startsWith("/api") ||
    pathname.startsWith("/_next") ||
    pathname.includes(".");

  if (isPublicRoute) return NextResponse.next();

  const token = await getToken({
    req,
    secret: process.env.NEXTAUTH_SECRET,
  });

  if (!token) {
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

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};

