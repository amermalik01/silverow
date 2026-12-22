// app/api/fixed-assets/disposals/[id]/post/route.ts
//
// POST: post a draft disposal (G/L + asset disposed)

import { faRoute } from "@/lib/services/fixed-assets/fa-api";
import { FaDisposalService } from "@/lib/services/fixed-assets/fa-disposal.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const POST = faRoute<{ id: string }>("post", "Post asset disposal", async ({ actor, params }) => ({ data: await FaDisposalService.post(actor, params.id) }));
