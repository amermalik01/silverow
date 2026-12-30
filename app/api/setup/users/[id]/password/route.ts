// app/api/setup/users/[id]/password/route.ts
// Admin / HR sets a new (temporary) password for someone.

import { NextRequest, NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { UserService } from "@/lib/services/auth/user.service";
import { resetPasswordSchema } from "@/lib/validations/user.schema";

import { userErrorResponse } from "../../errors";

type Params = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  try {
    const auth = await authorize("hr_roles.edit");

    if (!auth.ok) return auth.response;

    const { id } = await params;

    const parsed = resetPasswordSchema.safeParse(await req.json());

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid password" },
        { status: 400 },
      );
    }

    const target = await UserService.find(auth.ctx.companyId, id);

    if (!target) return userErrorResponse("not_found");

    // Only a company admin can reset a company admin's password.
    if (target.is_admin && !auth.ctx.isAdmin) return userErrorResponse("admin_only");

    const result = await UserService.resetPassword(
      auth.ctx.companyId,
      id,
      parsed.data.password,
      parsed.data.must_change_password,
    );

    if (!result.ok) return userErrorResponse(result.reason, result.message);

    return NextResponse.json({ data: { id: result.id } });
  } catch (err) {
    console.error(err);

    return NextResponse.json({ error: "Failed to reset password" }, { status: 500 });
  }
}
