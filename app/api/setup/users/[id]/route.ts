// app/api/setup/users/[id]/route.ts

import { NextRequest, NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { UserService } from "@/lib/services/auth/user.service";
import { updateUserSchema } from "@/lib/validations/user.schema";

import { userErrorResponse } from "../errors";

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const auth = await authorize("hr_roles.view");

    if (!auth.ok) return auth.response;

    const { id } = await params;
    const data = await UserService.find(auth.ctx.companyId, id);

    if (!data) return userErrorResponse("not_found");

    return NextResponse.json({ data });
  } catch (err) {
    console.error(err);

    return NextResponse.json({ error: "Failed to load user" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const auth = await authorize("hr_roles.edit");

    if (!auth.ok) return auth.response;

    const { id } = await params;

    const parsed = updateUserSchema.safeParse(await req.json());

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid user" },
        { status: 400 },
      );
    }

    const result = await UserService.update(
      auth.ctx.companyId,
      { userId: auth.ctx.userId, isAdmin: auth.ctx.isAdmin },
      id,
      parsed.data,
    );

    if (!result.ok) return userErrorResponse(result.reason, result.message);

    return NextResponse.json({ data: { id: result.id } });
  } catch (err) {
    console.error(err);

    return NextResponse.json({ error: "Failed to update user" }, { status: 500 });
  }
}
