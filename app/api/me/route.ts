// app/api/me/route.ts
// My Profile: the signed-in person's own details. Only a login is needed.

import { NextResponse } from "next/server";

import { withSelf } from "@/lib/auth/self";
import { ProfileService } from "@/lib/services/profile/profile.service";

export const GET = withSelf(async (_req, _context: unknown, self) => {
  try {
    return NextResponse.json({ data: await ProfileService.me(self) });
  } catch (err) {
    console.error("[PROFILE]", err);
    return NextResponse.json({ error: "Could not load your profile" }, { status: 500 });
  }
});
