// app/api/fixed-assets/dashboard/route.ts
//
// GET the Fixed Assets dashboard

import { faRoute } from "@/lib/services/fixed-assets/fa-api";
import { FaAssetService } from "@/lib/services/fixed-assets/fa-asset.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const GET = faRoute("view", "Load fixed assets dashboard", async ({ actor }) => ({ data: await FaAssetService.dashboard(actor.companyId) }));
