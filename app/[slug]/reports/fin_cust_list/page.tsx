// app/[slug]/reports/fin_cust_list/page.tsx

"use client";

import React, { useState } from "react";
import { ReportHeader } from "@/app/components/reports/ReportHeader";
import {
  Loader2,
  Search,
  FileText,
  Printer,
  X,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import CustomerLookupModal, {
  CustomerLookupItem,
} from "@/app/components/shared/modals/CustomerLookupModal";
import { DatePicker } from "@/components/ui/date-picker";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { useLoader } from "@/app/context/LoaderContext";
import {
  ReportFilterTitle,
  reportFilterCardClass,
} from "@/app/components/reports/ReportTheme";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { useParams } from "next/navigation";

interface AddressPayload {
  id: string;
  label: string;
  address1: string;
  address2: string;
  city: string;
  state: string;
  country: string;
  postcode: string;
  isPrimary: boolean;
}

interface CustomerReportGroup {
  id: string;
  customerCode: string;
  name: string;
  status: string;
  addresses: AddressPayload[];
}

export default function LegacyCustomerListing() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [dateAsAt, setDateAsAt] = useState<Date | undefined>(new Date());
  const [selectedCustomers, setSelectedCustomers] = useState<
    CustomerLookupItem[]
  >([]);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const [isProcessing, setIsProcessing] = useState<"pdf" | "xlsx" | null>(null);

  // Legacy Checkbox Criteria Filters Configuration
  const [statusFilters, setStatusFilters] = useState({
    active: true,
    financeCharges: false,
    insuranceCharges: false,
  });

  const [displayFilters, setDisplayFilters] = useState({
    showAddresses: true,
    showOtherLocations: true,
  });

  const [records, setRecords] = useState<CustomerReportGroup[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [hasGenerated, setHasGenerated] = useState(false);
  const { show, hide } = useLoader();

  const handleGenerateReport = async () => {
    try {
      setIsLoading(true);
      setHasGenerated(true);
      const res = await fetch("/api/reports/customer-listing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dateAsAt,
          customerIds: selectedCustomers.map((c) => c.id),
          statusFilters,
          displayFilters,
          format: "json",
        }),
      });
      if (!res.ok) throw new Error("Failed to retrieve ledger arrays.");
      const data = await res.json();
      setRecords(data);
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  const handlePrintPDF = async () => {
    try {
      setIsPrinting(true);
      setIsProcessing("pdf");
      const res = await fetch("/api/reports/customer-listing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dateAsAt,
          customerIds: selectedCustomers.map((c) => c.id),
          statusFilters,
          displayFilters,
          format: "pdf",
        }),
      });
      if (!res.ok) throw new Error("PDF render failure.");
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      window.open(url, "_blank");
    } catch (err) {
      console.error(err);
    } finally {
      setIsPrinting(false);
      setIsProcessing(null);
    }
  };

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          // { label: "Reports", href: `/${slug}/reports` },
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Customer Listing" },
        ]}
      />
      <ReportHeader
        icon="tabler:users"
        title="Customer Listing"
        subtitle="Review global corporate registry lines, credit authorization policies, and physical primary contact records"
        onExportPdf={() => handlePrintPDF()}
        onExportExcel={() => console.log("no excel option")}
        isProcessing={isProcessing}
      />

      {/* Legacy Control Filter Panel Bar Wrapper */}
      <div className={reportFilterCardClass}>
        <ReportFilterTitle />

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-start">
          {/* Left Column: Dates & Lookups */}
          <div className="space-y-3">
            <div className="flex items-center space-x-2">
              <label className="text-xs font-bold w-24 text-slate-700 dark:text-slate-300">
                Date as at <span className="text-red-500">*</span>
              </label>
              {/* <input
                type="date"
                value={dateAsAt}
                onChange={(e) => setDateAsAt(e.target.value)}
                className="bg-white text-slate-900 px-2 py-1 text-xs rounded-lg focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 w-full max-w-[180px] border border-slate-300 dark:border-slate-700"
              /> */}

              <DatePicker
                value={dateAsAt}
                containerClassName="col-span-8"
                onChange={setDateAsAt}
                className="bg-white text-slate-900 px-2 py-1 text-xs rounded-lg focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 w-full max-w-[180px] border border-slate-300 dark:border-slate-700"
              />
            </div>

            <div className="flex items-center space-x-2">
              <label className="text-xs font-bold w-24 text-slate-700 dark:text-slate-300">
                Select Customer(s)
              </label>
              <div
                onClick={() => setIsModalOpen(true)}
                className="bg-white text-slate-700 px-3 py-1 text-xs rounded flex items-center justify-between cursor-pointer w-full max-w-[320px] min-h-[26px] border border-slate-300 dark:border-slate-700"
              >
                <span className="truncate max-w-[260px] italic">
                  {selectedCustomers.length === 0
                    ? "All Selected"
                    : selectedCustomers.map((c) => c.name).join("; ")}
                </span>
                <Search className="h-3 w-3 text-slate-400 flex-shrink-0" />
              </div>
            </div>
          </div>

          {/* Center Column: Status Checkbox Rules */}
          <div className="space-y-2 border-l border-white/10 pl-6 h-full flex flex-col justify-center">
            <span className="text-[10px] capitalize font-bold text-emerald-700 dark:text-emerald-400 tracking-wider block mb-1">
              Filter by
            </span>
            <div className="flex flex-wrap gap-4 items-center">
              <label className="flex items-center space-x-1.5 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={statusFilters.active}
                  onChange={(e) =>
                    setStatusFilters({
                      ...statusFilters,
                      active: e.target.checked,
                    })
                  }
                  className="rounded border-slate-300 accent-emerald-700 h-3.5 w-3.5"
                />
                <span>Active</span>
              </label>
              <label className="flex items-center space-x-1.5 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={statusFilters.financeCharges}
                  onChange={(e) =>
                    setStatusFilters({
                      ...statusFilters,
                      financeCharges: e.target.checked,
                    })
                  }
                  className="rounded border-slate-300 accent-emerald-700 h-3.5 w-3.5"
                />
                <span>Finance Charges</span>
              </label>
              <label className="flex items-center space-x-1.5 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={statusFilters.insuranceCharges}
                  onChange={(e) =>
                    setStatusFilters({
                      ...statusFilters,
                      insuranceCharges: e.target.checked,
                    })
                  }
                  className="rounded border-slate-300 accent-emerald-700 h-3.5 w-3.5"
                />
                <span>Insurance Charges</span>
              </label>
            </div>
          </div>

          {/* Right Column: Address Display Visibility Toggles */}
          <div className="space-y-2 border-l border-white/10 pl-6 h-full flex flex-col justify-center">
            <span className="text-[10px] capitalize font-bold text-emerald-700 dark:text-emerald-400 tracking-wider block mb-1">
              Display Configuration
            </span>
            <div className="flex flex-col space-y-1.5">
              <label className="flex items-center space-x-1.5 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={displayFilters.showAddresses}
                  onChange={(e) =>
                    setDisplayFilters({
                      ...displayFilters,
                      showAddresses: e.target.checked,
                    })
                  }
                  className="rounded border-slate-300 accent-emerald-700 h-3.5 w-3.5"
                />
                <span>Show Addresses</span>
              </label>
              <label className="flex items-center space-x-1.5 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={displayFilters.showOtherLocations}
                  onChange={(e) =>
                    setDisplayFilters({
                      ...displayFilters,
                      showOtherLocations: e.target.checked,
                    })
                  }
                  className="rounded border-slate-300 accent-emerald-700 h-3.5 w-3.5"
                />
                <span>Show Other Locations</span>
              </label>
            </div>
          </div>
        </div>

        {/* Filter Bar Action Footer Row Controls */}

        <div className="flex gap-2 justify-end pt-4">
          <Button
            onClick={handleGenerateReport}
            disabled={isLoading}
            variant="save"
          >
            <Search className="h-3.5 w-3.5" />{" "}
            {isLoading ? "Generating..." : "Generate Report"}
          </Button>
          <Button
            onClick={() => {
              setRecords([]);
              setSelectedCustomers([]);
              setHasGenerated(false);
            }}
            variant="cancel"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Clear Filter
          </Button>
        </div>
      </div>

      {/* Target Selected Filter Badges Panel */}
      {selectedCustomers.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-1.5 items-center bg-white p-2.5 rounded border border-slate-200">
          <span className="text-[10px] font-bold text-slate-400 capitalize tracking-wider mr-1">
            Targets:
          </span>
          {selectedCustomers.map((c) => (
            <div
              key={c.id}
              className="inline-flex items-center bg-slate-100 text-slate-800 text-[11px] px-2 py-0.5 rounded border font-mono"
            >
              <span>
                {c.customer_code} - {c.name}
              </span>
              <button
                onClick={() =>
                  setSelectedCustomers((prev) =>
                    prev.filter((x) => x.id !== c.id),
                  )
                }
                className="ml-1 text-slate-400 hover:text-red-500"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Report Canvas Print Document View Frame Area */}
      <div className="rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D] p-8 min-h-[500px]">
        {!hasGenerated ? (
          <div className="text-center py-20 text-slate-400 italic text-xs">
            Configure report parameters and click Generate Report to build the
            document preview matrix canvas.
          </div>
        ) : records.length === 0 ? (
          <div className="text-center py-20 text-slate-400 italic text-xs">
            No matching customer registry profiles correspond to the specified
            filter bounds.
          </div>
        ) : (
          <div className="max-w-3xl mx-auto space-y-8 font-sans text-xs text-slate-800">
            {/* Embedded Corporate Branding Header Component */}
            <div className="flex justify-between items-start border-b-2 border-slate-800 pb-4">
              <div>
                <h1 className="text-lg font-bold tracking-tight text-slate-900">
                  Customer Listing
                </h1>
                <p className="text-[11px] text-slate-500 font-mono mt-0.5">
                  As-of Target Evaluation Constraint:{" "}
                  {dateAsAt ? format(dateAsAt, "yyyy-MM-dd") : ""}
                </p>
              </div>
              <div className="text-right">
                <h2 className="text-xs font-bold capitalize tracking-wider text-slate-900">
                  Hygge Bikes Ltd
                </h2>
                <p className="text-[10px] text-slate-400">
                  System Report Ledger Node
                </p>
              </div>
            </div>

            {/* Rendered Document Loop Blocks */}
            <div className="divide-y divide-slate-200 space-y-6">
              {records.map((customer) => {
                const primaryAddress = customer.addresses.find(
                  (a) => a.isPrimary,
                );
                const supplementaryLocations = customer.addresses.filter(
                  (a) => !a.isPrimary,
                );

                return (
                  <div key={customer.id} className="pt-5 first:pt-0 space-y-3">
                    {/* Header Label Row Block */}
                    <div className="font-bold text-xs text-slate-900 font-mono">
                      ({customer.customerCode || "N/A"}) - {customer.name}
                    </div>

                    {/* Primary Registered Address Frame */}
                    {displayFilters.showAddresses && primaryAddress && (
                      <div className="pl-4 border-l-2 border-emerald-700 space-y-0.5 text-slate-600 font-mono leading-relaxed">
                        <div className="font-bold text-slate-700 text-[11px] font-sans mb-0.5">
                          1 - {primaryAddress.label}
                        </div>
                        <div>{primaryAddress.address1}</div>
                        {primaryAddress.address2 && (
                          <div>{primaryAddress.address2}</div>
                        )}
                        <div>
                          {primaryAddress.city}
                          {primaryAddress.postcode
                            ? `, ${primaryAddress.postcode}`
                            : ""}
                        </div>
                        {primaryAddress.country && (
                          <div>{primaryAddress.country}</div>
                        )}
                      </div>
                    )}

                    {/* Alternate Sub-Locations Address Map Matrix */}
                    {displayFilters.showOtherLocations &&
                      supplementaryLocations.length > 0 && (
                        <div className="pl-4 pt-1 grid grid-cols-1 sm:grid-cols-2 gap-4">
                          {supplementaryLocations.map((loc, idx) => (
                            <div
                              key={loc.id}
                              className="bg-slate-50 border border-slate-200 rounded p-2.5 space-y-0.5 font-mono text-[11px] text-slate-600"
                            >
                              <div className="font-bold text-slate-800 text-xs font-sans mb-1">
                                {idx + 2} - {loc.label}
                              </div>
                              <div>{loc.address1}</div>
                              {loc.address2 && <div>{loc.address2}</div>}
                              <div>
                                {loc.city}
                                {loc.postcode ? `, ${loc.postcode}` : ""}
                              </div>
                              {loc.country && <div>{loc.country}</div>}
                            </div>
                          ))}
                        </div>
                      )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Multi-Select Customer Scoping Lookup Modal Instance Integration */}
      <CustomerLookupModal
        open={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        multiple={true}
        onSelect={() => {}}
        onSelectMultiple={(customers) => setSelectedCustomers(customers)}
      />
    </div>
  );
}

