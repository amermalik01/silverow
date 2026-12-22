// app/api/fixed-assets/lookups/employees/route.ts
//
// GET ?search= → active employees for the custodian dropdowns

import { faRoute } from "@/lib/services/fixed-assets/fa-api";
import { FaSetupService } from "@/lib/services/fixed-assets/fa-setup.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const GET = faRoute("view", "Load employees", async ({ request, actor }) => ({
  data: await FaSetupService.listEmployees(actor.companyId, request.nextUrl.searchParams.get("search") ?? ""),
}));
