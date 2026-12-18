// app/components/parties/tabs/rebates/RebateForm.tsx

"use client";

import { useEffect } from "react";

import type { RebateDraft } from "@/types/rebate";
import RebateHeader from "./RebateHeader";
import RebateScopeFields from "./RebateScopeFields";
import RebateTierTable from "./RebateTierTable";
import { cardClass } from "./styles";

interface Props {
  value: RebateDraft;
  onChange: (value: RebateDraft) => void;
  readonly?: boolean;
  errors?: Record<string, string>;
  categoryLookupUrl?: string;
  itemLookupUrl?: string;
}

/**
 * The form no longer shows "Calculation & Settlement": every rebate is worked out on the net
 * line price, accrued and settled later, one rebate per line. Older drafts saved with other
 * values are brought back to these while they are edited.
 */
const FIXED_SETTINGS: Pick<RebateDraft, "rebate_base" | "settlement_method" | "is_stackable"> = {
  rebate_base: "NET_PRICE",
  settlement_method: "DEFERRED",
  is_stackable: false,
};

export default function RebateForm({
  value,
  onChange,
  readonly = false,
  errors = {},
  categoryLookupUrl,
  itemLookupUrl,
}: Props) {
  const patch = (p: Partial<RebateDraft>) => onChange({ ...value, ...p });
  const isTiered = value.calculation_method === "TIERED";
  const tierError = Object.entries(errors).find(([key]) =>
    key.startsWith("tiers"),
  )?.[1];
  const scopeError = Object.entries(errors).find(
    ([key]) => key.startsWith("categories") || key.startsWith("items"),
  )?.[1];

  const needsFixedSettings =
    value.rebate_base !== FIXED_SETTINGS.rebate_base ||
    value.settlement_method !== FIXED_SETTINGS.settlement_method ||
    value.is_stackable !== FIXED_SETTINGS.is_stackable;

  useEffect(() => {
    if (!readonly && needsFixedSettings) onChange({ ...value, ...FIXED_SETTINGS });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readonly, needsFixedSettings]);

  return (
    <div className="space-y-4">
      <RebateHeader
        value={value}
        onChange={patch}
        readonly={readonly}
        errors={errors}
      />

      {value.scope !== "UNIVERSAL" && (
        <section className={cardClass}>
          <RebateScopeFields
            value={value}
            onChange={patch}
            readonly={readonly}
            categoryLookupUrl={categoryLookupUrl}
            itemLookupUrl={itemLookupUrl}
          />
          {scopeError && (
            <p className="mt-2 text-[11px] text-red-500">{scopeError}</p>
          )}
        </section>
      )}

      {/* Quantity tiers (when "Quantity tiers" is chosen above) */}
      {isTiered && (
        <section className={cardClass}>
          <RebateTierTable
            value={value.tiers}
            onChange={(tiers) => patch({ tiers })}
            priceType={value.price_type}
            readonly={readonly}
          />
          {tierError && (
            <p className="mt-2 text-[11px] text-red-500">{tierError}</p>
          )}
        </section>
      )}
    </div>
  );
}
