// app/api/setup/permissions/route.ts
import { NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { PermissionService } from "@/lib/services/auth/permission.service";

export async function GET() {
  try {
    const auth = await authorize("hr_roles.view");

    if (!auth.ok) return auth.response;

    const data = await PermissionService.catalog();

    return NextResponse.json({ data });
  } catch (err) {
    console.error(err);

    return NextResponse.json(
      { error: "Failed to load permissions" },
      { status: 500 },
    );
  }
}
