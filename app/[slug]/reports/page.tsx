// app/[slug]/reports/page.tsx

"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Star, FileText, Search } from "lucide-react";
import { ReportHero } from "@/app/components/reports/ReportTheme";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { usePermissions } from "@/lib/hooks/usePermissions";

// 1. Define strict TypeScript interfaces for our reports metadata
interface ReportItem {
  id: string;
  name: string;
}

interface ReportGroups {
  [category: string]: ReportItem[];
}

export default function ReportsPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const { ready: permissionsReady, can } = usePermissions();

  // 2. Client-side state handling search and bookmarks (favorites)
  const [searchQuery, setSearchQuery] = useState("");
  const [favorites, setFavorites] = useState<string[]>([]);
  const [favoritesLoading, setFavoritesLoading] = useState(true);

  // const [favorites, setFavorites] = useState<string[]>([
  //   "FIN_TRIAL_BALANCE",
  //   "FIN_VAT_REP",
  //   "FIN_PL_STMT",
  //   "FIN_BAL_SHEET",
  //   "FIN_CUST_LIST",
  //   "FIN_CRM_LIST",
  //   "FIN_FIG_GL",
  //   "FIN_HAULIER_ACCR",
  //   "SALES_UNPOSTED_SO",
  //   "SALES_POSTED_INV",
  //   "PUR_SUPP_ACT",
  //   "PUR_SUPP_AGEING",
  //   "PUR_SUPP_STMT",
  //   "PUR_UNPOSTED_PO",
  //   "PUR_POSTED_INV",
  // ]);

  useEffect(() => {
    const loadFavorites = async () => {
      try {
        setFavoritesLoading(true);
        const response = await fetch("/api/reports/favorites", {
          method: "GET",
          cache: "no-store",
        });
        if (!response.ok) {
          throw new Error("Failed to load favorite reports");
        }
        const result = await response.json();
        if (result.success && Array.isArray(result.data)) {
          setFavorites(
            result.data.map(
              (item: { report_code: string }) => item.report_code,
            ),
          );
        }
      } catch (error) {
        console.error("Failed to load favorite reports:", error);
      } finally {
        setFavoritesLoading(false);
      }
    };
    loadFavorites();
  }, []); /* * Add / remove favorite. */

  const toggleFavorite = async (reportId: string) => {
    const isFavorite = favorites.includes(reportId);
    // Optimistic UI update
    setFavorites((prev) =>
      isFavorite ? prev.filter((id) => id !== reportId) : [...prev, reportId],
    );
    try {
      const response = await fetch("/api/reports/favorites", {
        method: isFavorite ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reportCode: reportId }),
      });
      if (!response.ok) {
        throw new Error("Failed to update favorite");
      }
    } catch (error) {
      console.error("Failed to update favorite:", error);
      // Roll back optimistic update
      setFavorites((prev) =>
        isFavorite ? [...prev, reportId] : prev.filter((id) => id !== reportId),
      );
    }
  };

  // Toggle favorite status safely
  // const toggleFavorite = (id: string) => {
  //   setFavorites((prev) =>
  //     prev.includes(id) ? prev.filter((favId) => favId !== id) : [...prev, id],
  //   );
  // };

  // 3. Complete structural data registry matching your legacy application screenshots
  const reportData: ReportGroups = {
    Finance: [
      { id: "FIN_TRIAL_BALANCE", name: "Trial Balance Report" },
      //   { id: "FIN_TRIAL_DET", name: "Trial Balance - Detailed  - Summary" },
      { id: "FIN_VAT_REP", name: "VAT Report" },
      //   { id: "FIN_OSS_VAT", name: "One Stop VAT Report" },
      { id: "FIN_EC_SALES", name: "EC Sales List" },
      { id: "FIN_PL_STMT", name: "Profit and Loss Statement" },
      { id: "FIN_BAL_SHEET", name: "Balance Sheet" },
      { id: "FIN_SRCH_ENTRY", name: "Search Record by Entry No." },
      { id: "FIN_MARGIN_ANLYS", name: "Item(s) Sales Margin Analysis" },
      { id: "FIN_FIG_GL", name: "Figure By G.L" },
      { id: "FIN_HAULIER_ACCR", name: "Haulier Accruals Report" },
    ],
    "Purchases & Suppliers": [
      { id: "PUR_SUPP_AGEING", name: "Supplier Ageing Report" },
      { id: "PUR_UNPOSTED_PO", name: "Unposted Purchase Orders" },
      { id: "PUR_AVG_PAY_DAYS", name: "Supplier Average Payment Days" },
      { id: "PUR_GRNI", name: "Goods Received Not Invoiced" },
      {
        id: "PUR_POSTED_INV",
        name: "Posted Purchase Invoices and Debit Notes",
      },
      { id: "PUR_REMITTANCE", name: "Remittance Advice" },
      { id: "PUR_SUPP_ACT", name: "Supplier Activity Report" },
      { id: "PUR_SUPP_STMT", name: "Supplier Statement" },
      { id: "PUR_SUPP_REBATE", name: "Supplier Rebate" },
      { id: "PUR_CRED_AGEING", name: "Creditors Ageing Report" },
    ],
    "Sales & CRM": [
      { id: "SALES_COMM", name: "Salesperson Commission" },
      { id: "SALES_REBATE", name: "Customer Rebate" },
      { id: "SALES_FIG_CUST", name: "Sales Figures By Customer(s)" },
      { id: "SALES_FIG_SP", name: "Sales Figures By Salesperson(s)" },
      {
        id: "SALES_FIG_SEG",
        name: "Sales Figures By Buying Group, Segment & Territory",
      },
      { id: "SALES_AVG_PAY", name: "Customer Average Payment Days" },
      { id: "SALES_UNPOSTED_SO", name: "Unposted Sales Orders" },
      {
        id: "SALES_UNPOSTED_DET",
        name: "Unposted Customer Orders Detail - Breakdown by Items (G.L)",
      },
      { id: "SALES_POSTED_INV", name: "Posted Sales Invoice and Credit Note" },
      { id: "SALES_PAY_REF", name: "Payments and Refunds from Customers" },
      { id: "SALES_AGEING", name: "Customer Ageing Report" },
      { id: "SALES_TOP_CUST", name: "Top Customer Sales" },
      { id: "SALES_STMT", name: "Customer Statement" },
      { id: "SALES_SP_ACT", name: "Salesperson Activity Report" },
      { id: "SALES_DEPOT_ANLYS", name: "Customer Depot Sales Analysis" },
      { id: "SALES_NO_ORDERS", name: "Customer With No Orders" },
      { id: "SALES_FORECAST", name: "Sales Forecast" },
      { id: "SALES_PRICES", name: "Customer/Item Prices" },
      {
        id: "SALES_LOGIN_ACT",
        name: "Salesperson System Login Activity Report",
      },
      { id: "SALES_DIST_ANLYS", name: "Inland Distribution Analysis Report" },
      { id: "SALES_SRC_ORDER", name: "Source Of Sale Order(s)" },
      { id: "SALES_TICKETS", name: "Support Tickets" },
      
      { id: "FIN_CUST_LIST", name: "Customer Listing" },
      { id: "FIN_CRM_LIST", name: "CRM Listing" },
      { id: "FIN_CUST_ACT", name: "Customer Activity Report" },
    ],
    Inventory: [
      { id: "STOCK_AVAILABILITY", name: "Stock Availability Report" },// INV_AVAIL
      { id: "INV_SUMMARY", name: "Stock Summary Report" },
      { id: "INV_FIG_ITEM", name: "Sales Figures By Item(s)" },
      { id: "INV_PUR_SUPP", name: "Item Purchases By Supplier(s)" },
      {
        id: "INV_SEG_ANLYS",
        name: "Item Sales by Category/Brand/Segment & Territory",
      },
      { id: "INV_LIST", name: "Inventory List" },
      { id: "INV_RAW_MAT", name: "Raw Material Inventory" },
      { id: "INV_UNPOSTED_CUST", name: "Unposted Customer Orders By Item(s)" },
      { id: "INV_UNALLOCATED", name: "Unallocated Stock" },
      { id: "INV_COST_PRICE", name: "Inventory Cost & Sales Price List" },
      { id: "INV_STATS", name: "Inventory Statistics" },
      { id: "INV_MONTHLY", name: "Monthly Items Sales" },
    ],
    "Fixed Assets": [
      { id: "FA_DEPRECIATION", name: "Depreciation Schedule" },
      { id: "FA_MOVEMENT", name: "Asset Movement Report" },
      { id: "FA_DISPOSAL", name: "Asset Disposal Report" },
      { id: "FA_TRANSFER", name: "Asset Transfer Report" },
      { id: "FA_SUMMARY", name: "Asset Summary" },
      { id: "FA_REVALUATION", name: "Asset Revaluation Report" },
    ],
    "Human Resources": [
      { id: "HR_EMP_LIST", name: "Employee List" },
      { id: "HR_ABSENCE", name: "Employee Absence Report" },
      { id: "HR_BENEFITS", name: "Employee Benefits" },
    ],
  };

  // Fixed asset reports are only listed for people who may run them (Setup › Roles)
  if (!permissionsReady || !can("rpt_fixed_assets.view")) delete reportData["Fixed Assets"];

  // Rebate reports: Customer / Supplier Rebate Report → View (Setup › Roles)
  const hideReport = (group: string, id: string) => {
    if (reportData[group]) reportData[group] = reportData[group].filter((r) => r.id !== id);
  };
  if (!permissionsReady || !can("rpt_customer_rebate.view")) hideReport("Sales & CRM", "SALES_REBATE");
  if (!permissionsReady || !can("rpt_supplier_rebate.view")) hideReport("Purchases & Suppliers", "PUR_SUPP_REBATE");

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "Reports", href: `/${slug}/reports` },
          { label: "All Reports" },
        ]}
      />
      <ReportHero
        title="Reports"
        subtitle="Finance, sales, purchase and inventory reports. Star the ones you use most."
        icon="tabler:report-analytics"
        hideAllReports
        actions={
          <div className="relative w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search reports..."
              className="h-10 w-full rounded-xl border border-white/30 bg-white pl-9 pr-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:ring-2 focus:ring-emerald-300"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        }
      />

      {favorites.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-4 shadow-2xs dark:border-amber-900/60 dark:from-amber-950/20 dark:to-[#11161D]">
          {" "}
          <div className="mb-3 flex items-center gap-2">
            {" "}
            <Star className="h-4 w-4 fill-amber-400 text-amber-400" />{" "}
            <h2 className="text-sm font-bold text-slate-800">
              {" "}
              My Favorite Reports{" "}
            </h2>{" "}
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-700">
              {" "}
              {favorites.length}{" "}
            </span>{" "}
          </div>{" "}
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
            {" "}
            {Object.values(reportData)
              .flat()
              .filter((report) => favorites.includes(report.id))
              .map((report) => (
                <a
                  key={report.id}
                  href={`/${slug}/reports/${report.id.toLowerCase()}`}
                  className="group flex items-center gap-2 rounded-md border border-amber-100 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:border-amber-300 hover:text-emerald-700"
                >
                  {" "}
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />{" "}
                  <span className="truncate"> {report.name} </span>{" "}
                </a>
              ))}{" "}
          </div>{" "}
        </div>
      )}

      {/* Responsive Columns Layout Mapping (Balanced Grid System) */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-2 xl:grid-cols-2">
        {Object.entries(reportData).map(([category, items]) => {
          // Filter items within this category group contextually
          const filteredItems = items.filter((item) =>
            item.name.toLowerCase().includes(searchQuery.toLowerCase()),
          );

          // Completely skip rendering if user searched something outside this component block
          if (filteredItems.length === 0) return null;

          return (
            <div
              key={category}
              className="flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]"
            >
              {/* Category Header Bar (Emulating legacy dark forest green style) */}
              <div className="flex items-center justify-between bg-gradient-to-r from-emerald-900 via-emerald-800 to-emerald-700 px-4 py-3 text-sm font-semibold tracking-wide text-white">
                <span className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/15 ring-1 ring-white/20">
                    <FileText className="h-4 w-4" />
                  </span>
                  {category}
                </span>
                <span className="rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-semibold tabular-nums">
                  {filteredItems.length}
                </span>
              </div>

              {/* Rows List */}
              <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {filteredItems.map((report, index) => {
                  const isFav = favorites.includes(report.id);
                  return (
                    <div
                      key={report.id}
                      className={`group flex items-center justify-between px-4 py-2.5 transition-colors hover:bg-emerald-50/60 dark:hover:bg-emerald-950/20 ${
                        index % 2 === 1 ? "bg-slate-50/50 dark:bg-slate-900/30" : ""
                      }`}
                    >
                      <div className="flex items-center space-x-3">
                        {/* Bookmark / Star Indicator Trigger */}
                        <button
                          onClick={() => toggleFavorite(report.id)}
                          type="button"
                          className="text-slate-300 transition-transform hover:scale-110 focus:outline-none"
                        >
                          <Star
                            className={`h-4 w-4 transition-colors ${
                              isFav
                                ? "fill-amber-400 text-amber-400"
                                : "group-hover:text-slate-400"
                            }`}
                          />
                        </button>

                        {/* Interactive Execution Link */}
                        <a
                          href={`./reports/${report.id.toLowerCase()}`}
                          className="text-sm font-medium text-slate-700 hover:text-emerald-700 hover:underline dark:text-slate-300 dark:hover:text-emerald-400"
                        >
                          {report.name}
                        </a>
                      </div>

                      {/* Execution Icon action utility */}
                      <FileText className="h-4 w-4 text-emerald-600 opacity-0 transition-opacity group-hover:opacity-100" />
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
