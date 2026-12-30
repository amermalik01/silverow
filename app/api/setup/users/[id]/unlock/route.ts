// app/api/setup/users/[id]/unlock/route.ts
// Unlocks a login locked by failed sign-ins (the password stays the same).

import { NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { UserService } from "@/lib/services/auth/user.service";

import { userErrorResponse } from "../../errors";

type Params = { params: Promise<{ id: string }> };

export async function POST(_req: Request, { params }: Params) {
  try {
    const auth = await authorize("hr_roles.edit");
    if (!auth.ok) return auth.response;

    const { id } = await params;
    const target = await UserService.find(auth.ctx.companyId, id);
    if (!target) return userErrorResponse("not_found");
    if (target.is_admin && !auth.ctx.isAdmin) return userErrorResponse("admin_only");

    const result = await UserService.unlock(auth.ctx.companyId, id);
    if (!result.ok) return userErrorResponse(result.reason, result.message);

    return NextResponse.json({ data: { id } });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Failed to unlock the login" }, { status: 500 });
  }
}
