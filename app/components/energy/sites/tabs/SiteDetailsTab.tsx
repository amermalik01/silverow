// app/components/energy/sites/tabs/SiteDetailsTab.tsx


"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import SelectWithAddModal from "@/app/components/common/SelectWithAddModal";
import type { SitesFormData } from "@/types/sites";
import { serviceStartFrom } from "@/lib/utils/energy-site-dates";
import NumericTextInput from "@/components/ui/NumericTextInput";

import SiteMeterSection from "../components/SiteMeterSection";
import SiteBessAllocation from "../components/SiteBessAllocation";
import OptimizerHistoryModal from "../components/OptimizerHistoryModal";
import { DatePicker } from "@/components/ui/date-picker";
import { Icon } from "@iconify/react";
import {
  sectionIcon,
  siteCardClass,
  siteInputClass,
  siteLabelClass,
  SiteSectionTitle,
  SiteSwitchPill,
  fromPickerDate,
  toPickerDate,
} from "../siteStyles";

interface Props {
  site: SitesFormData;
  setSiteRec: Dispatch<SetStateAction<SitesFormData>>;
  errors: Record<string, string>;
  isReadonly?: boolean;
}

const inputClass = siteInputClass;

/* ------------------------------------------------------------------ */
/* Setup › Energy lists (GSP, DNO, Segment) with "+ Add New"           */
/* ------------------------------------------------------------------ */

type ListType =
  | "gsp"
  | "gsp_codes"
  | "dno"
  | "segments"
  | "lease_types"
  | "occupation_basis"
  | "optimizers"
  | "bess_functions";
type ListOption = { id: string; name: string };

const LIST_TYPES: ListType[] = [
  "gsp",
  "gsp_codes",
  "dno",
  "segments",
  "lease_types",
  "occupation_basis",
  "optimizers",
  "bess_functions",
];

/** Latitude / longitude from the input ("" clears it). */
const coordinate = (raw: string): number | null => {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
};

/**
 * Sites keep the chosen name as text, so options use the name as their value.
 * A value that is no longer in the list stays selectable so it isn't lost.
 */
function SetupListSelect({
  listType,
  value,
  onChange,
  options,
  onAdded,
  placeholder,
  disabled,
}: {
  listType: ListType;
  value: string;
  onChange: (name: string) => void;
  options: ListOption[];
  onAdded: (option: ListOption) => void;
  placeholder: string;
  disabled?: boolean;
}) {
  // The add-new modal selects the new record by id: remember id -> name for that moment
  const addedNames = useRef(new Map<string, string>());

  const items = options.map((o) => ({ id: o.name, name: o.name }));
  const current = (value || "").trim();
  if (current && !items.some((i) => i.id === current)) {
    items.unshift({ id: current, name: current });
  }

  return (
    <SelectWithAddModal
      disabled={disabled}
      value={current}
      items={items}
      placeholder={placeholder}
      apiEndpoint={`/api/setup/energy/${listType}`}
      onItemAdded={(added) => {
        addedNames.current.set(added.id, added.name);
        onAdded({ id: added.id, name: added.name });
      }}
      onChange={(val) => onChange(addedNames.current.get(val) ?? val)}
      className={inputClass}
    />
  );
}

const labelClass = siteLabelClass;

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <SiteSectionTitle icon={sectionIcon(typeof children === "string" ? children : "")}>{children}</SiteSectionTitle>
  );
}

function FormField({
  label,
  required = false,
  error,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-3">
      <label className={labelClass}>
        {label}
        {required && <span className="ml-1 text-red-500">*</span>}
      </label>
      <div className="sm:col-span-2">
        {children}
        {error && (
          <p className="mt-1 text-[11px] text-red-500">{error}</p>
        )}
      </div>
    </div>
  );
}

