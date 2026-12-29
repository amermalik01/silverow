// app/components/finance/bank-feed/TemplateEditor.tsx
// The column layout of a bank's CSV / Excel export (import template). With the file's headers the
// columns are drop-downs; without them a column is typed as its header text, letter (A) or number (1).

"use client";

import type { ImportTemplate } from "@/types/finance/bank-feed";

import { SwitchPill, fieldRowClass, inputClass, labelClass } from "./bankFeedUi";

export const BLANK_TEMPLATE: ImportTemplate = {
  sheet: null,
  skip_rows: 0,
  has_header: true,
  date_column: "Date",
  date_format: "auto",
  description_column: "Description",
  description_extra_column: null,
  reference_column: null,
  counterparty_column: null,
  bank_id_column: null,
  balance_column: null,
  amount_mode: "single",
  amount_column: "Amount",
  amount_sign: "in_positive",
  money_in_column: null,
  money_out_column: null,
};

const letter = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(64 + Math.floor(i / 26)) + String.fromCharCode(65 + (i % 26)));

export default function TemplateEditor({
  value,
  onChange,
  headers = [],
  disabled = false,
}: {
  value: ImportTemplate;
  onChange: (t: ImportTemplate) => void;
  headers?: string[];
  disabled?: boolean;
}) {
  const set = (patch: Partial<ImportTemplate>) => onChange({ ...value, ...patch });
  const options = value.has_header
    ? headers.map((h, i) => ({ value: h || letter(i), label: h ? `${h} (${letter(i)})` : `Column ${letter(i)}` }))
    : headers.map((_, i) => ({ value: letter(i), label: `Column ${letter(i)}` }));

  const column = ({ label, field, required, hint }: { label: string; field: keyof ImportTemplate; required?: boolean; hint?: string }) => {
    const current = (value[field] as string | null) ?? "";
    return (
      <div key={field} className={fieldRowClass} title={hint}>
        <label className={labelClass}>
          {label}
          {required && <span className="ml-1 text-red-500">*</span>}
        </label>
        {options.length ? (
          <select value={current} onChange={(e) => set({ [field]: e.target.value || null } as Partial<ImportTemplate>)} disabled={disabled} className={`${inputClass} sm:col-span-2`}>
            <option value="">{required ? "Choose…" : "Not in the file"}</option>
            {current && !options.some((o) => o.value === current) && <option value={current}>{current}</option>}
            {options.map((o) => (
              <option key={o.value + o.label} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        ) : (
          <input
            value={current}
            onChange={(e) => set({ [field]: e.target.value || null } as Partial<ImportTemplate>)}
            disabled={disabled}
            placeholder={required ? "Header text, letter or number" : "Not in the file"}
            className={`${inputClass} sm:col-span-2`}
          />
        )}
      </div>
    );
  };

  return (
    <div className="grid grid-cols-1 gap-x-6 gap-y-2 xl:grid-cols-2">
      <div className="space-y-2">
        <div className={fieldRowClass}>
          <label className={labelClass}>Header Row</label>
          <div className="sm:col-span-2">
            <SwitchPill checked={value.has_header} disabled={disabled} onChange={(v) => set({ has_header: v })} label={value.has_header ? "The file has a header row" : "No header row"} />
          </div>
        </div>
        <div className={fieldRowClass} title="Bank name, account details… above the transactions">
          <label className={labelClass}>Rows to Skip</label>
          <input
            type="number"
            min={0}
            max={50}
            value={value.skip_rows}
            onChange={(e) => set({ skip_rows: Math.max(0, Math.min(50, Number(e.target.value) || 0)) })}
            disabled={disabled}
            className={`${inputClass} sm:col-span-2`}
          />
        </div>
        <div className={fieldRowClass} title="Excel files: the sheet name or number. Empty = the first sheet.">
          <label className={labelClass}>Sheet</label>
          <input value={value.sheet ?? ""} onChange={(e) => set({ sheet: e.target.value || null })} disabled={disabled} placeholder="First sheet" className={`${inputClass} sm:col-span-2`} />
        </div>
        {column({ label: "Date", field: "date_column", required: true })}
        <div className={fieldRowClass}>
          <label className={labelClass}>Date Format</label>
          <select value={value.date_format} onChange={(e) => set({ date_format: e.target.value as ImportTemplate["date_format"] })} disabled={disabled} className={`${inputClass} sm:col-span-2`}>
            <option value="auto">Recognise (UK day first)</option>
            <option value="DD/MM/YYYY">DD/MM/YYYY</option>
            <option value="MM/DD/YYYY">MM/DD/YYYY (US)</option>
            <option value="YYYY-MM-DD">YYYY-MM-DD</option>
          </select>
        </div>
        {column({ label: "Description", field: "description_column" })}
        {column({ label: "More Description", field: "description_extra_column", hint: "Added to the description (e.g. a second details column)" })}
      </div>
      <div className="space-y-2">
        <div className={fieldRowClass}>
          <label className={labelClass}>Amounts</label>
          <select value={value.amount_mode} onChange={(e) => set({ amount_mode: e.target.value as ImportTemplate["amount_mode"] })} disabled={disabled} className={`${inputClass} sm:col-span-2`}>
            <option value="single">One amount column (+ / −)</option>
            <option value="split">Money in and money out columns</option>
          </select>
        </div>
        {value.amount_mode === "single" ? (
          <>
            {column({ label: "Amount", field: "amount_column", required: true })}
            <div className={fieldRowClass}>
              <label className={labelClass}>Sign</label>
              <select value={value.amount_sign} onChange={(e) => set({ amount_sign: e.target.value as ImportTemplate["amount_sign"] })} disabled={disabled} className={`${inputClass} sm:col-span-2`}>
                <option value="in_positive">Money in is positive (most banks)</option>
                <option value="out_positive">Money out is positive (most card exports)</option>
              </select>
            </div>
          </>
        ) : (
          <>
            {column({ label: "Money In", field: "money_in_column", required: true })}
            {column({ label: "Money Out", field: "money_out_column", required: true })}
          </>
        )}
        {column({ label: "Reference", field: "reference_column" })}
        {column({ label: "Counterparty", field: "counterparty_column" })}
        {column({ label: "Balance", field: "balance_column", hint: "Running balance: gives the statement's opening and closing balance" })}
        {column({ label: "Bank Transaction ID", field: "bank_id_column", hint: "The bank's own id: the safest way to skip transactions already imported" })}
      </div>
    </div>
  );
}
