// app/api/me/password/route.ts
// The signed-in person's own password.

import { NextRequest, NextResponse } from "next/server";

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

    const result = await UserService.changeOwnPassword(
      auth.ctx.userId,
      parsed.data.current_password,
      parsed.data.new_password,
    );

    if (!result.ok) return userErrorResponse(result.reason);

    return NextResponse.json({ data: { ok: true } });
  } catch (err) {
    console.error(err);

    return NextResponse.json({ error: "Failed to change password" }, { status: 500 });
  }
}
