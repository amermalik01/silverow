// app/api/fixed-assets/transfers/[id]/route.ts
//
// GET a transfer · DELETE cancels it (asset moves back)

import { faRoute } from "@/lib/services/fixed-assets/fa-api";
import { FaTransferService } from "@/lib/services/fixed-assets/fa-transfer.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type P = { id: string };

export const GET = faRoute<P>("view", "Load asset transfer", async ({ actor, params }) => ({ data: await FaTransferService.get(actor.companyId, params.id) }));

export const DELETE = faRoute<P>("delete", "Cancel asset transfer", async ({ actor, params }) => ({ data: await FaTransferService.cancel(actor, params.id) }));
