// app/api/setup/fixed-assets/sub-categories/route.ts
//
// GET ?categoryId= → sub-categories (array) · POST { category_id, name }

import { faRoute, readJson } from "@/lib/services/fixed-assets/fa-api";
import { FaSetupService } from "@/lib/services/fixed-assets/fa-setup.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const GET = faRoute("view", "Load asset sub-categories", async ({ request, actor }) =>
  FaSetupService.listSubCategories(actor.companyId, request.nextUrl.searchParams.get("categoryId")),
);

export const POST = faRoute("create", "Save asset sub-category",
  async ({ request, actor }) => FaSetupService.saveSubCategory(actor.companyId, await readJson(request)),
  { status: 201 },
);
