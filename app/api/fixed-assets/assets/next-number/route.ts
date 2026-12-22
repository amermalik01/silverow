// app/api/fixed-assets/assets/next-number/route.ts
//
// GET ?series=asset|transfer|disposal|depreciation|revaluation → { data: { preview: "FA-0005" } }
// The next number of the company's series (not used up until a record is saved).

import { faRoute } from "@/lib/services/fixed-assets/fa-api";
import { ensureFaSequences, previewNumber } from "@/lib/services/fixed-assets/fa-common";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const SERIES = ["asset", "transfer", "disposal", "depreciation", "revaluation"] as const;
type Series = (typeof SERIES)[number];

export const GET = faRoute("view", "Load next number", async ({ request, actor }) => {
  const requested = request.nextUrl.searchParams.get("series") ?? "asset";
  const series: Series = (SERIES as readonly string[]).includes(requested) ? (requested as Series) : "asset";
  await ensureFaSequences(actor.companyId);
  return { data: { preview: await previewNumber(actor.companyId, series) } };
});
