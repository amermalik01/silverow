// app/api/fixed-assets/disposals/[id]/route.ts
//
// GET · PUT (draft) · DELETE cancels a draft

import { faRoute, readJson } from "@/lib/services/fixed-assets/fa-api";
import { FaDisposalService } from "@/lib/services/fixed-assets/fa-disposal.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type P = { id: string };

export const GET = faRoute<P>("Load asset disposal", async ({ actor, params }) => ({ data: await FaDisposalService.get(actor.companyId, params.id) }));

export const PUT = faRoute<P>("Update asset disposal", async ({ request, actor, params }) => ({
  data: await FaDisposalService.update(actor, params.id, await readJson(request)),
}));

export const DELETE = faRoute<P>("Cancel asset disposal", async ({ actor, params }) => ({ data: await FaDisposalService.cancel(actor, params.id) }));
