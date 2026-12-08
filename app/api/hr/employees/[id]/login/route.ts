// app/api/hr/employees/[id]/login/route.ts
// The login (sign-in account) of one employee, for the employee's Login card.

import { NextRequest, NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { PermissionService } from "@/lib/services/auth/permission.service";
import { UserService } from "@/lib/services/auth/user.service";

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const auth = await authorize("employees.view");

    if (!auth.ok) return auth.response;

    const { id } = await params;
    const { companyId, userId, isAdmin } = auth.ctx;

    const access = isAdmin ? null : await PermissionService.getUserAccess(userId, companyId);
    const has = (code: string) => isAdmin || Boolean(access?.permissions.has(code));

    const data = await UserService.forEmployee(companyId, id);

    return NextResponse.json(
      {
        data,
        can: {
          view: has("hr_roles.view"),
          create: has("hr_roles.create"),
          edit: has("hr_roles.edit"),
          admin: isAdmin,
        },
        me: { id: userId },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error(err);

    return NextResponse.json({ error: "Failed to load login" }, { status: 500 });
  }
}
