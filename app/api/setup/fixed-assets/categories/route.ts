// app/api/setup/fixed-assets/categories/route.ts
//
// GET ?active=1 → categories (array) · POST → the new category

import { faRoute, readJson } from "@/lib/services/fixed-assets/fa-api";
import { FaSetupService } from "@/lib/services/fixed-assets/fa-setup.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const GET = faRoute("view", "Load asset categories", async ({ request, actor }) =>
  FaSetupService.listCategories(actor.companyId, { activeOnly: request.nextUrl.searchParams.get("active") === "1" }),
);

export const POST = faRoute("admin", "Save asset category",
  async ({ request, actor }) => FaSetupService.saveCategory(actor.companyId, await readJson(request)),
  { status: 201 },
);
