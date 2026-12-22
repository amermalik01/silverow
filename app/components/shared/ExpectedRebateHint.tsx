// app/components/shared/ExpectedRebateHint.tsx
// Small "expected rebate" hint under an order line amount (sales and purchase orders).
// Uses /api/rebates/preview: the rebate the line would earn if invoiced on that date.
// The order price isn't changed; the rebate is recorded at invoice posting and paid back later.

"use client";

import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";

type Props = {
  partyId?: string | null;
  rebateType: "SALES" | "PURCHASE";
  itemId?: string | null;
  uomId?: string | null;
  quantity: number;
  /** Line net amount (after discount, before VAT). */
  netAmount: number;
  currencyId?: string | null;
  postingDate?: string | null;
};

type Quote = { rebate_no: string; rebate_amount: string; rebate_rate: string | null };

const cache = new Map<string, Quote | null>();
const inflight = new Map<string, Promise<Quote | null>>();

function fetchQuote(key: string, body: Record<string, unknown>): Promise<Quote | null> {
  if (cache.has(key)) return Promise.resolve(cache.get(key) ?? null);
  const running = inflight.get(key);
  if (running) return running;
  const p = fetch("/api/rebates/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .then((r) => (r.ok ? r.json() : { data: [] }))
    .then((json: { data?: Quote[] }) => {
      const q = Array.isArray(json.data) ? (json.data.find((x) => Number(x.rebate_amount) > 0) ?? null) : null;
      cache.set(key, q);
      return q;
    })
    .catch(() => null)
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export default function ExpectedRebateHint({ partyId, rebateType, itemId, uomId, quantity, netAmount, currencyId, postingDate }: Props) {
  const [quote, setQuote] = useState<Quote | null>(null);

  const date = (postingDate || new Date().toISOString()).slice(0, 10);
  const ready = Boolean(partyId && itemId && quantity > 0 && netAmount >= 0);
  const unit = ready ? Math.round((netAmount / quantity) * 1e6) / 1e6 : 0;
  const key = `${rebateType}|${partyId}|${itemId}|${uomId ?? ""}|${quantity}|${unit}|${currencyId ?? ""}|${date}`;

  useEffect(() => {
    if (!ready) {
      setQuote(null);
      return;
    }
    let alive = true;
    const timer = setTimeout(() => {
      void fetchQuote(key, {
        partyId,
        rebateType,
        postingDate: date,
        itemId,
        uomId: uomId || null,
        quantity,
        netUnitPrice: unit,
        currencyId: currencyId || null,
      }).then((q) => alive && setQuote(q));
    }, 400);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready]);

  if (!quote) return null;
  const amount = Number(quote.rebate_amount);
  return (
    <span
      className="mt-0.5 inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900"
      title={`Expected ${rebateType === "SALES" ? "customer" : "supplier"} rebate from ${quote.rebate_no}${
        quote.rebate_rate ? ` (${Number(quote.rebate_rate)}%)` : ""
      }. Recorded when the invoice is posted; the price isn't changed.`}
    >
      <Icon icon="tabler:discount-check" className="h-3 w-3" />
      Rebate ≈ {amount.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
    </span>
  );
}
