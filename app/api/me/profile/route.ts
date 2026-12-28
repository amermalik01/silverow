// app/api/me/profile/route.ts
// GET: my own record in full. PUT: change the details I keep myself (HR keeps the rest). Only a login is needed.

import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { withSelf } from "@/lib/auth/self";
import { ProfileService } from "@/lib/services/profile/profile.service";
import { myDetailsUpdateSchema } from "@/lib/validations/profile.schema";
import type { MyDetails } from "@/types/profile";

const reply = (details: MyDetails | null) =>
  details
    ? NextResponse.json({ data: details })
    : NextResponse.json({ error: "Your login isn't linked to an employee record" }, { status: 404 });

export const GET = withSelf(async (_req, _context: unknown, self) => {
  try {
    return reply(await ProfileService.details(self));
  } catch (err) {
    console.error("[MY DETAILS]", err);
    return NextResponse.json({ error: "Could not load your details" }, { status: 500 });
  }
});

export const PUT = withSelf(async (req, _context: unknown, self) => {
  try {
    return reply(await ProfileService.updateDetails(self, myDetailsUpdateSchema.parse(await req.json())));
  } catch (err) {
    if (err instanceof ZodError || err instanceof SyntaxError) {
      const message = err instanceof ZodError ? err.issues[0]?.message : undefined;
      return NextResponse.json({ error: message ?? "Could not read your changes" }, { status: 400 });
    }
    console.error("[MY DETAILS]", err);
    return NextResponse.json({ error: "Could not save your details" }, { status: 500 });
  }
});
