import type { NextConfig } from "next";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** App version from version.json (raised by scripts/bump-version.mjs before each build). */
function appVersion(): string {
  try {
    const raw = JSON.parse(readFileSync(join(process.cwd(), "version.json"), "utf8")) as { version?: string };
    return raw.version || "1.0.0";
  } catch {
    return "1.0.0";
  }
}

/**
 * Content Security Policy. Sent as Report-Only for now: the browser only reports what it would
 * block (see the console). Once nothing legitimate is reported, rename the header to
 * "Content-Security-Policy" to enforce it.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob: https://utfs.io https://*.ufs.sh https://*.utfs.io",
  "font-src 'self' data: https://fonts.gstatic.com",
  "connect-src 'self' https://*.uploadthing.com https://*.ingest.uploadthing.com https://utfs.io https://*.ufs.sh https://api.iconify.design https://api.simplesvg.com https://api.unisvg.com",
  "frame-src 'self' blob: https://utfs.io https://*.ufs.sh",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const SECURITY_HEADERS = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Content-Security-Policy-Report-Only", value: CSP },
];

const nextConfig: NextConfig = {
  /* config options here */
  poweredByHeader: false,
  env: {
    NEXT_PUBLIC_APP_VERSION: appVersion(),
  },
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      // Signed-in data is never cached by browsers or proxies
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
    ];
  },
};

export default nextConfig;
