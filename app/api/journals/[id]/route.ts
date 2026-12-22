// app/api/journals/[id]/route.ts
import { NextRequest, NextResponse } from "next/server";
import { deleteDraftJournal, withFinancePermission } from "@/lib/services/finance/finance-access";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { JournalService } from "@/lib/services/journal.service";

async function handleGET(
  req: NextRequest,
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

    const data = await JournalService.get(companyId, id);

    if (!data) {
      return NextResponse.json(
        {
          error: "Journal not found",
        },
        {
          status: 404,
        },
      );
    }

    return NextResponse.json(data);
  } catch (err) {
    console.error(err);

    return NextResponse.json(
      {
        error: "Failed to load journal",
      },
      {
        status: 500,
      },
    );
  }
}

async function handlePUT(
  req: NextRequest,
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

    const body = await req.json();

    await JournalService.update(companyId, id, body);

    return NextResponse.json({
      success: true,
    });
  } catch (err) {
    console.error(err);

    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Failed to update journal",
      },
      {
        status: 500,
      },
    );
  }
}

async function handleDELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const companyId = await getCompanyId();
  if (!companyId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  // Draft general journals only: posted journals are never deleted.
  return deleteDraftJournal(companyId, id, ["GENERAL"]);
}

// Role permissions (Setup › Roles › Finance), see lib/services/finance/finance-access.ts
export const GET = withFinancePermission([["gl_journal", "view"]], handleGET);
export const PUT = withFinancePermission([["gl_journal", "edit"]], handlePUT);
export const DELETE = withFinancePermission([["gl_journal", "delete"]], handleDELETE);
