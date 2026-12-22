// app/api/journals/[id]/post/route.ts
import { NextResponse } from "next/server";
import { withFinancePermission } from "@/lib/services/finance/finance-access";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { JournalService } from "@/lib/services/journal.service";

async function handlePOST(
  req: Request,
  {
    params,
  }: {
    params: Promise<{ id: string }>;
  },
) {
  try {
    const companyId = await getCompanyId();

    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;

    await JournalService.post(companyId, id);

    return NextResponse.json({
      success: true,
    });
  } catch (err) {
    console.error(err);

    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Failed to post journal",
      },
      {
        status: 500,
      },
    );
  }
}

// Role permissions (Setup › Roles › Finance), see lib/services/finance/finance-access.ts
export const POST = withFinancePermission([["gl_journal", "post"]], handlePOST);
