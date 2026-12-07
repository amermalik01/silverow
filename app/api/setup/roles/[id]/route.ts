// app/api/setup/roles/[id]/route.ts

import { NextRequest, NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { isDatabaseError } from "@/lib/db";
import { RoleService } from "@/lib/services/auth/role.service";
import { roleSchema } from "@/lib/validations/role.schema";

type Params = { params: Promise<{ id: string }> };

const DELETE_ERRORS = {
  not_found: { error: "Role not found", status: 404 },
  system: { error: "Built-in roles cannot be deleted", status: 409 },
  in_use: {
    error: "This role is given to users. Remove it from them first.",
    status: 409,
  },
} as const;

export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const auth = await authorize("hr_roles.edit");

    if (!auth.ok) return auth.response;

    const { id } = await params;

    const parsed = roleSchema.safeParse(await req.json());

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid role" },
        { status: 400 },
      );
    }

    const data = await RoleService.update(auth.ctx.companyId, id, parsed.data);

    if (!data) {
      return NextResponse.json({ error: "Role not found" }, { status: 404 });
    }

    return NextResponse.json({ data });
  } catch (err) {
    if (isDatabaseError(err) && err.code === "23505") {
      return NextResponse.json(
        { error: "A role with this name already exists" },
        { status: 409 },
      );
    }

    console.error(err);

    return NextResponse.json({ error: "Failed to update role" }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  try {
    const auth = await authorize("hr_roles.delete");

    if (!auth.ok) return auth.response;

    const { id } = await params;

    const result = await RoleService.remove(auth.ctx.companyId, id);

    if (result !== "deleted") {
      const { error, status } = DELETE_ERRORS[result];

      return NextResponse.json({ error }, { status });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error(err);

    return NextResponse.json({ error: "Failed to delete role" }, { status: 500 });
  }
}
