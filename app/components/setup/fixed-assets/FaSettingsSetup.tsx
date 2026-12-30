// app/components/setup/fixed-assets/FaSettingsSetup.tsx
// Setup › Fixed Assets › Settings: when depreciation starts for a new asset.

"use client";

import { useCallback, useEffect, useState } from "react";
import { Icon } from "@iconify/react";

import { FaSelect, Field, btnPrimary, btnSecondary, faFetch } from "@/app/components/fixed-assets/faUi";
import { FA_FIRST_MONTH_LABELS, type FaFirstMonthRule } from "@/lib/fixed-assets/depreciation";
import type { FaSettings } from "@/types/fixed-asset";

const URL = "/api/setup/fixed-assets/settings";

const RULE_HINTS: Record<FaFirstMonthRule, string> = {
  PURCHASE_MONTH:
    "The depreciation start date defaults to the purchase date, and the month of purchase is charged a full month — an asset bought on 30 Dec is depreciated for all of December.",
  NEXT_MONTH: "The depreciation start date defaults to the 1st of the month after purchase, so the month of purchase is not charged.",
};

export default function FaSettingsSetup() {
  const [saved, setSaved] = useState<FaSettings | null>(null);
  const [draft, setDraft] = useState<FaSettings | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const s = await faFetch<FaSettings>(URL);
      setSaved(s);
      setDraft(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the settings.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    if (!isEditing || saving || !draft) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const s = await faFetch<FaSettings>(URL, { method: "PUT", body: JSON.stringify(draft) });
      setSaved(s);
      setDraft(s);
      setIsEditing(false);
      setNotice("Settings saved. They apply to assets added from now on; existing assets keep their start dates.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the settings.");
    } finally {
      setSaving(false);
    }
  };

  if (!draft) {
    return error ? (
      <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">{error}</p>
    ) : (
      <p className="px-1 py-6 text-center text-xs text-slate-400">Loading…</p>
    );
  }

  const rule = draft.first_depreciation_month;

  return (
    <div className="max-w-2xl space-y-4">
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">{error}</p>}
      {notice && (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">{notice}</p>
      )}

      <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
        <h4 className="mb-3 text-xs font-bold tracking-wide text-slate-500">Depreciation</h4>
        <Field label="First depreciation month">
          <FaSelect
            value={rule}
            disabled={!isEditing}
            onChange={(v) => setDraft({ ...draft, first_depreciation_month: v as FaFirstMonthRule })}
            options={(Object.keys(FA_FIRST_MONTH_LABELS) as FaFirstMonthRule[]).map((k) => ({ value: k, label: FA_FIRST_MONTH_LABELS[k] }))}
          />
        </Field>
        <p className="mt-2 flex gap-1.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
          <Icon icon="solar:info-circle-linear" width={14} height={14} className="mt-px shrink-0" />
          <span>
            {RULE_HINTS[rule]} Used for new assets and the asset import; the start date can still be changed on each asset.
          </span>
        </p>
      </div>

      <div className="flex justify-end gap-2">
        {isEditing ? (
          <>
            <button
              key="cancel"
              type="button"
              disabled={saving}
              onClick={() => {
                setDraft(saved);
                setIsEditing(false);
              }}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button key="save" type="button" onClick={() => void save()} disabled={saving} className={btnPrimary}>
              {saving ? "Saving…" : "Save"}
            </button>
          </>
        ) : (
          <button
            key="edit"
            type="button"
            onClick={() => {
              setNotice("");
              setIsEditing(true);
            }}
            className={btnPrimary}
          >
            Edit
          </button>
        )}
      </div>
    </div>
  );
}
