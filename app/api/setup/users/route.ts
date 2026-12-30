// app/api/setup/users/route.ts

import { NextRequest, NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { UserService } from "@/lib/services/auth/user.service";
import { createUserSchema } from "@/lib/validations/user.schema";

import { userErrorResponse } from "./errors";

export async function GET() {
  try {
    const auth = await authorize("hr_roles.view");

    if (!auth.ok) return auth.response;

    const [data, employees] = await Promise.all([
      UserService.list(auth.ctx.companyId),
      UserService.employeeOptions(auth.ctx.companyId),
    ]);

    return NextResponse.json({ data, employees, me: { id: auth.ctx.userId, is_admin: auth.ctx.isAdmin } });
  } catch (err) {
    console.error(err);

    return NextResponse.json({ error: "Failed to load users" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await authorize("hr_roles.create");

    if (!auth.ok) return auth.response;

    const parsed = createUserSchema.safeParse(await req.json());

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid user" },
        { status: 400 },
      );
    }

    const result = await UserService.create(
      auth.ctx.companyId,
      { userId: auth.ctx.userId, isAdmin: auth.ctx.isAdmin },
      parsed.data,
    );

    if (!result.ok) return userErrorResponse(result.reason, result.message);

    return NextResponse.json({ data: { id: result.id } }, { status: 201 });
  } catch (err) {
    console.error(err);

    return NextResponse.json({ error: "Failed to create user" }, { status: 500 });
  }
}
