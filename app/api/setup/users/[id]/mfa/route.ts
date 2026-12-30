// app/api/setup/users/[id]/mfa/route.ts
// DELETE: an admin turns off someone's two-factor authentication (lost phone). They are signed
// out everywhere and set it up again at their next sign-in if the company requires it.

import { NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { MfaService } from "@/lib/services/auth/mfa.service";
import { UserService } from "@/lib/services/auth/user.service";

import { userErrorResponse } from "../../errors";

type Params = { params: Promise<{ id: string }> };

export async function DELETE(_req: Request, { params }: Params) {
  try {
    const auth = await authorize("hr_roles.edit");
    if (!auth.ok) return auth.response;

    const { id } = await params;
    const target = await UserService.find(auth.ctx.companyId, id);
    if (!target) return userErrorResponse("not_found");
    if (target.is_admin && !auth.ctx.isAdmin) return userErrorResponse("admin_only");

    if (!(await MfaService.adminReset(auth.ctx.companyId, id))) return userErrorResponse("not_found");
    console.info("[MFA] reset by admin", { companyId: auth.ctx.companyId, by: auth.ctx.userId, user: id });

    return NextResponse.json({ data: { id } });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Failed to reset two-factor authentication" }, { status: 500 });
  }
}
