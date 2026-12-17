// app/api/energy/site/route.ts

import { NextResponse } from "next/server";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { EnergySitePayloadSchema } from "@/lib/validations/energy-site.schema";
import { EnergySiteService } from "@/lib/services/energy/sites/sites.service";
import { siteApiError } from "@/lib/services/energy/sites/site-api-response";

export async function POST(request: Request) {
  const companyId = await getCompanyId();

  if (!companyId) {
    return NextResponse.json(
      { success: false, error: "Unauthorized" },
      { status: 401 },
    );
  }

  try {
    const body: unknown = await request.json();
    const payload = EnergySitePayloadSchema.parse(body);

    const session = await getServerSession(authOptions);
    const result = await EnergySiteService.create(companyId, payload, {
      id: session?.user?.id ?? null,
      name: session?.user?.name ?? session?.user?.email ?? null,
    });

    return NextResponse.json(
      {
        success: true,
        message: "Energy site created successfully.",
        id: result.id,
        site: result,
      },
      { status: 201 },
    );
  } catch (error: unknown) {
    return siteApiError(error);
  }
}
