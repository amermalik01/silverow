// app/components/setup/inventory/warehouses/tabs/LocationsTab.tsx

"use client";

import { WarehouseLocation } from "@/types/warehouse";
import { useState } from "react";
import LocationForm from "./LocationForm";
import { Button } from "@/components/ui/button";

type Props = {
  warehouseId: string;
  locations: WarehouseLocation[];
  setLocations: React.Dispatch<React.SetStateAction<WarehouseLocation[]>>;
  isReadOnly?: boolean;
};

export default function LocationsTab({
  warehouseId,
  locations,
  setLocations,
  isReadOnly = false,
}: Props) {
  const [showForm, setShowForm] = useState(false);
  const [selectedLocation, setSelectedLocation] =
    useState<WarehouseLocation | null>(null);
  const [search, setSearch] = useState("");

  const filtered = locations.filter((l) =>
    l.title.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="space-y-4">
      {/* Top Filter Bar */}
      <div className="flex justify-between items-center gap-4 px-4 py-3 rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]">
        <input
          type="text"
          placeholder="Search storage location..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="px-3.5 py-1.5 border border-slate-200 h-9 text-sm rounded-lg w-72 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950"
        />

        {!isReadOnly && (
          <Button
            onClick={() => {
              setShowForm(true);
              setSelectedLocation(null);
            }}
            variant="add_line"
            // className="bg-emerald-700 hover:bg-emerald-800 text-white font-medium text-sm px-4 py-1.5 rounded-md transition-colors"
          >
            + Add
          </Button>
        )}
      </div>

      {/* Dynamic Location Form */}
      {(showForm || selectedLocation) && (
        <LocationForm
          warehouseId={warehouseId}
          existing={selectedLocation || undefined}
          isReadOnly={isReadOnly}
          onClose={() => {
            setShowForm(false);
            setSelectedLocation(null);
          }}
          onSuccess={(loc) => {
            setLocations((prev) => {
              const filteredList = prev.filter((x) => x.id !== loc.id);
              return [...filteredList, loc];
            });
            setShowForm(false);
            setSelectedLocation(null);
          }}
        />
      )}

      {/* Storage Locations List Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]">
        <table className="w-full text-left text-xs table-fixed">
          <thead>
            <tr className="bg-emerald-800 text-emerald-50 font-semibold text-[11px] tracking-wide dark:bg-emerald-900">
              <th className="px-4 py-3">Storage Location</th>
              <th className="px-4 py-3">Start Date</th>
              <th className="px-4 py-3">Unit Of Measure</th>
              <th className="px-4 py-3">Cost Frequency</th>
              <th className="px-4 py-3">Currency</th>
              <th className="px-4 py-3">Cost</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {filtered.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-4 py-6 text-center text-slate-400 text-xs"
                >
                  No storage locations added yet.
                </td>
              </tr>
            ) : (
              filtered.map((loc) => (
                <tr
                  key={loc.id}
                  className="hover:bg-emerald-50/60 transition-colors dark:hover:bg-emerald-950/20"
                >
                  <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                    {loc.title}
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                    {loc.start_date || "—"}
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                    {loc.unit_of_measure || "Pcs"}
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                    {loc.cost_frequency || "Weekly"}
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                    {loc.currency || "GBP"}
                  </td>
                  <td className="px-4 py-3 text-slate-900 font-mono font-medium">
                    {loc.cost ?? "0.00"}
                  </td>
                  <td className="px-4 py-3 text-right font-medium text-xs">
                    <Button
                      onClick={() => {
                        setSelectedLocation(loc);
                        setShowForm(false);
                      }}
                      className="text-emerald-700 hover:text-emerald-900 hover:underline dark:text-emerald-400"
                    >
                      {isReadOnly ? "View" : "Edit"}
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
