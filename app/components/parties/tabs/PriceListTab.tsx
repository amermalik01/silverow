// app/components/parties/tabs/PriceListTab.tsx


"use client";

import React, { useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import { format, isValid, parseISO } from "date-fns";
import { Button } from "@/components/ui/button";
import NumericTextInput from "@/components/ui/NumericTextInput";
import MasterDropdown from "@/app/components/common/MasterDropdown";
import { GeneralConfirmModal } from "@/app/components/shared/modals/GeneralConfirmModal";
import SalespersonLookupModal, {
  Employee,
} from "@/app/components/shared/modals/SalespersonLookupModal";
import ItemLookupModal, {
  ItemLookupRecord,
} from "@/app/components/shared/modals/ItemLookupModal";

export interface VolumeDiscountDraft {
  id?: string;
  min_order_qty: number;
  discount_type: "PERCENTAGE" | "FIXED_AMOUNT";
  discount_value: number;
  discounted_price: number;
}

export interface PriceListItemDraft {
  id?: string;
  item_id: string | number;
  item_code: string;
  name: string;
  category_name?: string;
  uom_id?: string | number;
  uom_name?: string;
  standard_price: number | string;
  offered_price: number | string;
  min_order_qty: number;
  max_order_qty: number;
  has_volume_discount: boolean;
  volume_discounts: VolumeDiscountDraft[];
  is_override_enabled?: boolean;
  is_active?: boolean;
}

export interface PriceListDraft {
  id?: string;
  party_id?: string | number;
  name: string;
  list_type: "SALES" | "PURCHASE";
  start_date: string;
  end_date: string;
  // currency_id: string | number;
  currency_id: string;
  currency_code?: string;
  offer_method: string;
  salesperson_id?: string | number;
  salesperson_name?: string;
  default_discount_pct?: number;
  /** 1 = enabled, 0 = disabled. */
  status?: number;
  items: PriceListItemDraft[];
}

export interface PriceHistoryRecord {
  id?: string;
  changed_at?: string;
  changed_by?: string;
  old_price?: number | string;
  new_price?: number | string;
  notes?: string;
}

type Props = {
  partyId?: string | number;
  partyType?: "customer" | "supplier" | "lead" | string;
  baseCurrencyId?: string;
  /** Code of the party currency (e.g. GBP), shown when a list has none loaded yet. */
  baseCurrencyCode?: string;
  priceLists: PriceListDraft[];
  setPriceLists: React.Dispatch<React.SetStateAction<PriceListDraft[]>>;
  isReadonly?: boolean;
  errors: Record<string, string>;
  onRequestEdit?: () => void;
  onSave?: () => void;
  onImportExport?: (mode: "import" | "export") => void;
  /** Role permissions: Import needs Edit, Export needs Export. */
  canImport?: boolean;
  canExport?: boolean;
};

/** A party can have at most this many price lists. */
const MAX_PRICE_LISTS = 10;

function parseStoredDate(value?: string): Date | undefined {
  if (!value) return undefined;
  const parsed = parseISO(value);
  return isValid(parsed) ? parsed : undefined;
}

function formatMoney(val: number | string | undefined): string {
  const num = Number(val);
  if (!Number.isFinite(num)) return "0.00";
  return num.toLocaleString("en-GB", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function getListStatus(list: PriceListDraft): {
  label: "Active" | "Scheduled" | "Expired" | "Disabled";
  badgeClass: string;
} {
  if (list.status === 0) {
    return {
      label: "Disabled",
      badgeClass:
        "bg-red-50 text-red-700 border-red-200/80 dark:bg-red-950/50 dark:text-red-400 dark:border-red-900/60",
    };
  }
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const start = parseStoredDate(list.start_date);
  const end = parseStoredDate(list.end_date);

  if (end && end < now) {
    return {
      label: "Expired",
      badgeClass:
        "bg-slate-100 text-black border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
    };
  }
  if (start && start > now) {
    return {
      label: "Scheduled",
      badgeClass:
        "bg-sky-50 text-sky-700 border-sky-200/80 dark:bg-sky-950/60 dark:text-sky-400 dark:border-sky-800/60",
    };
  }
  return {
    label: "Active",
    badgeClass:
      "bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-400 dark:border-emerald-800/60",
  };
}

export default function PriceListTab({
  partyId,
  partyType,
  baseCurrencyId,
  baseCurrencyCode,
  priceLists,
  setPriceLists,
  isReadonly = false,
  errors,
  onRequestEdit,
  onSave,
  onImportExport,
  canImport = true,
  canExport = true,
}: Props) {
  const [selectedListIdx, setSelectedListIdx] = useState<number>(0);
  const [activeItemIdx, setActiveItemIdx] = useState<number | null>(null);
  /* Terms are always shown (no hide/show toggle). */
  const showHeaderSettings = true;
  const [deleteListIdx, setDeleteListIdx] = useState<number | null>(null);

  // Table search, filter, sort & selection state
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [overrideFilter, setOverrideFilter] = useState<
    "all" | "overridden" | "standard" | "tiered"
  >("all");
  const [sortBy, setSortBy] = useState<"name_asc" | "name_desc" | "price_desc">(
    "name_asc",
  );
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([]);
  const [importExportOpen, setImportExportOpen] = useState<boolean>(false);

  // History Modal States
  const [historyModalItem, setHistoryModalItem] = useState<{
    priceListItemId: string;
    itemName: string;
  } | null>(null);
  const [historyLogs, setHistoryLogs] = useState<PriceHistoryRecord[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  // Lookup Modal States
  const [isItemModalOpen, setIsItemModalOpen] = useState(false);
  const [isSalespersonModalOpen, setIsSalespersonModalOpen] = useState(false);

  const activeList = priceLists[selectedListIdx] || null;
  const enforcedListType: "SALES" | "PURCHASE" =
    partyType === "supplier" ? "PURCHASE" : "SALES";

  const startDate = parseStoredDate(activeList?.start_date);
  const endDate = parseStoredDate(activeList?.end_date);

  const addPriceList = () => {
    if (priceLists.length >= MAX_PRICE_LISTS) return;
    onRequestEdit?.();
    const today = new Date();
    const newList: PriceListDraft = {
      party_id: partyId,
      name:
        partyType === "supplier"
          ? "Supplier Purchase Price List"
          : "Customer Sales Price List",
      list_type: enforcedListType,
      start_date: format(today, "yyyy-MM-dd"),
      end_date: format(
        new Date(today.getFullYear() + 1, today.getMonth(), today.getDate()),
        "yyyy-MM-dd",
      ),
      currency_id: baseCurrencyId || "",
      currency_code: baseCurrencyCode,
      offer_method: "Phone",
      status: 1,
      items: [],
    };
    setPriceLists((prev) => {
      const next = [...prev, newList];
      setSelectedListIdx(next.length - 1);
      return next;
    });
    setActiveItemIdx(null);
  };

  /* Remove a whole price list from the form. It is deleted from the database
     when the party is saved (the save syncs lists by id). */
  const deletePriceList = (listIdx: number) => {
    onRequestEdit?.();
    setPriceLists((current) => current.filter((_, idx) => idx !== listIdx));
    setSelectedListIdx((current) =>
      Math.max(0, current >= listIdx ? current - 1 : current),
    );
    setActiveItemIdx(null);
    setDeleteListIdx(null);
  };

  const toggleListEnabled = () => {
    if (!activeList) return;
    updateActiveListHeader("status", activeList.status === 0 ? 1 : 0);
  };

  const canChangeLists = !isReadonly || Boolean(onRequestEdit);
  const activeCurrencyCode =
    activeList?.currency_code ||
    (activeList?.currency_id && activeList.currency_id === baseCurrencyId
      ? baseCurrencyCode
      : undefined) ||
    baseCurrencyCode ||
    "—";

  const updateActiveListHeader = (
    key: keyof PriceListDraft,
    val: string | boolean | number,
  ) => {
    onRequestEdit?.();
    setPriceLists((current) =>
      current.map((list, idx) =>
        idx === selectedListIdx ? { ...list, [key]: val } : list,
      ),
    );
  };

  const updateSelectedList = (
    updater: (list: PriceListDraft) => PriceListDraft,
  ) => {
    setPriceLists((current) =>
      current.map((list, idx) =>
        idx === selectedListIdx ? updater(list) : list,
      ),
    );
  };

  const handleAssignPersonSelect = (emp: Employee) => {
    updateActiveListHeader("salesperson_id", emp.id);
    updateActiveListHeader(
      "salesperson_name",
      `${emp.employee_code}-${emp.display_name}`,
    );
    setIsSalespersonModalOpen(false);
  };

  const calculateDiscountedPrice = (
    basePrice: number | string,
    discountType: "PERCENTAGE" | "FIXED_AMOUNT",
    discountValue: number | string,
  ): number => {
    const price = Number(basePrice);
    const discount = Number(discountValue);

    if (
      !Number.isFinite(price) ||
      !Number.isFinite(discount) ||
      price < 0 ||
      discount < 0
    ) {
      return 0;
    }

    const discountedPrice =
      discountType === "PERCENTAGE"
        ? price - (price * discount) / 100
        : price - discount;

    return Math.round(Math.max(0, discountedPrice) * 100) / 100;
  };

  const getEffectiveDiscountPct = (item: PriceListItemDraft): number => {
    const std = Number(item.standard_price);
    const offered = Number(item.offered_price);
    if (Number.isFinite(std) && std > 0 && Number.isFinite(offered)) {
      const pct = ((std - offered) / std) * 100;
      if (pct > 0) return Math.round(pct * 10) / 10;
    }
    return activeList?.default_discount_pct ?? 0;
  };

  const handleMultipleItemSelect = async (items: ItemLookupRecord[]) => {
    if (!items.length || !activeList) {
      setIsItemModalOpen(false);
      return;
    }

    onRequestEdit?.();
    const newItems: PriceListItemDraft[] = items.map((item) => {
      const stdPrice = Number(
        item.standard_sales_price || item.standard_cost || 0,
      );
      return {
        item_id: item.id,
        item_code: item.item_code || "",
        name: item.name || "",
        category_name: "",
        uom_id: item.base_uom_id || "",
        uom_name: item.base_uom_name || "",
        standard_price: stdPrice.toFixed(2),
        offered_price: stdPrice.toFixed(2),
        min_order_qty: 1,
        max_order_qty: 100,
        has_volume_discount: false,
        volume_discounts: [],
        is_override_enabled: true,
        is_active: true,
      };
    });

    updateSelectedList((list) => ({
      ...list,
      items: [...list.items, ...newItems],
    }));
    setIsItemModalOpen(false);
  };

  const updateItemRow = (
    itemIdx: number,
    key: keyof PriceListItemDraft,
    val: unknown,
  ) => {
    onRequestEdit?.();

    updateSelectedList((list) => ({
      ...list,
      items: list.items.map((item, idx) => {
        if (idx !== itemIdx) return item;

        const updatedItem = { ...item, [key]: val };

        if (key === "offered_price") {
          updatedItem.volume_discounts = item.volume_discounts.map((tier) => ({
            ...tier,
            discounted_price: calculateDiscountedPrice(
              val as number | string,
              tier.discount_type,
              tier.discount_value,
            ),
          }));
        }

        return updatedItem;
      }),
    }));
  };

  const removeItemRow = (itemIdx: number) => {
    onRequestEdit?.();
    if (!activeList) return;
    const updatedItems = activeList.items.filter((_, idx) => idx !== itemIdx);
    updateSelectedList((list) => ({ ...list, items: updatedItems }));
    if (activeItemIdx === itemIdx) setActiveItemIdx(null);
  };

  const fetchHistory = async (priceListItemId: string, itemName: string) => {
    if (!priceListItemId) return;

    setHistoryModalItem({ priceListItemId, itemName });
    setHistoryLogs([]);
    setIsLoadingHistory(true);

    try {
      const res = await fetch(
        `/api/inventory/items/price-history/${priceListItemId}`,
      );

      if (!res.ok) {
        throw new Error("Failed to load price history");
      }

      const data = await res.json();
      setHistoryLogs(data.history || []);
    } catch (err) {
      console.error("Failed to load price history", err);
      setHistoryLogs([]);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  const addVolumeDiscountRow = (itemIdx: number) => {
    onRequestEdit?.();
    if (!activeList) return;
    const updatedItems = activeList.items.map((item, idx) => {
      if (idx === itemIdx) {
        const newTier: VolumeDiscountDraft = {
          min_order_qty: 5,
          discount_type: "PERCENTAGE",
          discount_value: 5,
          discounted_price: calculateDiscountedPrice(
            item.offered_price,
            "PERCENTAGE",
            5,
          ),
        };
        return {
          ...item,
          has_volume_discount: true,
          volume_discounts: [...item.volume_discounts, newTier],
        };
      }
      return item;
    });

    updateSelectedList((list) => ({ ...list, items: updatedItems }));
  };

  const updateVolumeDiscountRow = (
    itemIdx: number,
    tierIdx: number,
    key: keyof VolumeDiscountDraft,
    val: unknown,
  ) => {
    onRequestEdit?.();
    if (!activeList) return;

    const updatedItems = activeList.items.map((item, idx) => {
      if (idx !== itemIdx) return item;

      const updatedTiers = item.volume_discounts.map((tier, tIdx) => {
        if (tIdx !== tierIdx) return tier;
        const updatedTier = { ...tier, [key]: val };
        if (key === "discount_type" || key === "discount_value") {
          updatedTier.discounted_price = calculateDiscountedPrice(
            item.offered_price,
            updatedTier.discount_type,
            updatedTier.discount_value,
          );
        }
        return updatedTier;
      });

      return { ...item, volume_discounts: updatedTiers };
    });

    updateSelectedList((list) => ({ ...list, items: updatedItems }));
  };

  const removeVolumeDiscountRow = (itemIdx: number, tierIdx: number) => {
    onRequestEdit?.();
    if (!activeList) return;
    const updatedItems = activeList.items.map((item, idx) => {
      if (idx === itemIdx) {
        const updatedTiers = item.volume_discounts.filter(
          (_, tIdx) => tIdx !== tierIdx,
        );
        return {
          ...item,
          volume_discounts: updatedTiers,
          has_volume_discount: updatedTiers.length > 0,
        };
      }
      return item;
    });

    updateSelectedList((list) => ({ ...list, items: updatedItems }));
  };

  const getInputClass = (errorKey: string, disabled: boolean = isReadonly) => {
    const baseClasses =
      "w-full border px-2.5 py-1.5 rounded-lg text-sm outline-none transition-colors duration-150";

    if (disabled) {
      return `${baseClasses} bg-slate-100/80 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800 text-black dark:text-slate-300 cursor-not-allowed select-none`;
    }

    const stateClasses = errors[errorKey]
      ? "border-red-500 bg-red-50/20 text-black dark:text-white focus:border-red-500 focus:ring-1 focus:ring-red-500"
      : "border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-black dark:text-slate-100 focus:border-emerald-600 dark:focus:border-emerald-500 focus:ring-1 focus:ring-emerald-600 dark:focus:ring-emerald-500";

    return `${baseClasses} ${stateClasses}`;
  };

  const filteredItems = useMemo(() => {
    if (!activeList) return [];
    const q = searchQuery.trim().toLowerCase();

    const matched = activeList.items
      .map((item, originalIndex) => ({ item, originalIndex }))
      .filter(({ item }) => {
        /* Special price is always on; "overridden" = differs from standard. */
        const hasOverride =
          Number(item.offered_price) !== Number(item.standard_price);
        if (overrideFilter === "overridden" && !hasOverride) return false;
        if (overrideFilter === "standard" && hasOverride) return false;
        if (
          overrideFilter === "tiered" &&
          (!item.has_volume_discount || item.volume_discounts.length === 0)
        ) {
          return false;
        }
        if (!q) return true;
        return (
          (item.name || "").toLowerCase().includes(q) ||
          (item.item_code || "").toLowerCase().includes(q) ||
          (item.category_name || "").toLowerCase().includes(q)
        );
      });

    return [...matched].sort((a, b) => {
      if (sortBy === "name_desc") {
        return (b.item.name || "").localeCompare(a.item.name || "");
      }
      if (sortBy === "price_desc") {
        return (
          Number(b.item.standard_price || 0) -
          Number(a.item.standard_price || 0)
        );
      }
      return (a.item.name || "").localeCompare(b.item.name || "");
    });
  }, [activeList, searchQuery, overrideFilter, sortBy]);

  const defaultDiscountDisplay = useMemo(() => {
    if (!activeList) return "0%";
    if (typeof activeList.default_discount_pct === "number") {
      return `${activeList.default_discount_pct}%`;
    }
    const firstWithDiscount = activeList.items.find(
      (i) => getEffectiveDiscountPct(i) > 0,
    );
    if (firstWithDiscount) {
      return `${getEffectiveDiscountPct(firstWithDiscount)}%`;
    }
    return "0%";
  }, [activeList]);

  const quantityDiscountSourceItem = useMemo(() => {
    if (!activeList) return null;
    if (activeItemIdx !== null && activeList.items[activeItemIdx]) {
      return activeList.items[activeItemIdx];
    }
    return (
      activeList.items.find(
        (i) => i.has_volume_discount && i.volume_discounts.length > 0,
      ) || null
    );
  }, [activeList, activeItemIdx]);

  const cardClass =
    "rounded-xl border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#11161D] shadow-2xs transition-colors";

  const toggleRowSelection = (key: string) => {
    setSelectedRowKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  return (
    <div className="space-y-4">
      {/* Top Price List Selector Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 dark:border-slate-800 pb-2.5">
        {/* Lists are switched with the "Assigned Price List" dropdown below */}
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Price lists{" "}
          <span
            className={`ml-1 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
              priceLists.length >= MAX_PRICE_LISTS
                ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                : "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400"
            }`}
          >
            {priceLists.length}/{MAX_PRICE_LISTS}
          </span>
        </p>

        <Button
          type="button"
          onClick={addPriceList}
          variant="add_line"
          disabled={priceLists.length >= MAX_PRICE_LISTS}
          title={
            priceLists.length >= MAX_PRICE_LISTS
              ? `A party can have up to ${MAX_PRICE_LISTS} price lists. Delete one to add another.`
              : "Add a price list"
          }
          className="rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-sm font-semibold px-3 py-1.5 inline-flex items-center gap-1.5"
        >
          <Icon icon="tabler:plus" className="text-base" />
          <span>Add Price List</span>
        </Button>
      </div>

      {priceLists.length === 0 || !activeList ? (
        <div className="p-8 text-center text-sm border border-dashed rounded-xl border-slate-300 dark:border-slate-800 bg-white/50 dark:bg-[#11161D]/50 text-slate-400">
          No price lists assigned to this profile.
        </div>
      ) : (
        <div className="space-y-4">
          {/* TOP 3-CARD OVERVIEW STRIP */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            {/* 1. Assigned Price List Card */}
            <section
              className={`${cardClass} lg:col-span-5 p-4 flex flex-col justify-between gap-3`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-black dark:text-slate-100">
                  <Icon
                    icon="tabler:tag"
                    className="text-emerald-800 text-xl"
                  />
                  <span>
                    {partyType === "supplier"
                      ? "Supplier Price List"
                      : "Customer Price List"}
                  </span>
                </div>

                {(
                  <div className="flex items-center gap-2">
                    {/* Enable / disable */}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={activeList.status !== 0}
                      onClick={toggleListEnabled}
                      disabled={!canChangeLists}
                      title={
                        activeList.status === 0
                          ? "Enable this price list"
                          : "Disable this price list"
                      }
                      className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-50 dark:text-slate-300"
                    >
                      <span
                        className={`relative inline-flex h-4.5 w-8 items-center rounded-full transition-colors ${
                          activeList.status === 0
                            ? "bg-slate-300 dark:bg-slate-700"
                            : "bg-emerald-600"
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                            activeList.status === 0
                              ? "translate-x-0.5"
                              : "translate-x-4"
                          }`}
                        />
                      </span>
                      {activeList.status === 0 ? "Disabled" : "Enabled"}
                    </button>

                    {/* Delete list */}
                    <button
                      type="button"
                      onClick={() => setDeleteListIdx(selectedListIdx)}
                      disabled={isReadonly || !canChangeLists}
                      title={
                        isReadonly
                          ? "Switch to edit mode to delete this price list"
                          : "Delete this price list"
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-600 hover:bg-red-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400 dark:disabled:border-slate-700 dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
                    >
                      <Icon icon="tabler:trash" className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] text-black dark:text-slate-400 mb-1.5">
                  Assigned Price List
                </label>
                <div className="flex items-center gap-2.5">
                  <select
                    aria-label="Assigned Price List"
                    value={selectedListIdx}
                    onChange={(e) => {
                      setSelectedListIdx(Number(e.target.value));
                      setActiveItemIdx(null);
                    }}
                    className="flex-1 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-semibold text-black dark:text-slate-100 rounded-lg px-3 py-2 outline-none focus:border-emerald-600 dark:focus:border-emerald-500"
                  >
                    {priceLists.map((list, idx) => (
                      <option key={list.id || idx} value={idx}>
                        {list.name || `Price List ${idx + 1}`}
                        {list.status === 0 ? " (Disabled)" : ""}
                      </option>
                    ))}
                  </select>

                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border shrink-0 ${
                      getListStatus(activeList).badgeClass
                    }`}
                  >
                    {getListStatus(activeList).label}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px] text-black dark:text-slate-400">
                <span>
                  Currency:{" "}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {activeCurrencyCode}
                  </strong>
                </span>
                <span>|</span>
                <span>
                  {activeList.start_date || "—"} → {activeList.end_date || "—"}
                </span>
              </div>
            </section>

            {/* 2. Default Discount Card */}
            <section
              className={`${cardClass} lg:col-span-3 p-4 flex flex-col justify-center gap-2`}
            >
              <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/60 flex items-center justify-center text-emerald-700 dark:text-emerald-400 font-bold text-sm">
                %
              </div>
              <p className="text-sm font-medium text-black dark:text-slate-400">
                Default Discount
              </p>
              <p className="text-2xl font-bold text-black dark:text-slate-100 tabular-nums">
                {defaultDiscountDisplay}
              </p>
            </section>

            {/* 3. Quantity Discount (Additional) Card */}
            <section
              className={`${cardClass} lg:col-span-4 p-4 flex flex-col justify-between`}
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-black dark:text-slate-100 mb-2">
                <Icon
                  icon="tabler:stack-2"
                  className="text-emerald-800 text-3xl"
                />
                <span>Quantity Discount (Additional)</span>
              </div>

              {quantityDiscountSourceItem &&
              quantityDiscountSourceItem.volume_discounts.length > 0 ? (
                <div className="space-y-1.5 text-sm">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-black dark:text-slate-400 pb-1 border-b border-slate-100 dark:border-slate-800">
                    <span>Order Quantity</span>
                    <span>Additional Discount</span>
                  </div>
                  {quantityDiscountSourceItem.volume_discounts
                    .slice(0, 3)
                    .map((tier, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between tabular-nums"
                      >
                        <span className="text-slate-700 dark:text-slate-300">
                          {tier.min_order_qty}+ units
                        </span>
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">
                          {tier.discount_type === "PERCENTAGE"
                            ? `+${tier.discount_value}%`
                            : `-${formatMoney(tier.discount_value)}`}
                        </span>
                      </div>
                    ))}
                </div>
              ) : (
                <div className="space-y-1.5 text-sm">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-black dark:text-slate-400 pb-1 border-b border-slate-100 dark:border-slate-800">
                    <span>Order Quantity</span>
                    <span>Additional Discount</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-black dark:text-slate-400">
                      Standard Tier
                    </span>
                    <span className="text-black dark:text-slate-400">
                      — (Standard price)
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 pt-1">
                    Select &ldquo;Tiers&rdquo; on any item row to configure
                    volume breaks.
                  </p>
                </div>
              )}
            </section>
          </div>

          {activeList.status === 0 && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
              <Icon icon="tabler:circle-off" className="h-4.5 w-4.5 shrink-0" />
              This price list is disabled. Its prices are not used and it is
              skipped in date-overlap checks until you enable it again.
            </div>
          )}

          {/* PRICE LIST HEADER TERMS (always shown) */}
          {showHeaderSettings && (
            <div className={`${cardClass} p-4`}>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-3">
                  <div className="grid grid-cols-12 gap-x-3 gap-y-1 items-center max-w-[520px]">
                    <label className="col-span-4 text-sm font-medium text-black dark:text-slate-400">
                      Name <span className="text-red-500">*</span>
                    </label>
                    <div className="col-span-8">
                      <input
                        type="text"
                        value={activeList.name}
                        disabled={isReadonly}
                        onChange={(e) =>
                          updateActiveListHeader("name", e.target.value)
                        }
                        className={getInputClass(
                          `priceLists.${selectedListIdx}.name`,
                        )}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-12 gap-x-3 gap-y-1 items-center max-w-[520px]">
                    <label className="col-span-4 text-sm font-medium text-black dark:text-slate-400">
                      {partyType === "customer"
                        ? "Salesperson"
                        : partyType === "supplier"
                          ? "Purchaser"
                          : "Assign Person"}
                    </label>
                    <div className="col-span-8 flex gap-1.5">
                      <input
                        type="text"
                        readOnly
                        value={
                          activeList.salesperson_name || "Select Person..."
                        }
                        className={getInputClass(
                          `priceLists.${selectedListIdx}.salesperson_id`,
                        )}
                      />
                      {!isReadonly && (
                        <button
                          type="button"
                          onClick={() => setIsSalespersonModalOpen(true)}
                          className="px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                        >
                          <Icon
                            icon="tabler:external-link"
                            className="w-4 h-4"
                          />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-12 gap-x-3 gap-y-1 items-center max-w-[520px]">
                    <label className="col-span-4 text-sm font-medium text-black dark:text-slate-400">
                      Offer Method
                    </label>
                    <div className="col-span-8">
                      <select
                        value={activeList.offer_method}
                        disabled={isReadonly}
                        onChange={(e) =>
                          updateActiveListHeader("offer_method", e.target.value)
                        }
                        className={getInputClass(
                          `priceLists.${selectedListIdx}.offer_method`,
                        )}
                      >
                        <option value="Phone">Phone</option>
                        <option value="Email">Email</option>
                        <option value="Meeting">Meeting</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="grid grid-cols-12 gap-x-3 gap-y-1 items-center max-w-[520px]">
                    <label className="col-span-4 text-sm font-medium text-black dark:text-slate-400">
                      Start Date <span className="text-red-500">*</span>
                    </label>
                    <div className="col-span-8">
                      <input
                        type="date"
                        value={activeList.start_date || ""}
                        disabled={isReadonly}
                        max={activeList.end_date || undefined}
                        onChange={(e) =>
                          updateActiveListHeader("start_date", e.target.value)
                        }
                        className={`${getInputClass(
                          `priceLists.${selectedListIdx}.start_date`,
                        )} tabular-nums`}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-12 gap-x-3 gap-y-1 items-center max-w-[520px]">
                    <label className="col-span-4 text-sm font-medium text-black dark:text-slate-400">
                      End Date <span className="text-red-500">*</span>
                    </label>
                    <div className="col-span-8">
                      <input
                        type="date"
                        value={activeList.end_date || ""}
                        disabled={isReadonly}
                        min={activeList.start_date || undefined}
                        onChange={(e) =>
                          updateActiveListHeader("end_date", e.target.value)
                        }
                        className={`${getInputClass(
                          `priceLists.${selectedListIdx}.end_date`,
                        )} tabular-nums`}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-12 gap-x-3 gap-y-1 items-center max-w-[520px]">
                    <label className="col-span-4 text-sm font-medium text-black dark:text-slate-400">
                      Currency <span className="text-red-500">*</span>
                    </label>
                    <div className="col-span-8">
                      <MasterDropdown
                        type="Currency"
                        value={activeList.currency_id || baseCurrencyId}
                        displayFormat="name"
                        valueKey="id"
                        onChange={(val) =>
                          updateActiveListHeader("currency_id", val ?? "")
                        }
                        className="w-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 rounded-lg text-sm"
                        disabled={true}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* SPECIAL PRICES TABLE CARD */}
          <section className={`${cardClass} overflow-hidden`}>
            {/* Toolbar */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-4 border-b border-slate-200/80 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-2">
                  <Icon
                    icon="tabler:discount-2"
                    className="text-emerald-800 text-3xl"
                  />
                  <h4 className="text-sm font-semibold text-black dark:text-slate-100">
                    Special Prices
                  </h4>
                </div>
                <p className="text-[11px] text-black dark:text-slate-400 mt-0.5">
                  Customer-specific prices or discounts (override standard
                  discount)
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 sm:w-48">
                  <Icon
                    icon="tabler:search"
                    className="w-3.5 h-3.5 text-emerald-800 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search product..."
                    className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-black dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-emerald-600 dark:focus:border-emerald-500"
                  />
                </div>

                <select
                  aria-label="Filter items"
                  value={overrideFilter}
                  onChange={(e) =>
                    setOverrideFilter(
                      e.target.value as
                        | "all"
                        | "overridden"
                        | "standard"
                        | "tiered",
                    )
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-medium text-slate-700 dark:text-slate-200 outline-none focus:border-emerald-600"
                >
                  <option value="all">Filter</option>
                  <option value="overridden">Special Price Only</option>
                  <option value="standard">Standard Price</option>
                  <option value="tiered">Volume Discount</option>
                </select>

                {(canImport || canExport) && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setImportExportOpen((prev) => !prev)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-sm font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
                  >
                    <Icon icon="tabler:upload" className="w-3.5 h-3.5" />
                    <span>Import / Export</span>
                    <Icon icon="tabler:chevron-down" className="w-3.5 h-3.5" />
                  </button>

                  {importExportOpen && (
                    <div className="absolute right-0 top-9 z-20 w-36 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161D] shadow-lg py-1 text-sm">
                      {canImport && (
                      <button
                        type="button"
                        onClick={() => {
                          setImportExportOpen(false);
                          onImportExport?.("import");
                        }}
                        className="w-full px-3 py-1.5 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70"
                      >
                        Import Prices
                      </button>
                      )}
                      {canExport && (
                      <button
                        type="button"
                        onClick={() => {
                          setImportExportOpen(false);
                          onImportExport?.("export");
                        }}
                        className="w-full px-3 py-1.5 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70"
                      >
                        Export CSV / Excel
                      </button>
                      )}
                    </div>
                  )}
                </div>
                )}

                {!isReadonly && (
                  <Button
                    type="button"
                    onClick={() => setIsItemModalOpen(true)}
                    variant="add_line"
                    className="rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-sm font-semibold px-3 py-1.5 inline-flex items-center gap-1.5"
                  >
                    <Icon icon="tabler:plus" className="text-base" />
                    <span>Add Product</span>
                  </Button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200/80 dark:border-slate-800 text-[11px] font-semibold text-black dark:text-slate-400 bg-slate-50/60 dark:bg-slate-900/40">
                    <th className="py-2.5 pl-4 pr-2 w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all products"
                        checked={
                          filteredItems.length > 0 &&
                          selectedRowKeys.length === filteredItems.length
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedRowKeys(
                              filteredItems.map(({ item, originalIndex }) =>
                                String(item.id ?? originalIndex),
                              ),
                            );
                          } else {
                            setSelectedRowKeys([]);
                          }
                        }}
                        className="rounded border-slate-300 dark:border-slate-700"
                      />
                    </th>
                    <th className="py-2.5 px-3">
                      <button
                        type="button"
                        onClick={() =>
                          setSortBy((prev) =>
                            prev === "name_asc"
                              ? "name_desc"
                              : prev === "name_desc"
                                ? "price_desc"
                                : "name_asc",
                          )
                        }
                        className="inline-flex items-center gap-1 hover:text-slate-800 dark:hover:text-slate-200"
                      >
                        <span>Product</span>
                        <Icon icon="tabler:selector" className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3">SKU</th>
                    <th className="py-2.5 px-3 text-right">List Price</th>
                    <th className="py-2.5 px-3 text-center">Discount</th>
                    <th className="py-2.5 px-3 text-right">Customer Price</th>
                    <th className="py-2.5 px-3 bg-emerald-50/40 dark:bg-emerald-950/20">
                      Special Price
                    </th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {filteredItems.length === 0 ? (
                    <tr>
                      <td
                        colSpan={9}
                        className="p-8 text-center text-slate-400 italic"
                      >
                        {activeList.items.length === 0
                          ? 'No items added to this price list yet. Click "+ Add Product" to select items via lookup.'
                          : "No products match your search or filter."}
                      </td>
                    </tr>
                  ) : (
                    filteredItems.map(({ item, originalIndex: itemIdx }) => {
                      const rowKey = String(item.id ?? itemIdx);
                      const discountPct = getEffectiveDiscountPct(item);

                      return (
                        <tr
                          key={rowKey}
                          onClick={() => setActiveItemIdx(itemIdx)}
                          className={`cursor-pointer transition-colors ${
                            activeItemIdx === itemIdx
                              ? "bg-emerald-50/35 dark:bg-emerald-950/20"
                              : "hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                          }`}
                        >
                          <td
                            className="py-3 pl-4 pr-2"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              checked={selectedRowKeys.includes(rowKey)}
                              onChange={() => toggleRowSelection(rowKey)}
                              className="rounded border-slate-300 dark:border-slate-700"
                            />
                          </td>

                          {/* Product */}
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 flex items-center justify-center text-black dark:text-slate-300 shrink-0">
                                <Icon icon="tabler:box" className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <p className="font-semibold text-black dark:text-slate-100 truncate">
                                  {item.name}
                                </p>
                                <p className="text-[11px] text-slate-400">
                                  {item.uom_name || "Pcs"} • Min{" "}
                                  {item.min_order_qty ?? 1} / Max{" "}
                                  {item.max_order_qty ?? 100}
                                </p>
                              </div>
                            </div>
                          </td>

                          {/* SKU */}
                          <td className="py-3 px-3 font-mono text-[11px] text-black dark:text-slate-300 whitespace-nowrap">
                            {item.item_code || "—"}
                          </td>

                          {/* List Price */}
                          <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {formatMoney(item.standard_price)}
                          </td>

                          {/* Discount */}
                          <td className="py-3 px-3 text-center whitespace-nowrap tabular-nums">
                            <span className="font-bold text-emerald-700 dark:text-emerald-400">
                              {discountPct > 0 ? `${discountPct}%` : "0%"}
                            </span>
                          </td>

                          {/* Customer Price */}
                          <td className="py-3 px-3 text-right font-semibold tabular-nums text-black dark:text-slate-100 whitespace-nowrap">
                            {formatMoney(item.offered_price)}
                          </td>

                          {/* Special Price (always editable) */}
                          <td
                            className="py-3 px-3 bg-emerald-50/25 dark:bg-emerald-950/10 whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center gap-2">
                              <NumericTextInput
                                allowDecimals
                                decimalScale={2}
                                value={Number(item.offered_price ?? 0)}
                                onChange={(val) =>
                                  updateItemRow(itemIdx, "offered_price", val)
                                }
                                disabled={isReadonly}
                                className="w-24 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg px-2 py-1 font-semibold text-sm text-right tabular-nums disabled:bg-slate-100/80"
                              />
                            </div>
                          </td>

                          {/* Status */}
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                              {item.is_active === false ? "Inactive" : "Active"}
                            </span>
                          </td>

                          {/* Actions */}
                          <td
                            className="py-3 px-4 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveItemIdx(
                                    itemIdx === activeItemIdx ? null : itemIdx,
                                  );
                                  if (
                                    !item.has_volume_discount &&
                                    item.volume_discounts.length === 0
                                  ) {
                                    addVolumeDiscountRow(itemIdx);
                                  }
                                }}
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-white shadow-2xs transition-colors ${
                                  activeItemIdx === itemIdx
                                    ? "bg-sky-800 ring-2 ring-sky-300 dark:bg-sky-700 dark:ring-sky-800"
                                    : "bg-sky-600 hover:bg-sky-700 dark:bg-sky-600 dark:hover:bg-sky-500"
                                }`}
                                title="Volume Discount Tiers"
                              >
                                <Icon icon="tabler:stairs" className="h-3.5 w-3.5" />
                                {item.has_volume_discount &&
                                item.volume_discounts.length > 0
                                  ? `${item.volume_discounts.length} Tiers Price`
                                  : "Tiers Price"}
                              </button>

                              {item.id && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    fetchHistory(item.id!, item.name)
                                  }
                                  className="p-1.5 rounded-lg text-black hover:text-emerald-700 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                                  title="Price History"
                                >
                                  <Icon
                                    icon="tabler:history"
                                    className="w-4 h-4"
                                  />
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => removeItemRow(itemIdx)}
                                disabled={isReadonly}
                                className={`p-1.5 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-400`}
                                title={isReadonly ? "Switch to edit mode to remove" : "Remove Item"}
                              >
                                <Icon
                                  icon="tabler:trash"
                                  className="w-4 h-4"
                                />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Footer count */}
            <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800/80 text-sm text-black dark:text-slate-400 tabular-nums">
              Showing {filteredItems.length} of {activeList.items.length}{" "}
              products
            </div>
          </section>

          {/* VOLUME DISCOUNT TIERS PANEL */}
          {activeItemIdx !== null && activeList.items[activeItemIdx] && (
            <div className={`${cardClass} p-4 space-y-3`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h5 className="text-sm font-bold text-black dark:text-slate-100">
                  Volume Discount Tiers for{" "}
                  <span className="text-emerald-700 dark:text-emerald-400">
                    {activeList.items[activeItemIdx].name || "Selected Item"}
                  </span>{" "}
                  ({activeList.items[activeItemIdx].item_code || "SKU"})
                </h5>

                {!isReadonly && (
                  <Button
                    type="button"
                    onClick={() => addVolumeDiscountRow(activeItemIdx)}
                    variant="add_line"
                    className="rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-sm font-semibold px-3 py-1"
                  >
                    Add Tier
                  </Button>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-black dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/50">
                      <th className="p-2.5">Min Order Qty</th>
                      <th className="p-2.5">Discount Type</th>
                      <th className="p-2.5">Discount By</th>
                      <th className="p-2.5">Discounted Price</th>
                      <th className="p-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {activeList.items[activeItemIdx].volume_discounts.length ===
                    0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="p-4 text-center text-slate-400 italic"
                        >
                          No volume discount tiers specified.
                        </td>
                      </tr>
                    ) : (
                      activeList.items[activeItemIdx].volume_discounts.map(
                        (tier, tierIdx) => (
                          <tr key={tierIdx}>
                            <td className="p-2.5">
                              <NumericTextInput
                                allowDecimals={false}
                                value={Number(tier.min_order_qty ?? 0)}
                                onChange={(val) =>
                                  updateVolumeDiscountRow(
                                    activeItemIdx,
                                    tierIdx,
                                    "min_order_qty",
                                    val,
                                  )
                                }
                                disabled={isReadonly}
                                className="w-24 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg px-2 py-1 text-sm text-right tabular-nums disabled:bg-slate-100/80"
                              />
                            </td>
                            <td className="p-2.5">
                              <select
                                value={tier.discount_type}
                                disabled={isReadonly}
                                onChange={(e) =>
                                  updateVolumeDiscountRow(
                                    activeItemIdx,
                                    tierIdx,
                                    "discount_type",
                                    e.target.value,
                                  )
                                }
                                className="border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg px-2 pr-8 py-1 text-sm"
                              >
                                <option value="PERCENTAGE">
                                  Percentage (%)
                                </option>
                                <option value="FIXED_AMOUNT">
                                  Fixed Value
                                </option>
                              </select>
                            </td>
                            <td className="p-2.5">
                              <NumericTextInput
                                allowDecimals
                                decimalScale={2}
                                value={Number(tier.discount_value ?? 0)}
                                onChange={(val) =>
                                  updateVolumeDiscountRow(
                                    activeItemIdx,
                                    tierIdx,
                                    "discount_value",
                                    val,
                                  )
                                }
                                disabled={isReadonly}
                                className="w-24 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:bg-slate-100/80 rounded-lg px-2 py-1 font-semibold text-sm text-right tabular-nums"
                              />
                            </td>
                            <td className="p-2.5 font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                              <input
                                type="text"
                                value={formatMoney(tier.discounted_price)}
                                readOnly
                                className="w-24 border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1 text-sm bg-slate-50 dark:bg-slate-900 text-right tabular-nums"
                              />
                            </td>
                            <td className="p-2.5 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  removeVolumeDiscountRow(
                                    activeItemIdx,
                                    tierIdx,
                                  )
                                }
                                disabled={isReadonly}
                                title={isReadonly ? "Switch to edit mode to remove" : "Remove tier"}
                                className="text-slate-400 hover:text-red-600 font-bold px-2 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-slate-400"
                              >
                                ✕
                              </button>
                            </td>
                          </tr>
                        ),
                      )
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Optional Bottom Edit / Save Bar */}
          {/* {(onRequestEdit || onSave) && (
            <div className="flex items-center justify-end gap-2.5 pt-1">
              {onRequestEdit && (
                <button
                  type="button"
                  onClick={onRequestEdit}
                  className="px-4 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#11161D] hover:bg-slate-50 dark:hover:bg-slate-800/70 text-sm font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
                >
                  <Icon icon="tabler:pencil" className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
              )}
              {onSave && (
                <button
                  type="button"
                  onClick={onSave}
                  className="px-4 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-sm font-semibold text-white inline-flex items-center gap-1.5"
                >
                  <Icon icon="tabler:device-floppy" className="w-3.5 h-3.5" />
                  <span>Save</span>
                </button>
              )}
            </div>
          )} */}
        </div>
      )}

      {/* Item Lookup Modal */}

      {isItemModalOpen && (
        <ItemLookupModal
          open={isItemModalOpen}
          onClose={() => setIsItemModalOpen(false)}
          multiple={true}
          onSelect={(item) => handleMultipleItemSelect([item])}
          onSelectMultiple={handleMultipleItemSelect}
        />
      )}

      {isSalespersonModalOpen && (
        <SalespersonLookupModal
          open={isSalespersonModalOpen}
          onClose={() => setIsSalespersonModalOpen(false)}
          onSelect={(emp: Employee) => {
            onRequestEdit?.();
            setPriceLists(
              priceLists.map((list, idx) =>
                idx === selectedListIdx
                  ? {
                      ...list,
                      salesperson_id: emp.id,
                      salesperson_name:
                        emp.employee_code + "-" + emp.display_name,
                    }
                  : list,
              ),
            );
            setIsSalespersonModalOpen(false);
          }}
        />
      )}

      {/* History Modal */}
      {historyModalItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#11161D] rounded-2xl shadow-xl max-w-3xl w-full max-h-[85vh] flex flex-col border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="flex justify-between items-center border-b border-slate-200 dark:border-slate-800 p-4">
              <div>
                <h4 className="font-bold text-sm text-black dark:text-slate-100">
                  Complete Price List History
                </h4>
                <p className="text-sm text-black dark:text-slate-400 mt-0.5">
                  {historyModalItem.itemName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryModalItem(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Icon icon="tabler:x" className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto text-sm">
              {isLoadingHistory ? (
                <p className="text-center py-6 text-slate-400 animate-pulse">
                  Loading price history...
                </p>
              ) : historyLogs.length === 0 ? (
                <p className="text-center py-6 text-slate-400">
                  No price history records found for this item.
                </p>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-black">
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Old Price</th>
                      <th className="py-2 px-3">New Price</th>
                      <th className="py-2 px-3">Updated By</th>
                      <th className="py-2 px-3">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                    {historyLogs.map((log, i) => (
                      <tr key={log.id || i}>
                        <td className="py-2 px-3">{log.changed_at || "—"}</td>
                        <td className="py-2 px-3">
                          {log.old_price != null
                            ? formatMoney(log.old_price)
                            : "—"}
                        </td>
                        <td className="py-2 px-3 font-semibold text-emerald-700 dark:text-emerald-400">
                          {log.new_price != null
                            ? formatMoney(log.new_price)
                            : "—"}
                        </td>
                        <td className="py-2 px-3">{log.changed_by || "—"}</td>
                        <td className="py-2 px-3">{log.notes || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="flex justify-end border-t border-slate-200 dark:border-slate-800 p-3 bg-slate-50/60 dark:bg-slate-950/50">
              <Button
                type="button"
                onClick={() => setHistoryModalItem(null)}
                variant="outline"
                size="sm"
              >
                Close
              </Button>
            </div>
          </div>
        </div>
      )}
      <GeneralConfirmModal
        isOpen={deleteListIdx !== null}
        title="Delete Price List"
        message={`Delete "${
          deleteListIdx !== null
            ? priceLists[deleteListIdx]?.name || "this price list"
            : ""
        }" and all of its item prices? It is removed when you save the party.`}
        onConfirm={() => {
          if (deleteListIdx !== null) deletePriceList(deleteListIdx);
        }}
        onCancel={() => setDeleteListIdx(null)}
      />
    </div>
  );
}
