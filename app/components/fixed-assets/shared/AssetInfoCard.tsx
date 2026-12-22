// app/components/fixed-assets/shared/AssetInfoCard.tsx
// "Asset Information" panel used by the Transfer and Disposal screens.

"use client";

import Link from "next/link";
import { Icon } from "@iconify/react";

import type { FaAsset } from "@/types/fixed-asset";
import { FA_METHOD_LABELS } from "@/types/fixed-asset";
import { AssetStatusBadge, FA_BASE, SectionCard, categoryIcon, formatDate, type FaMoney } from "../faUi";

export default function AssetInfoCard({ asset, money, slug, loading }: { asset: FaAsset | null; money: FaMoney; slug: string; loading?: boolean }) {
  return (
    <SectionCard
      icon="tabler:info-square-rounded"
      title="Asset Information"
      right={
        asset ? (
          <Link href={`/${slug}/${FA_BASE}/assets/${asset.id}`} className="text-xs font-semibold text-emerald-700 hover:underline">
            Open asset
          </Link>
        ) : undefined
      }
    >
      {!asset ? (
        <div className="py-8 text-center text-sm text-slate-400">
          <Icon icon={loading ? "tabler:loader-2" : "tabler:box"} className={`mx-auto mb-2 text-4xl text-slate-300 ${loading ? "animate-spin" : ""}`} />
          {loading ? "Loading asset..." : "Select an asset to see its details."}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40">
              {asset.image_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={asset.image_url} alt="" className="h-full w-full object-cover" />
              ) : (
                <Icon icon={categoryIcon(asset.category_name, asset.category_icon)} className="text-3xl" />
              )}
            </span>
            <div className="min-w-0">
              <p className="font-semibold text-emerald-800 dark:text-emerald-400">{asset.asset_no}</p>
              <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100" title={asset.name}>
                {asset.name}
              </p>
              <div className="mt-1">
                <AssetStatusBadge status={asset.status} />
              </div>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            {(
              [
                ["Category", asset.category_name ?? "—"],
                ["Sub Category", asset.sub_category_name ?? "—"],
                ["Location", asset.location_name ?? "—"],
                ["Department", asset.department_name ?? "—"],
                ["Custodian", asset.custodian_name ?? "—"],
                ["Purchase Date", formatDate(asset.purchase_date)],
                [asset.revaluation_amount ? "Cost / Valuation" : "Cost", money.precise(asset.carrying_cost ?? asset.purchase_cost)],
                ["Accum. Depreciation", money.precise(asset.accumulated_depreciation)],
                ["Net Book Value", money.precise(asset.net_book_value)],
                ["Method", FA_METHOD_LABELS[asset.depreciation_method]],
                ["Depreciated To", formatDate(asset.last_depreciation_date)],
                ["Serial / VIN", asset.serial_no ?? "—"],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-[11px] font-medium text-slate-500">{label}</dt>
                <dd className={`truncate font-semibold text-slate-900 dark:text-slate-100 ${label === "Net Book Value" ? "text-emerald-800 dark:text-emerald-300" : ""}`}>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </SectionCard>
  );
}
