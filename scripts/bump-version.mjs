// scripts/bump-version.mjs
//
// Runs before every `npm run build` (the "prebuild" script) and moves the app version
// in version.json up by one: 1.0.0 -> 1.0.1 -> ... -> 1.0.99 -> 1.1.0 -> ...
// The first number always stays 1, so the version never becomes 2.0.0.
// Once the middle number reaches 99 only the last number keeps rising (1.99.100, ...).
//
// The sidebar shows the version (next.config.ts passes it to the app as NEXT_PUBLIC_APP_VERSION).
// Set SKIP_VERSION_BUMP=1 to build without changing the number.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const MAJOR = 1;
const ROLL_AT = 100; // last number rolls into the middle number at 100
const MAX_MINOR = 99;

const file = join(dirname(fileURLToPath(import.meta.url)), "..", "version.json");

if (process.env.SKIP_VERSION_BUMP === "1") {
  console.log("[version] SKIP_VERSION_BUMP=1, version left unchanged.");
  process.exit(0);
}

let current = "1.0.0";
try {
  current = String(JSON.parse(readFileSync(file, "utf8")).version || current);
} catch {
  // No file yet: start from 1.0.0
}

const [, minorRaw = "0", patchRaw = "0"] = current.split(".");
let minor = Math.max(0, Number.parseInt(minorRaw, 10) || 0);
let patch = Math.max(0, Number.parseInt(patchRaw, 10) || 0) + 1;

if (patch >= ROLL_AT && minor < MAX_MINOR) {
  minor += 1;
  patch = 0;
}

const next = `${MAJOR}.${minor}.${patch}`;
writeFileSync(file, `${JSON.stringify({ version: next }, null, 2)}\n`);
console.log(`[version] ${current} -> ${next}`);