export default function SiteDetailsTab({
  site,
  setSiteRec,
  errors,
  isReadonly = false,
}: Props) {
  const [lists, setLists] = useState<Record<ListType, ListOption[]>>({
    gsp: [],
    gsp_codes: [],
    dno: [],
    segments: [],
    lease_types: [],
    occupation_basis: [],
    optimizers: [],
    bess_functions: [],
  });
  const [historyOpen, setHistoryOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all(
      LIST_TYPES.map((type) =>
        fetch(`/api/setup/energy/${type}`, { cache: "no-store", signal: controller.signal })
          .then((res) => (res.ok ? res.json() : []))
          .then((rows: unknown) =>
            Array.isArray(rows)
              ? (rows as { id: string; name: string }[]).map((r) => ({ id: String(r.id), name: String(r.name) }))
              : [],
          )
          .catch(() => [] as ListOption[]),
      ),
    ).then((results) => {
      if (controller.signal.aborted) return;
      const next = {} as Record<ListType, ListOption[]>;
      LIST_TYPES.forEach((type, index) => {
        next[type] = results[index];
      });
      setLists(next);
    });
    return () => controller.abort();
  }, []);

  const addOption = (type: ListType, option: ListOption) =>
    setLists((prev) => ({
      ...prev,
      [type]: [...prev[type], option].sort((a, b) => a.name.localeCompare(b.name)),
    }));

  const updateSite = <K extends keyof SitesFormData>(
    key: K,
    value: SitesFormData[K],
  ) => {
    setSiteRec((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <div className="space-y-4">
      <section className={siteCardClass}>
        <SectionHeading>Site Information</SectionHeading>

        <div className="grid grid-cols-1 items-start gap-x-8 gap-y-3 lg:grid-cols-2">
          <div className="space-y-3">
            <FormField label="Client Site No." error={errors.client_site_no}>
              <input
                type="text"
                value={site.client_site_no}
                disabled={isReadonly}
                onChange={(e) =>
                  updateSite("client_site_no", e.target.value)
                }
                placeholder="Client's own site number (optional)"
                maxLength={50}
                className={inputClass}
              />
            </FormField>

            <FormField label="Grid Supply Point (GSP)">
              <SetupListSelect
                listType="gsp"
                value={site.gsp_uk}
                onChange={(name) => updateSite("gsp_uk", name)}
                options={lists.gsp}
                onAdded={(option) => addOption("gsp", option)}
                placeholder="Select Grid Supply Point"
                disabled={isReadonly}
              />
            </FormField>

            <FormField label="GSP Code">
              <SetupListSelect
                listType="gsp_codes"
                value={site.gsp_code}
                onChange={(name) => updateSite("gsp_code", name)}
                options={lists.gsp_codes}
                onAdded={(option) => addOption("gsp_codes", option)}
                placeholder="Select GSP Code"
                disabled={isReadonly}
              />
            </FormField>

            <FormField label="Site Latitude" error={errors.site_latitude}>
              <input
                type="number"
                step="0.000001"
                min={-90}
                max={90}
                inputMode="decimal"
                value={site.site_latitude ?? ""}
                disabled={isReadonly}
                onChange={(e) => updateSite("site_latitude", coordinate(e.target.value))}
                placeholder="e.g. 51.507351"
                className={`${inputClass} tabular-nums`}
              />
            </FormField>

            <FormField label="Site Longitude" error={errors.site_longitude}>
              <input
                type="number"
                step="0.000001"
                min={-180}
                max={180}
                inputMode="decimal"
                value={site.site_longitude ?? ""}
                disabled={isReadonly}
                onChange={(e) => updateSite("site_longitude", coordinate(e.target.value))}
                placeholder="e.g. -0.127758"
                className={`${inputClass} tabular-nums`}
              />
            </FormField>

            <FormField label="Lease Site Type">
              <SetupListSelect
                listType="lease_types"
                value={site.lease_site_type}
                onChange={(name) => updateSite("lease_site_type", name)}
                options={lists.lease_types}
                onAdded={(option) => addOption("lease_types", option)}
                placeholder="Select Lease Site Type"
                disabled={isReadonly}
              />
            </FormField>

            <FormField label="Basis of Occupation (Agreement)">
              <SetupListSelect
                listType="occupation_basis"
                value={site.occupation_basis}
                onChange={(name) => updateSite("occupation_basis", name)}
                options={lists.occupation_basis}
                onAdded={(option) => addOption("occupation_basis", option)}
                placeholder="Select Basis of Occupation"
                disabled={isReadonly}
              />
            </FormField>
          </div>

          <div className="space-y-3">
            <FormField label="Distribution Network Operator">
              <SetupListSelect
                listType="dno"
                value={site.distributor_network_operator}
                onChange={(name) => updateSite("distributor_network_operator", name)}
                options={lists.dno}
                onAdded={(option) => addOption("dno", option)}
                placeholder="Select Network Operator"
                disabled={isReadonly}
              />
            </FormField>

            <FormField label="Segment / Classification">
              <SetupListSelect
                listType="segments"
                value={site.segments}
                onChange={(name) => updateSite("segments", name)}
                options={lists.segments}
                onAdded={(option) => addOption("segments", option)}
                placeholder="Select Segment / Classification"
                disabled={isReadonly}
              />
            </FormField>

            <FormField label="Install Date" error={errors.install_date}>
              <DatePicker
                value={toPickerDate(site.install_date)}
                disabled={isReadonly}
                onChange={(date) => updateSite("install_date", fromPickerDate(date))}
                className={inputClass}
              />
            </FormField>

            <FormField label="Commissioning Date" error={errors.commissioning_date}>
              <DatePicker
                value={toPickerDate(site.commissioning_date)}
                disabled={isReadonly}
                onChange={(date) => {
                  const commissioning = fromPickerDate(date);
                  // The service period starts six months after commissioning (Site Service tab)
                  setSiteRec((prev) => ({
                    ...prev,
                    commissioning_date: commissioning,
                    service_start_date: commissioning ? serviceStartFrom(commissioning) : prev.service_start_date,
                  }));
                }}
                className={inputClass}
              />
            </FormField>

            <FormField label="Go Live Date" error={errors.go_live_date}>
              <DatePicker
                value={toPickerDate(site.go_live_date)}
                disabled={isReadonly}
                onChange={(date) => updateSite("go_live_date", fromPickerDate(date))}
                className={inputClass}
              />
            </FormField>

            <FormField label="Optimizer" error={errors.optimizer}>
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <SetupListSelect
                    listType="optimizers"
                    value={site.optimizer}
                    onChange={(name) => updateSite("optimizer", name)}
                    options={lists.optimizers}
                    onAdded={(option) => addOption("optimizers", option)}
                    placeholder="Select Optimizer"
                    disabled={isReadonly}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setHistoryOpen(true)}
                  disabled={!site.id}
                  title={site.id ? "Who changed the optimizer, and when" : "History is available once the site is saved"}
                  className="inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
                >
                  <Icon icon="tabler:history" className="h-4 w-4" />
                  History
                </button>
              </div>
            </FormField>
          </div>
        </div>
      </section>

      <section className={siteCardClass}>
        <SectionHeading>Grid Connection</SectionHeading>

        <div className="grid grid-cols-1 items-start gap-x-8 gap-y-3 lg:grid-cols-2">
          <div className="space-y-3">
            <FormField
              label="Connection Size (kWh)"
              error={errors.connection_size}
            >
              <NumericTextInput
                allowDecimals
                decimalScale={3}
                min={0}
                disabled={isReadonly}
                value={site.connection_size ?? 0}
                onChange={(value) =>
                  updateSite("connection_size", value)
                }
                className={inputClass}
              />
            </FormField>

          </div>

          <div className="space-y-3">
            <FormField
              label="Approved Connection (kWh)"
              error={errors.connection_size_approved}
            >
              <NumericTextInput
                allowDecimals
                decimalScale={3}
                min={0}
                disabled={isReadonly}
                value={site.connection_size_approved ?? 0}
                onChange={(value) =>
                  updateSite("connection_size_approved", value)
                }
                className={inputClass}
              />
            </FormField>
          </div>
        </div>
      </section>

      <SiteMeterSection
        site={site}
        setSiteRec={setSiteRec}
        errors={errors}
        isReadonly={isReadonly}
      />

      <section className={siteCardClass}>
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
          <SiteSectionTitle className="mb-0">Battery Energy Storage System</SiteSectionTitle>
          <SiteSwitchPill
            label="UPS Enabled"
            checked={site.ups_enabled}
            disabled={isReadonly}
            onChange={(value) => updateSite("ups_enabled", value)}
          />
        </div>

        <div className="grid grid-cols-1 items-start gap-x-8 gap-y-3 lg:grid-cols-2">
          <div className="space-y-3">
            <FormField label="BESS Brand" error={errors.bess_brand}>
              <input
                type="text"
                value={site.bess_brand}
                disabled={isReadonly}
                onChange={(e) => updateSite("bess_brand", e.target.value)}
                placeholder="e.g. Tesla"
                maxLength={150}
                className={inputClass}
              />
            </FormField>

            <FormField label="BESS Model" error={errors.bess_model}>
              <input
                type="text"
                value={site.bess_model}
                disabled={isReadonly}
                onChange={(e) => updateSite("bess_model", e.target.value)}
                placeholder="e.g. Megapack 2"
                maxLength={150}
                className={inputClass}
              />
            </FormField>
          </div>

          <div className="space-y-3">
            <FormField label="BESS Function" error={errors.bess_function}>
              <SetupListSelect
                listType="bess_functions"
                value={site.bess_function}
                onChange={(name) => updateSite("bess_function", name)}
                options={lists.bess_functions}
                onAdded={(option) => addOption("bess_functions", option)}
                placeholder="Select BESS Function"
                disabled={isReadonly}
              />
            </FormField>
          </div>
        </div>
      </section>

      {historyOpen && site.id && (
        <OptimizerHistoryModal
          siteId={site.id}
          siteLabel={[site.site_no, site.site_name].filter(Boolean).join(" · ")}
          onClose={() => setHistoryOpen(false)}
        />
      )}

      <SiteBessAllocation
        site={site}
        setSiteRec={setSiteRec}
        errors={errors}
        isReadonly={isReadonly}
      />
    </div>
  );
}