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

const nextConfig: NextConfig = {
  /* config options here */
  env: {
    NEXT_PUBLIC_APP_VERSION: appVersion(),
  },
};

export default nextConfig;
