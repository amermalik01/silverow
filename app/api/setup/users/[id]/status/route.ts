// app/api/setup/users/[id]/status/route.ts
// Block or allow sign-in.

import { NextRequest, NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { UserService } from "@/lib/services/auth/user.service";
import { userStatusSchema } from "@/lib/validations/user.schema";

import { userErrorResponse } from "../../errors";

type Params = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  try {
    const auth = await authorize("hr_roles.edit");

    if (!auth.ok) return auth.response;

    const { id } = await params;

    const parsed = userStatusSchema.safeParse(await req.json());

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid status" }, { status: 400 });
    }

    const result = await UserService.setStatus(
      auth.ctx.companyId,
      { userId: auth.ctx.userId, isAdmin: auth.ctx.isAdmin },
      id,
      parsed.data.status,
    );

    if (!result.ok) return userErrorResponse(result.reason);

    return NextResponse.json({ data: { id: result.id, status: parsed.data.status } });
  } catch (err) {
    console.error(err);

    return NextResponse.json({ error: "Failed to change sign-in status" }, { status: 500 });
  }
}
