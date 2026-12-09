// app/api/dashboard/personal/route.ts
// GET — figures for "My dashboard". Each widget only gets data the person's
// roles allow; the rest come back as null and the widget is not offered.

import { NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { PermissionService } from "@/lib/services/auth/permission.service";
import {
  currencyCode,
  operations,
  receivablesPayables,
  recentTransactions,
  salesOrderKpi,
} from "@/lib/services/dashboard/company-dashboard.service";

import { readRange } from "../range";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const auth = await authorize("signed-in");
    if (!auth.ok) return auth.response;

    const { companyId, userId, isAdmin } = auth.ctx;
    const access = isAdmin ? null : await PermissionService.getUserAccess(userId, companyId);
    const has = (...codes: string[]) => isAdmin || codes.some((c) => access?.permissions.has(c));

    const allow = {
      sales: has("sales_order.view"),
      purchases: has("purchase_order.view"),
      stock: has("product.view", "inventory.view"),
      tickets: has("support_ticket.view"),
      returns: has("sales_return.view"),
      receivables: has("finance.view", "customer.view"),
      payables: has("finance.view", "supplier.view"),
      transactions: has("finance.view"),
    };

    const needOps = allow.sales || allow.purchases || allow.stock || allow.tickets || allow.returns;
    const needBalances = allow.receivables || allow.payables;

    const [currency, ops, monthOrders, balances, recent] = await Promise.all([
      currencyCode(companyId),
      needOps ? operations(companyId) : Promise.resolve(null),
      allow.sales ? salesOrderKpi(companyId, readRange(new URLSearchParams())) : Promise.resolve(null),
      needBalances ? receivablesPayables(companyId) : Promise.resolve(null),
      allow.transactions ? recentTransactions(companyId, 6) : Promise.resolve(null),
    ]);

    return NextResponse.json(
      {
        currencyCode: currency,
        allow,
        sales: allow.sales ? { openOrders: ops?.openOrders ?? null, thisMonth: monthOrders?.count ?? 0, change: monthOrders?.change ?? null } : null,
        purchases: allow.purchases ? { openOrders: ops?.openPurchaseOrders ?? null } : null,
        stock: allow.stock ? { lowStock: ops?.lowStock ?? null } : null,
        tickets: allow.tickets ? { open: ops?.openTickets ?? null } : null,
        returns: allow.returns ? { pending: ops?.pendingReturns ?? null } : null,
        receivables: allow.receivables && balances
          ? { total: balances.receivables, overdue: balances.receivablesOverdue }
          : null,
        payables: allow.payables && balances ? { total: balances.payables, overdue: balances.payablesOverdue } : null,
        transactions: recent,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Failed to load your dashboard" }, { status: 500 });
  }
}
