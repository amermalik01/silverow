// app/api/setup/roles/[id]/permissions/route.ts

import { NextRequest, NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { RoleService } from "@/lib/services/auth/role.service";
import { rolePermissionsSchema } from "@/lib/validations/role.schema";

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const auth = await authorize("hr_roles.view");

    if (!auth.ok) return auth.response;

    const { id } = await params;

    const data = await RoleService.getPermissions(auth.ctx.companyId, id);

    if (!data) {
      return NextResponse.json({ error: "Role not found" }, { status: 404 });
    }

    return NextResponse.json({ permission_ids: data });
  } catch (err) {
    console.error(err);

    return NextResponse.json(
      { error: "Failed to load permissions" },
      { status: 500 },
    );
  }
}

export async function PUT(req: NextRequest, { params }: Params) {
  try {
    const auth = await authorize("hr_roles.edit");

    if (!auth.ok) return auth.response;

    const { id } = await params;

    const parsed = rolePermissionsSchema.safeParse(await req.json());

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid permissions list" },
        { status: 400 },
      );
    }

    const saved = await RoleService.assignPermissions(
      auth.ctx.companyId,
      id,
      parsed.data.permission_ids,
    );

    if (!saved) {
      return NextResponse.json({ error: "Role not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error(err);

    return NextResponse.json(
      { error: "Failed to update permissions" },
      { status: 500 },
    );
  }
}
