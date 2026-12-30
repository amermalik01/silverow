// app/api/setup/fixed-assets/settings/route.ts
//
// GET → the company's Fixed Assets settings · PUT (company admin) → save them

import { faRoute, readJson } from "@/lib/services/fixed-assets/fa-api";
import { FaSetupService } from "@/lib/services/fixed-assets/fa-setup.service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const GET = faRoute("view", "Load fixed asset settings", async ({ actor }) => FaSetupService.getSettings(actor.companyId));

export const PUT = faRoute("admin", "Save fixed asset settings", async ({ request, actor }) =>
  FaSetupService.saveSettings(actor.companyId, actor.userId, await readJson(request)),
);
