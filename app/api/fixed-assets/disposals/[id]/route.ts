// app/api/fixed-assets/disposals/[id]/route.ts
//
// GET · PUT (draft) · DELETE cancels a draft

import { faRoute, readJson } from "@/lib/services/fixed-assets/fa-api";
import { FaDisposalService } from "@/lib/services/fixed-assets/fa-disposal.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type P = { id: string };

export const GET = faRoute<P>("view", "Load asset disposal", async ({ actor, params }) => ({ data: await FaDisposalService.get(actor.companyId, params.id) }));

export const PUT = faRoute<P>("edit", "Update asset disposal", async ({ request, actor, params, require }) => {
  const body = await readJson(request);
  // Posting straight away needs the Post permission as well
  if (body.post === true) await require("post");
  return { data: await FaDisposalService.update(actor, params.id, body) };
});

export const DELETE = faRoute<P>("delete", "Cancel asset disposal", async ({ actor, params }) => ({ data: await FaDisposalService.cancel(actor, params.id) }));
