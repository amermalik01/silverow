// app/api/fixed-assets/depreciation/runs/route.ts
//
// GET runs · POST { period, posting_date?, notes? } → draft run (201)

import { faRoute, readJson } from "@/lib/services/fixed-assets/fa-api";
import { FaDepreciationService } from "@/lib/services/fixed-assets/fa-depreciation.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const GET = faRoute("view", "Load depreciation runs", async ({ actor }) => ({ data: await FaDepreciationService.listRuns(actor.companyId) }));

/** Creates the month's draft run; with { post: true } it is posted to the G/L straight away. */
export const POST = faRoute("create", "Create depreciation run",
  async ({ request, actor, require }) => {
    const body = await readJson(request);
    // Posting straight away needs the Post permission as well
    if (body.post === true) await require("post");
    const run = await FaDepreciationService.createRun(actor, body);
    if (body.post === true) return { data: await FaDepreciationService.postRun(actor, run.id) };
    return { data: run };
  },
  { status: 201 },
);
