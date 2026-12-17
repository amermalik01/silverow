// app/components/energy/sites/tabs/SiteDetailsTab.tsx


"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import SelectWithAddModal from "@/app/components/common/SelectWithAddModal";
import type { SitesFormData, BessFunction } from "@/types/sites";
import NumericTextInput from "@/components/ui/NumericTextInput";

import SiteMeterSection from "../components/SiteMeterSection";
import SiteBessAllocation from "../components/SiteBessAllocation";
import {
  sectionIcon,
  siteCardClass,
  siteInputClass,
  siteLabelClass,
  SiteSectionTitle,
  SiteSwitchPill,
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

type ListType = "gsp" | "dno" | "segments";
type ListOption = { id: string; name: string };

const LIST_TYPES: ListType[] = ["gsp", "dno", "segments"];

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
    dno: [],
    segments: [],
  });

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
    ).then(([gsp, dno, segments]) => {
      if (!controller.signal.aborted) setLists({ gsp, dno, segments });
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
            <FormField label="BESS Brand / Model">
              <input
                type="text"
                value={site.bess_brand_model}
                disabled={isReadonly}
                onChange={(e) =>
                  updateSite("bess_brand_model", e.target.value)
                }
                className={inputClass}
              />
            </FormField>

            <FormField label="BESS Function">
              <select
                value={site.bess_function}
                disabled={isReadonly}
                onChange={(e) =>
                  updateSite(
                    "bess_function",
                    e.target.value as BessFunction,
                  )
                }
                className={inputClass}
              >
                <option value="TRADING">Energy Trading</option>
                <option value="UPS">UPS</option>
                <option value="PEAK_SHAVING">Peak Shaving</option>
                <option value="BACKUP">Backup Power</option>
                <option value="OTHER">Other</option>
              </select>
            </FormField>
          </div>

          <div className="space-y-3">
            <FormField label="Trading Configuration">
              <input
                type="text"
                value={site.bess_function_trading}
                disabled={isReadonly}
                onChange={(e) =>
                  updateSite("bess_function_trading", e.target.value)
                }
                className={inputClass}
              />
            </FormField>
          </div>
        </div>
      </section>

      <SiteBessAllocation
        site={site}
        setSiteRec={setSiteRec}
        errors={errors}
        isReadonly={isReadonly}
      />
    </div>
  );
}