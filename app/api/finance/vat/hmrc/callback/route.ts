// app/api/finance/vat/hmrc/callback/route.ts
// HMRC sends the browser back here after sign-in (?code&state, or ?error). The same signed-in
// user finishes the connection; then back to the page that started it.

import { NextResponse, type NextRequest } from "next/server";

import { keyedHash } from "@/lib/auth/secret-box";
import { pool } from "@/lib/db";
import { authorize } from "@/lib/auth/authorize";
import { VatReturnService } from "@/lib/services/finance/vat/vat-return.service";
import { ensureVatSchema } from "@/lib/services/finance/vat/vat-schema";

const back = (req: NextRequest, path: string, params: Record<string, string>) => {
  const url = new URL(path.startsWith("/") && !path.startsWith("//") ? path : "/", req.nextUrl.origin);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return NextResponse.redirect(url);
};

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const access = await authorize("vat_return.post");
  if (!access.ok) return back(req, "/login", {});
  const code = q.get("code");
  const state = q.get("state");
  if (q.get("error") || !code || !state) {
    // Back to the page that started the sign-in, when HMRC returned its state
    let returnTo = "/";
    if (state) {
      await ensureVatSchema();
      const r = await pool.query(`DELETE FROM hmrc_oauth_states WHERE state_hash = $1 AND user_id = $2 RETURNING return_to`, [keyedHash(state), access.ctx.userId]);
      returnTo = r.rows[0]?.return_to ?? "/";
    }
    return back(req, returnTo, { hmrc: "error", message: q.get("error_description") || q.get("error") || "HMRC sign-in was cancelled." });
  }
  try {
    await ensureVatSchema();
    const returnTo = await VatReturnService.finishConnect({ userId: access.ctx.userId, companyId: access.ctx.companyId }, code, state);
    return back(req, returnTo, { hmrc: "connected" });
  } catch (err) {
    console.error("[VAT RETURN] HMRC callback", err);
    return back(req, "/", { hmrc: "error", message: err instanceof Error ? err.message : "HMRC sign-in failed." });
  }
}
