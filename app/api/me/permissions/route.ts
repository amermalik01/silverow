// app/api/me/permissions/route.ts

import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { PermissionService } from "@/lib/services/auth/permission.service";

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id;
    const companyId = session?.user?.company_id;

    if (!userId || !companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const [access, isEmployee] = await Promise.all([
      PermissionService.getUserAccess(userId, companyId),
      PermissionService.isEmployee(userId, companyId),
    ]);

    if (!access) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    return NextResponse.json(
      {
        is_admin: access.isAdmin,
        permissions: Array.from(access.permissions.keys()),
        is_employee: isEmployee,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error(err);

    return NextResponse.json(
      { error: "Failed to load permissions" },
      { status: 500 },
    );
  }
}
