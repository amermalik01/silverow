// app/components/setup/general/company/tabs/AdditionalAddressTab.tsx

"use client";

import React, { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import MasterDropdown from "@/app/components/common/MasterDropdown";
import {
  ConfirmDeleteModal,
  EmptyState,
  FieldRow,
  FormHeader,
  ListToolbar,
  SectionTitle,
  cardClass,
  errorInputClass,
  iconButtonClass,
  iconDangerButtonClass,
  inputClass,
  tableHeadRowClass,
  tableRowClass,
  tableWrapClass,
} from "./setupKit";

interface AdditionalAddress {
  id?: string;
  name: string;
  address_line1: string;
  address_line2: string;
  city: string;
  county: string;
  postal_code: string;
  country_code: string;
  contact_person: string;
  job_title: string;
  mobile: string;
  telephone: string;
  fax: string;
  email: string;
}

export default function AdditionalAddressTab() {
  const [addresses, setAddresses] = useState<AdditionalAddress[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [mode, setMode] = useState<"list" | "form">("list");
  const [current, setCurrent] = useState<Partial<AdditionalAddress>>({});
  const [saving, setSaving] = useState(false);
  const [nameError, setNameError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<AdditionalAddress | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    fetch("/api/setup/general/company/addresses")
      .then((res) => res.json())
      .then((data) => {
        if (data.addresses) setAddresses(data.addresses);
      })
      .catch((err) => console.error("Error loading addresses:", err))
      .finally(() => setLoading(false));
  }, []);

  const set = <K extends keyof AdditionalAddress>(key: K, value: AdditionalAddress[K]) =>
    setCurrent((prev) => ({ ...prev, [key]: value }));

  const openForm = (addr?: AdditionalAddress) => {
    setCurrent(addr ? { ...addr } : { country_code: "GB" });
    setNameError("");
    setMode("form");
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!current.name?.trim()) {
      setNameError("Name is required.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/setup/general/company/addresses", {
        method: current.id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(current),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save address");

      if (current.id) {
        setAddresses((prev) => prev.map((a) => (a.id === current.id ? data.address : a)));
      } else {
        setAddresses((prev) => [data.address, ...prev]);
      }

      toast.success(current.id ? "Address updated." : "Address added.");
      setCurrent({});
      setMode("list");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save address");
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget?.id) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/setup/general/company/addresses?id=${deleteTarget.id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to delete address");
      setAddresses((prev) => prev.filter((a) => a.id !== deleteTarget.id));
      toast.success("Address deleted.");
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete address");
    } finally {
      setDeleting(false);
    }
  };

  const term = searchTerm.toLowerCase();
  const filtered = addresses.filter(
    (a) =>
      a.name?.toLowerCase().includes(term) ||
      a.city?.toLowerCase().includes(term) ||
      a.contact_person?.toLowerCase().includes(term),
  );

  /* ------------------------------ FORM ------------------------------ */
  if (mode === "form") {
    return (
      <form onSubmit={handleSave} className="space-y-4">
        <FormHeader
          title={current.id ? "Edit Additional Address" : "Add Additional Address"}
          subtitle="A branch, warehouse or other company location."
          onBack={() => setMode("list")}
          saving={saving}
        />

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <section className={cardClass}>
            <SectionTitle icon="tabler:map-pin" title="Address" />
            <div className="space-y-3">
              <FieldRow label="Name" required error={nameError}>
                <input
                  type="text"
                  value={current.name || ""}
                  onChange={(e) => {
                    set("name", e.target.value);
                    if (nameError) setNameError("");
                  }}
                  className={`${inputClass} ${nameError ? errorInputClass : ""}`}
                />
              </FieldRow>
              <FieldRow label="Address Line 1">
                <input type="text" value={current.address_line1 || ""} onChange={(e) => set("address_line1", e.target.value)} className={inputClass} />
              </FieldRow>
              <FieldRow label="Address Line 2">
                <input type="text" value={current.address_line2 || ""} onChange={(e) => set("address_line2", e.target.value)} className={inputClass} />
              </FieldRow>
              <FieldRow label="City / County">
                <div className="grid grid-cols-2 gap-2">
                  <input type="text" placeholder="City" value={current.city || ""} onChange={(e) => set("city", e.target.value)} className={inputClass} />
                  <input type="text" placeholder="County" value={current.county || ""} onChange={(e) => set("county", e.target.value)} className={inputClass} />
                </div>
              </FieldRow>
              <FieldRow label="Postcode / Country">
                <div className="grid grid-cols-2 gap-2">
                  <input type="text" placeholder="Postcode" value={current.postal_code || ""} onChange={(e) => set("postal_code", e.target.value)} className={`${inputClass} uppercase`} />
                  <MasterDropdown
                    type="Country"
                    value={current.country_code || "GB"}
                    valueKey="code"
                    displayFormat="name"
                    onChange={(val) => set("country_code", val || "")}
                    className={inputClass}
                  />
                </div>
              </FieldRow>
            </div>
          </section>

          <section className={cardClass}>
            <SectionTitle icon="tabler:address-book" title="Contact" />
            <div className="space-y-3">
              <FieldRow label="Contact Person">
                <input type="text" value={current.contact_person || ""} onChange={(e) => set("contact_person", e.target.value)} className={inputClass} />
              </FieldRow>
              <FieldRow label="Job Title">
                <input type="text" value={current.job_title || ""} onChange={(e) => set("job_title", e.target.value)} className={inputClass} />
              </FieldRow>
              <FieldRow label="Mobile">
                <input type="tel" value={current.mobile || ""} onChange={(e) => set("mobile", e.target.value)} className={inputClass} />
              </FieldRow>
              <FieldRow label="Telephone">
                <input type="tel" value={current.telephone || ""} onChange={(e) => set("telephone", e.target.value)} className={inputClass} />
              </FieldRow>
              <FieldRow label="Fax">
                <input type="text" value={current.fax || ""} onChange={(e) => set("fax", e.target.value)} className={inputClass} />
              </FieldRow>
              <FieldRow label="Email">
                <input type="email" placeholder="e.g. myname@example.com" value={current.email || ""} onChange={(e) => set("email", e.target.value)} className={inputClass} />
              </FieldRow>
            </div>
          </section>
        </div>
      </form>
    );
  }

  /* ------------------------------ LIST ------------------------------ */
  return (
    <div className="space-y-4">
      <ListToolbar
        search={searchTerm}
        onSearch={setSearchTerm}
        placeholder="Search name, city or contact..."
        count={addresses.length}
        addLabel="Add Address"
        onAdd={() => openForm()}
      />

      {loading ? (
        <div className="h-40 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon="tabler:map-pin-off"
          text={
            addresses.length === 0
              ? 'No additional addresses yet. Click "Add Address" to add one.'
              : "No addresses match your search."
          }
        />
      ) : (
        <div className={tableWrapClass}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-sm">
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="px-4 py-2.5">Name</th>
                  <th className="px-3 py-2.5">Address</th>
                  <th className="px-3 py-2.5">Contact Person</th>
                  <th className="px-3 py-2.5">Telephone</th>
                  <th className="w-24 px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((addr) => (
                  <tr key={addr.id || addr.name} className={tableRowClass}>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">
                          <Icon icon="tabler:building" className="h-4 w-4" />
                        </span>
                        <span className="font-semibold text-black dark:text-slate-100">{addr.name}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">
                      {[addr.address_line1, addr.city, addr.postal_code].filter(Boolean).join(", ") || "—"}
                    </td>
                    <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">
                      {addr.contact_person || "—"}
                      {addr.job_title && <span className="block text-[11px] text-slate-500">{addr.job_title}</span>}
                    </td>
                    <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">{addr.telephone || addr.mobile || "—"}</td>
                    <td className="px-4 py-2.5">
                      <div className="flex justify-end gap-1">
                        <button type="button" onClick={() => openForm(addr)} className={iconButtonClass} title="Edit">
                          <Icon icon="tabler:pencil" className="h-4 w-4" />
                        </button>
                        <button type="button" onClick={() => setDeleteTarget(addr)} className={iconDangerButtonClass} title="Delete">
                          <Icon icon="tabler:trash" className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete address?"
        message={
          <>
            <strong>{deleteTarget?.name}</strong> will be removed. This cannot be undone.
          </>
        }
        busy={deleting}
        onConfirm={() => void confirmDelete()}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
