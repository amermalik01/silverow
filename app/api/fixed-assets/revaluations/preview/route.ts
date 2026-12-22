// app/api/fixed-assets/revaluations/preview/route.ts
//
// POST { revaluation_date, lines: [{ asset_id, revalued_value }] }
//   → { data: [{ asset_id, book_value, change_amount, to_surplus, from_surplus, to_pl, pl_reversed, months_remaining }] }
// The G/L split posting would make (IAS 16) at today's book values.

import { faRoute, readJson } from "@/lib/services/fixed-assets/fa-api";
import { FaRevaluationService } from "@/lib/services/fixed-assets/fa-revaluation.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const POST = faRoute("view", "Preview asset revaluation", async ({ request, actor }) => ({
  data: await FaRevaluationService.preview(actor.companyId, await readJson(request)),
}));
