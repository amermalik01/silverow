// lib/auth/secret-box.ts
//
// Encrypts secrets kept in the database (two-factor keys) with AES-256-GCM.
// Key: MFA_ENCRYPTION_KEY (32 random bytes, base64: `openssl rand -base64 32`). Without it a key
// is derived from NEXTAUTH_SECRET, so set MFA_ENCRYPTION_KEY in production and never change it
// afterwards (existing two-factor keys could no longer be read).

import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "crypto";

function key(): Buffer {
  const configured = process.env.MFA_ENCRYPTION_KEY;
  if (configured) {
    const k = Buffer.from(configured, "base64");
    if (k.length !== 32) throw new Error("MFA_ENCRYPTION_KEY must be 32 bytes, base64-encoded");
    return k;
  }
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("Set MFA_ENCRYPTION_KEY (or NEXTAUTH_SECRET) to use two-factor authentication");
  return createHash("sha256").update(`silverow-mfa:${secret}`).digest();
}

/** "v1:<iv>:<tag>:<data>", base64url parts. */
export function seal(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(":");
}

export function open(sealed: string): string {
  const [v, iv, tag, data] = sealed.split(":");
  if (v !== "v1" || !iv || !tag || !data) throw new Error("Unreadable secret");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

/** Keyed hash for one-time values (recovery codes, sign-in tickets): fast, and useless without the key. */
export function keyedHash(value: string): string {
  return createHmac("sha256", key()).update(value).digest("hex");
}
