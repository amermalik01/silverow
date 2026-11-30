// app/components/setup/general/company/tabs/GeneralTab.tsx

"use client";

import React, { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import MasterDropdown from "@/app/components/common/MasterDropdown";
import CurrencyDropdown from "@/app/components/common/CurrencyDropdown";
import NumericTextInput from "@/components/ui/NumericTextInput";
import { UploadDropzone } from "@/lib/uploadthing";
import { notifyCompanyBrandingChanged } from "@/app/components/layout/header/CompanyBrand";

import { CompanyProfile } from "../CompanySetupForm";

interface GeneralTabProps {
  initialProfile: CompanyProfile | null;
  onUpdated?: () => void;
}

/* ---- theme (same as the parties / items / HR records) ---- */
const cardClass =
  "rounded-xl border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#11161D] p-4 shadow-2xs";
const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-black outline-none transition-colors placeholder:text-slate-400 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100/80 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:disabled:border-slate-800 dark:disabled:bg-slate-900/70";
const rowClass = "grid grid-cols-12 items-center gap-x-3 gap-y-1 max-w-[560px]";
const labelClass =
  "col-span-4 text-sm font-medium text-black dark:text-slate-400";
const fieldClass = "col-span-8 min-w-0";

function SectionTitle({
  icon,
  title,
  extra,
}: {
  icon: string;
  title: string;
  extra?: React.ReactNode;
}) {
  return (
    <div className="mb-3.5 flex items-center justify-between gap-2">
      <div className="flex items-center gap-2 text-sm font-semibold text-black dark:text-slate-100">
        <Icon
          icon={icon}
          className="text-2xl text-emerald-800 dark:text-emerald-400"
        />
        {title}
      </div>
      {extra}
    </div>
  );
}

export default function GeneralTab({
  initialProfile,
  onUpdated,
}: GeneralTabProps) {
  const [profile, setProfile] = useState<CompanyProfile | null>(initialProfile);
  const [loading, setLoading] = useState(!initialProfile);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [removingLogo, setRemovingLogo] = useState(false);
  const [nameError, setNameError] = useState("");

  useEffect(() => {
    if (!initialProfile) {
      fetch("/api/setup/general/company")
        .then((res) => res.json())
        .then((data) => setProfile(data.profile || data))
        .catch((err) => toast.error(err.message))
        .finally(() => setLoading(false));
    } else {
      setProfile(initialProfile);
      setLoading(false);
    }
  }, [initialProfile]);

  const update = <K extends keyof CompanyProfile>(
    key: K,
    value: CompanyProfile[K],
  ) => setProfile((prev) => (prev ? { ...prev, [key]: value } : prev));

  const handleChange = (
    e: React.ChangeEvent<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >,
  ) => update(e.target.name as keyof CompanyProfile, e.target.value as never);

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!profile) return;

    if (!profile.name?.trim()) {
      setNameError("Company name is required.");
      return;
    }
    setNameError("");
    setSaving(true);

    try {
      const res = await fetch("/api/setup/general/company", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        // body: JSON.stringify(profile),
        body: JSON.stringify({
          ...profile,
          web_address: normalizeWebsite(profile.web_address || ""),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok)
        throw new Error(body.error || "Could not save company configuration.");

      toast.success("Company settings updated successfully.");
      notifyCompanyBrandingChanged({ name: profile.name.trim() });
      onUpdated?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "An error occurred.");
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setProfile(initialProfile);
    setNameError("");
  };

  const removeLogo = async () => {
    setRemovingLogo(true);
    try {
      const res = await fetch("/api/setup/general/company/logo", {
        method: "DELETE",
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Failed to remove the logo.");
      update("logo_url", undefined);
      notifyCompanyBrandingChanged({ logo_url: null });
      toast.success("Company logo removed.");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to remove the logo.",
      );
    } finally {
      setRemovingLogo(false);
    }
  };

  const normalizeWebsite = (website: string) => {
    const trimmed = website.trim();

    if (!trimmed) return "";

    return trimmed.includes("://") ? trimmed : `https://${trimmed}`;
  };

  if (loading) {
    return (
      <div className="animate-pulse space-y-4">
        <div className="h-48 rounded-xl bg-slate-100 dark:bg-slate-800" />
        <div className="h-32 rounded-xl bg-slate-100 dark:bg-slate-800" />
      </div>
    );
  }

  const outlineButton =
    "flex h-9 items-center gap-2 rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800";

  return (
    <form onSubmit={handleSave} className="space-y-4">
      {/* Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-slate-500 dark:text-slate-400">
          These details appear on printed documents and in the app header.
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleReset}
            disabled={saving}
            className={outlineButton}
          >
            <Icon icon="tabler:arrow-back-up" className="h-4 w-4" />
            Reset
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex h-9 items-center gap-2 rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-60"
          >
            <Icon
              icon={saving ? "svg-spinners:180-ring-with-bg" : "lucide:save"}
              className="h-4 w-4"
            />
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Company details */}
        <section className={`${cardClass} xl:col-span-7`}>
          <SectionTitle icon="tabler:building" title="Company Details" />

          <div className="space-y-3">
            <div className={rowClass}>
              <label className={labelClass}>
                Name <span className="text-red-500">*</span>
              </label>
              <div className={fieldClass}>
                <input
                  type="text"
                  name="name"
                  value={profile?.name || ""}
                  onChange={(e) => {
                    handleChange(e);
                    if (nameError) setNameError("");
                  }}
                  className={`${inputClass} ${nameError ? "border-red-500 focus:border-red-500 focus:ring-red-500" : ""}`}
                />
                {nameError && (
                  <p className="mt-0.5 text-[11px] text-red-500">{nameError}</p>
                )}
              </div>
            </div>

            <div className={rowClass}>
              <label className={labelClass}>Address Line 1</label>
              <div className={fieldClass}>
                <input
                  type="text"
                  name="address_line1"
                  value={profile?.address_line1 || ""}
                  onChange={handleChange}
                  className={inputClass}
                />
              </div>
            </div>

            <div className={rowClass}>
              <label className={labelClass}>Address Line 2</label>
              <div className={fieldClass}>
                <input
                  type="text"
                  name="address_line2"
                  value={profile?.address_line2 || ""}
                  onChange={handleChange}
                  className={inputClass}
                />
              </div>
            </div>

            <div className={rowClass}>
              <label className={labelClass}>City / County</label>
              <div className={`${fieldClass} grid grid-cols-2 gap-2`}>
                <input
                  type="text"
                  name="city"
                  placeholder="City / Town"
                  value={profile?.city || ""}
                  onChange={handleChange}
                  className={inputClass}
                />
                <input
                  type="text"
                  name="county"
                  placeholder="County"
                  value={profile?.county || ""}
                  onChange={handleChange}
                  className={inputClass}
                />
              </div>
            </div>

            <div className={rowClass}>
              <label className={labelClass}>Postcode / Country</label>
              <div className={`${fieldClass} grid grid-cols-2 gap-2`}>
                <input
                  type="text"
                  name="postal_code"
                  placeholder="Postcode"
                  value={profile?.postal_code || ""}
                  onChange={handleChange}
                  className={`${inputClass} uppercase`}
                />
                <MasterDropdown
                  type="Country"
                  value={profile?.country_code || "GB"}
                  valueKey="code"
                  displayFormat="name"
                  onChange={(val) => update("country_code", val || "")}
                  className={inputClass}
                />
              </div>
            </div>

            <div className={rowClass}>
              <label className={labelClass}>Telephone</label>
              <div className={fieldClass}>
                <input
                  type="tel"
                  name="telephone"
                  value={profile?.telephone || ""}
                  onChange={handleChange}
                  className={inputClass}
                />
              </div>
            </div>

            <div className={rowClass}>
              <label className={labelClass}>Fax</label>
              <div className={fieldClass}>
                <input
                  type="text"
                  name="fax"
                  value={profile?.fax || ""}
                  onChange={handleChange}
                  className={inputClass}
                />
              </div>
            </div>

            <div className={rowClass}>
              <label className={labelClass}>Web Address</label>
              <div className={fieldClass}>
                <input
                  type="text"
                  name="web_address"
                  value={profile?.web_address || ""}
                  onChange={handleChange}
                  onBlur={(e) =>
                    update("web_address", normalizeWebsite(e.target.value))
                  }
                  className={`${inputClass} text-emerald-800 underline dark:text-emerald-400`}
                  placeholder="https://example.com"
                />

                {/* <input type="text" name="web_address" placeholder="www.example.com" value={profile?.web_address || ""} onChange={handleChange} className={inputClass} /> */}
              </div>
            </div>

            <div className={`${rowClass} items-start`}>
              <label className={`${labelClass} pt-1.5`}>
                Additional Printable Info
              </label>
              <div className={fieldClass}>
                <textarea
                  rows={3}
                  name="additional_printable_info"
                  value={profile?.additional_printable_info || ""}
                  onChange={handleChange}
                  placeholder="Shown on printed documents (e.g. registration details)"
                  className={`${inputClass} resize-none`}
                />
              </div>
            </div>
          </div>
        </section>

        <div className="space-y-4 xl:col-span-5">
          {/* Logo */}
          <section className={cardClass}>
            <SectionTitle
              icon="tabler:photo"
              title="Company Logo"
              extra={
                profile?.logo_url ? (
                  <button
                    type="button"
                    onClick={() => void removeLogo()}
                    disabled={removingLogo || uploading}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50 dark:hover:bg-red-950/40"
                  >
                    <Icon
                      icon={
                        removingLogo
                          ? "svg-spinners:180-ring-with-bg"
                          : "tabler:trash"
                      }
                      className="h-4 w-4"
                    />
                    Remove
                  </button>
                ) : null
              }
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-5">
              {/* Preview */}
              <div className="sm:col-span-2">
                <div className="flex h-36 items-center justify-center rounded-xl border border-slate-200 bg-[linear-gradient(45deg,#f8fafc_25%,transparent_25%),linear-gradient(-45deg,#f8fafc_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#f8fafc_75%),linear-gradient(-45deg,transparent_75%,#f8fafc_75%)] bg-[length:16px_16px] bg-[position:0_0,0_8px,8px_-8px,-8px_0] p-3 dark:border-slate-700 dark:bg-slate-900">
                  {profile?.logo_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={profile.logo_url}
                      alt="Company logo"
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <div className="text-center">
                      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-800 text-base font-bold text-white">
                        {(profile?.name || "C")
                          .split(/\s+/)
                          .filter(Boolean)
                          .slice(0, 2)
                          .map((p) => p.charAt(0).toUpperCase())
                          .join("")}
                      </span>
                      <p className="mt-2 text-[11px] text-slate-500">
                        No logo — the name is shown
                      </p>
                    </div>
                  )}
                </div>
                <p className="mt-1.5 text-center text-[11px] text-slate-500">
                  Header preview
                </p>
              </div>

              {/* Upload */}
              <div className="sm:col-span-3">
                <div className="rounded-xl border border-dashed border-emerald-400/80 bg-emerald-50/15 p-3 dark:border-emerald-800/80 dark:bg-[#11161D]">
                  <UploadDropzone
                    endpoint="companyLogoUploader"
                    config={{ mode: "auto" }}
                    onUploadBegin={() => setUploading(true)}
                    onClientUploadComplete={(res) => {
                      setUploading(false);
                      const file = res?.[0];
                      const url =
                        (file?.serverData as { fileUrl?: string } | undefined)
                          ?.fileUrl ||
                        file?.ufsUrl ||
                        file?.url;
                      if (url) {
                        update("logo_url", url);
                        notifyCompanyBrandingChanged({ logo_url: url });
                      }
                      toast.success("Company logo uploaded.");
                    }}
                    onUploadError={(error: Error) => {
                      setUploading(false);
                      toast.error(error.message || "Logo upload failed.");
                    }}
                    appearance={{
                      container: "w-full border-0 bg-transparent p-0 gap-1.5",
                      label:
                        "text-sm font-bold text-black dark:text-slate-100 cursor-pointer",
                      allowedContent:
                        "text-[11px] text-slate-600 dark:text-slate-400",
                      button: `h-9 px-4 rounded-lg text-sm font-semibold text-white ${
                        uploading
                          ? "bg-slate-400 cursor-not-allowed"
                          : "bg-emerald-700 hover:bg-emerald-800"
                      }`,
                    }}
                    content={{
                      uploadIcon: (
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-200/70 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/60 dark:text-emerald-400">
                          <Icon
                            icon="tabler:cloud-upload"
                            className="text-xl"
                          />
                        </div>
                      ),
                      label: uploading
                        ? "Uploading..."
                        : profile?.logo_url
                          ? "Replace logo"
                          : "Upload logo",
                      allowedContent: "PNG, JPG, WEBP or SVG • max 2 MB",
                      button: uploading
                        ? "Uploading..."
                        : profile?.logo_url
                          ? "Replace"
                          : "Upload",
                    }}
                  />
                </div>
                <ul className="mt-2 space-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  <li>• Saved straight away — no need to press Save.</li>
                  <li>
                    • Best results: a wide logo on a transparent background,
                    about 300 × 100 px.
                  </li>
                </ul>
              </div>
            </div>
          </section>

          {/* Preferences */}
          <section className={cardClass}>
            <SectionTitle icon="tabler:adjustments" title="Preferences" />
            <div className="space-y-3">
              <div className={rowClass}>
                <label className={labelClass}>Base Currency</label>
                <div className={fieldClass}>
                  <CurrencyDropdown
                    value={profile?.base_currency}
                    valueKey="code"
                    onChange={(val) => update("base_currency", val || "")}
                    className={inputClass}
                  />
                </div>
              </div>

              <div className={rowClass}>
                <label className={labelClass}>Number of Users</label>
                <div className={fieldClass}>
                  <NumericTextInput
                    allowDecimals={false}
                    value={Number(profile?.number_of_users) || 100}
                    disabled
                    onChange={() => {}}
                    className={`${inputClass} tabular-nums`}
                  />
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Set by your subscription plan.
                  </p>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </form>
  );
}
