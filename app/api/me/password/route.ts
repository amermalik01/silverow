// app/api/me/password/route.ts
// The signed-in person's own password.

import { NextRequest, NextResponse } from "next/server";

import { getToken } from "next-auth/jwt";

import { authorize } from "@/lib/auth/authorize";
import { UserService } from "@/lib/services/auth/user.service";
import { changeOwnPasswordSchema } from "@/lib/validations/user.schema";

import { userErrorResponse } from "@/app/api/setup/users/errors";

export async function GET() {
  try {
    const auth = await authorize("signed-in");

    if (!auth.ok) return auth.response;

    const mustChange = await UserService.mustChangePassword(auth.ctx.userId);

    return NextResponse.json(
      { must_change_password: mustChange },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error(err);

    return NextResponse.json({ error: "Failed to load password status" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await authorize("signed-in");

    if (!auth.ok) return auth.response;

    const parsed = changeOwnPasswordSchema.safeParse(await req.json());

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid password" },
        { status: 400 },
      );
    }

    // This session stays signed in; every other session of the login is signed out
    const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });

    const result = await UserService.changeOwnPassword(
      auth.ctx.userId,
      parsed.data.current_password,
      parsed.data.new_password,
      typeof token?.sid === "string" ? token.sid : null,
    );

    if (!result.ok) return userErrorResponse(result.reason, result.message);

    return NextResponse.json({ data: { ok: true } });
  } catch (err) {
    console.error(err);

    return NextResponse.json({ error: "Failed to change password" }, { status: 500 });
  }
}
