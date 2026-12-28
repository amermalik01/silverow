// lib/hr/attendance-network.ts
// Where someone is checking in from, and whether HR approved that network. Server only.

import { BlockList, isIP } from "node:net";

import type { ApprovedNetwork, AttendanceNetwork } from "@/types/hr/attendance";

/** The caller's address. Vercel sets these headers itself, so they can't be faked there. */
export function clientIp(req: Request): string | null {
  const raw = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0] ?? "";
  // An IPv4 address can arrive written as IPv6: ::ffff:203.0.113.10
  const ip = raw.trim().replace(/^::ffff:(?=\d+\.)/i, "");
  return isIP(ip) ? ip : null;
}

function covers(address: string, ip: string): boolean {
  const [base, prefix] = address.split("/");
  const family = isIP(base);
  if (!family || family !== isIP(ip)) return false;

  const type = family === 6 ? "ipv6" : "ipv4";
  const list = new BlockList();
  list.addSubnet(base, prefix === undefined ? (family === 6 ? 128 : 32) : Number(prefix), type);
  return list.check(ip, type);
}

export function checkNetwork(ip: string | null, approved: ApprovedNetwork[]): AttendanceNetwork {
  if (approved.length === 0) return { ip, status: "open", name: null };

  const match = ip ? approved.find((n) => covers(n.address, ip)) : undefined;
  return match ? { ip, status: "approved", name: match.name } : { ip, status: "blocked", name: null };
}
