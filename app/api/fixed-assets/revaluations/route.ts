// app/api/fixed-assets/revaluations/route.ts
//
// GET ?search=&status=DRAFT|POSTED&limit= → revaluation history
// POST { revaluation_date, method, surplus_account_id, pl_account_id?, remarks?, lines: [{ asset_id, revalued_value }], post? } → 201

import { faRoute, readJson } from "@/lib/services/fixed-assets/fa-api";
import { FaRevaluationService } from "@/lib/services/fixed-assets/fa-revaluation.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const GET = faRoute("view", "Load asset revaluations", async ({ request, actor }) => {
  const q = request.nextUrl.searchParams;
  return {
    data: await FaRevaluationService.list(actor.companyId, {
      search: q.get("search") ?? "",
      status: q.get("status"),
      limit: Number(q.get("limit")) || 50,
    }),
  };
});

export const POST = faRoute(
  "create",
  "Create asset revaluation",
  async ({ request, actor, require }) => {
    const body = await readJson(request);
    // Posting straight away needs the Post permission as well
    if (body.post === true) await require("post");
    return { data: await FaRevaluationService.create(actor, body) };
  },
  { status: 201 },
);
