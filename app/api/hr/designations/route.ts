// app/api/hr/designations/route.ts

import { NextRequest, NextResponse } from "next/server";

import { guard } from "@/lib/auth/authorize";
import { getCompanyId } from "@/lib/auth/getCompanyId";

import { DesignationService } from "@/lib/services/hr/designation.service";

export async function GET() {
  // Role-permission check (company super admins always pass).
  const denied = await guard("signed-in");
  if (denied) return denied;

  try {
    const companyId = await getCompanyId();

    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const data = await DesignationService.list(companyId);

    return NextResponse.json({
      data,
    });
  } catch (err) {
    console.error(err);

    return NextResponse.json(
      {
        error: "Failed to load designations",
      },
      {
        status: 500,
      },
    );
  }
}

export async function POST(req: NextRequest) {
  // Role-permission check (company super admins always pass).
  const denied = await guard("hr_designation.create");
  if (denied) return denied;

  try {
    const companyId = await getCompanyId();

    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();

    const result = await DesignationService.create(companyId, body);

    return NextResponse.json(result);
  } catch (err) {
    console.error(err);

    return NextResponse.json(
      {
        error: "Failed to create designation",
      },
      {
        status: 500,
      },
    );
  }
}
