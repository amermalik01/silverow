// app/api/setup/roles/route.ts
import { NextRequest, NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { isDatabaseError } from "@/lib/db";
import { RoleService } from "@/lib/services/auth/role.service";
import { roleSchema } from "@/lib/validations/role.schema";

export async function GET() {
  try {
    const auth = await authorize("hr_roles.view");

    if (!auth.ok) return auth.response;

    const data = await RoleService.list(auth.ctx.companyId);

    return NextResponse.json({ data });
  } catch (err) {
    console.error(err);

    return NextResponse.json({ error: "Failed to load roles" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await authorize("hr_roles.create");

    if (!auth.ok) return auth.response;

    const parsed = roleSchema.safeParse(await req.json());

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid role" },
        { status: 400 },
      );
    }

    const data = await RoleService.create(auth.ctx.companyId, parsed.data);

    return NextResponse.json({ data }, { status: 201 });
  } catch (err) {
    if (isDatabaseError(err) && err.code === "23505") {
      return NextResponse.json(
        { error: "A role with this name already exists" },
        { status: 409 },
      );
    }

    console.error(err);

    return NextResponse.json({ error: "Failed to create role" }, { status: 500 });
  }
}
