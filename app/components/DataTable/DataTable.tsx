// app/components/DataTable/DataTable.tsx

"use client";

import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  memo,
  useRef,
} from "react";
import { Icon } from "@iconify/react";

import {
  ColumnConfig,
  DataTableProps,
  FetchParams,
  FilterValue,
  ListingStatus,
} from "@/types/table";

import { ColumnHeaderFilter } from "./ColumnHeaderFilter";
import { CustomisationModal } from "./CustomisationModal";

/* -------------------------------------------------------------------------- */
/* Constants & helpers                                                        */
/* -------------------------------------------------------------------------- */

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];
const SELECTION_COL_WIDTH = 44;
const DEFAULT_COL_WIDTH = 150;
const SEARCH_DEBOUNCE_MS = 350;
const FILTER_DEBOUNCE_MS = 300;

function getRowId<T extends object>(
  row: T,
  index: number,
  rowKey: keyof T | string = "id",
): string | number {
  const value = (row as Record<string, unknown>)[String(rowKey)];

  if (typeof value === "string" || typeof value === "number") {
    return value;
  }

  /* Fallback only — API rows should always carry a stable id. */
  return index;
}

/** A filter counts as active when any of its parts has a value. */
function isFilterActive(filter?: FilterValue[string]) {
  if (!filter) return false;
  const has = (v: unknown) => v !== undefined && v !== null && v !== "";
  return has(filter.value) || has(filter.from) || has(filter.to);
}

/** Drops empty filters so the API only receives meaningful ones. */
function cleanFilters(filters: FilterValue): FilterValue {
  return Object.fromEntries(
    Object.entries(filters).filter(([, filter]) => isFilterActive(filter)),
  );
}

/* -------------------------------------------------------------------------- */
/* Data Table Cell                                                            */
/* -------------------------------------------------------------------------- */

const DataTableCell = memo(function DataTableCell<T extends object>({
  row,
  col,
  renderRowCell,
  pinnedLeft,
  zebra,
}: {
  row: T;
  col: ColumnConfig;
  renderRowCell?: (row: T, columnKey: string) => React.ReactNode;
  pinnedLeft?: number;
  zebra: boolean;
}) {
  const customRender = renderRowCell
    ? renderRowCell(row, col.columnKey)
    : undefined;

  let cellValue: React.ReactNode = <span className="text-slate-300">—</span>;

  if (customRender !== undefined) {
    cellValue = customRender;
  } else {
    const val = (row as Record<string, unknown>)[col.columnKey];

    if (val !== null && val !== undefined && val !== "") {
      cellValue =
        typeof val === "object" ? String(val) : (val as React.ReactNode);
    }
  }

  const isPinned = pinnedLeft !== undefined;

  return (
    <td
      style={{
        backgroundColor:
          !isPinned && col.headerColor ? `${col.headerColor}0d` : undefined,
        left: isPinned ? pinnedLeft : undefined,
      }}
      className={`truncate px-3 py-2.5 text-[13px] text-slate-700 dark:text-slate-200 ${
        isPinned
          ? `sticky z-10 shadow-[1px_0_0_rgba(15,23,42,0.08)] ${
              zebra
                ? "bg-slate-50 dark:bg-slate-900"
                : "bg-white dark:bg-[#11161D]"
            } group-hover:bg-emerald-50 dark:group-hover:bg-emerald-950`
          : ""
      }`}
    >
      {cellValue}
    </td>
  );
}) as <T extends object>(props: {
  row: T;
  col: ColumnConfig;
  renderRowCell?: (row: T, columnKey: string) => React.ReactNode;
  pinnedLeft?: number;
  zebra: boolean;
}) => React.JSX.Element;

/* -------------------------------------------------------------------------- */
/* Data Table Row                                                             */
/* -------------------------------------------------------------------------- */

const DataTableRow = memo(function DataTableRow<T extends object>({
  row,
  rowId,
  visibleColumns,
  pinnedOffsets,
  renderRowCell,
  enableRowSelection,
  isSelected,
  onToggleSelection,
  zebra,
}: {
  row: T;
  rowId: string | number;
  visibleColumns: ColumnConfig[];
  pinnedOffsets: Record<string, number>;
  renderRowCell?: (row: T, columnKey: string) => React.ReactNode;
  enableRowSelection: boolean;
  isSelected: boolean;
  onToggleSelection: (rowId: string | number) => void;
  zebra: boolean;
}) {
  return (
    <tr
      className={`group transition-colors ${
        isSelected
          ? "bg-emerald-50 dark:bg-emerald-950/40"
          : zebra
            ? "bg-slate-50/70 dark:bg-slate-900/40"
            : "bg-white dark:bg-transparent"
      } hover:bg-emerald-50/70 dark:hover:bg-emerald-950/20`}
    >
      {enableRowSelection && (
        <td
          className={`sticky left-0 z-10 px-3 py-2.5 text-center ${
            zebra ? "bg-slate-50 dark:bg-slate-900" : "bg-white dark:bg-[#11161D]"
          } group-hover:bg-emerald-50 dark:group-hover:bg-emerald-950`}
          style={{ width: SELECTION_COL_WIDTH }}
        >
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => onToggleSelection(rowId)}
            aria-label={`Select row ${rowId}`}
            className="h-4 w-4 cursor-pointer rounded accent-emerald-600"
          />
        </td>
      )}

      {visibleColumns.map((col) => (
        <DataTableCell
          key={col.columnKey}
          row={row}
          col={col}
          pinnedLeft={pinnedOffsets[col.columnKey]}
          zebra={zebra}
          renderRowCell={
            renderRowCell as (row: object, columnKey: string) => React.ReactNode
          }
        />
      ))}
    </tr>
  );
}) as <T extends object>(props: {
  row: T;
  rowId: string | number;
  visibleColumns: ColumnConfig[];
  pinnedOffsets: Record<string, number>;
  renderRowCell?: (row: T, columnKey: string) => React.ReactNode;
  enableRowSelection: boolean;
  isSelected: boolean;
  onToggleSelection: (rowId: string | number) => void;
  zebra: boolean;
}) => React.JSX.Element;

/* -------------------------------------------------------------------------- */
/* Main DataTable                                                             */
/* -------------------------------------------------------------------------- */

export function DataTable<T extends object>({
  moduleKey,
  fetchApi,
  columnsConfigApi,
  renderRowCell,
  enableRowSelection = false,
  onSelectionChange,
  rowKey = "id",
  showStatusToggle = true,
  filters: filtersProp,
  onFiltersChange,
}: DataTableProps<T>) {
  /* ------------------------------------------------------------------------ */
  /* State                                                                    */
  /* ------------------------------------------------------------------------ */

  const [data, setData] = useState<T[]>([]);
  const [columns, setColumns] = useState<ColumnConfig[]>([]);
  const [columnsLoaded, setColumnsLoaded] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [totalRecords, setTotalRecords] = useState(0);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const [filters, setFilters] = useState<FilterValue>(() => filtersProp ?? {});
  const [debouncedFilters, setDebouncedFilters] = useState<FilterValue>(() => cleanFilters(filtersProp ?? {}));

  /* Filters from outside: follow changes to them (compared by value, so the page handing
     back what the table just told it doesn't reset anything). */
  const filtersJson = JSON.stringify(filters);
  const filtersJsonRef = useRef(filtersJson);
  filtersJsonRef.current = filtersJson;
  const propFiltersJson = filtersProp === undefined ? null : JSON.stringify(filtersProp);
  useEffect(() => {
    if (propFiltersJson === null || propFiltersJson === filtersJsonRef.current) return;
    setFilters(JSON.parse(propFiltersJson) as FilterValue);
    setPage(1);
  }, [propFiltersJson]);

  /* Filter changes made in the table go back to the page. */
  const onFiltersChangeRef = useRef(onFiltersChange);
  onFiltersChangeRef.current = onFiltersChange;
  const lastToldRef = useRef(propFiltersJson ?? filtersJson);
  useEffect(() => {
    if (filtersJson === lastToldRef.current) return;
    lastToldRef.current = filtersJson;
    if (filtersJson !== propFiltersJson) onFiltersChangeRef.current?.(JSON.parse(filtersJson) as FilterValue);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtersJson]);
  const [showFilters, setShowFilters] = useState(false);

  const [sortBy, setSortBy] = useState<string | undefined>(undefined);
  const [sortOrder, setSortOrder] = useState<"asc" | "desc" | undefined>(
    undefined,
  );

  const [statusFilter, setStatusFilter] = useState<ListingStatus>("active");

  const [globalSearch, setGlobalSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const [loadedQueryKey, setLoadedQueryKey] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  const [selectedIds, setSelectedIds] = useState<Set<string | number>>(
    () => new Set(),
  );

  /** Ignore responses from requests that are no longer the latest. */
  const requestIdRef = useRef(0);

  /* ------------------------------------------------------------------------ */
  /* Debounce search + filters                                                */
  /* ------------------------------------------------------------------------ */

  useEffect(() => {
    const handle = window.setTimeout(() => {
      setDebouncedSearch(globalSearch.trim());
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(handle);
  }, [globalSearch]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      setDebouncedFilters(cleanFilters(filters));
    }, FILTER_DEBOUNCE_MS);
    return () => window.clearTimeout(handle);
  }, [filters]);

  /* Back to page 1 whenever the search text actually changes. */
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  const currentQueryKey = useMemo(
    () =>
      JSON.stringify({
        page,
        pageSize,
        filters: debouncedFilters,
        search: debouncedSearch,
        sortBy,
        sortOrder,
        statusFilter,
      }),
    [
      page,
      pageSize,
      debouncedFilters,
      debouncedSearch,
      sortBy,
      sortOrder,
      statusFilter,
    ],
  );

  /* ------------------------------------------------------------------------ */
  /* Derived state                                                            */
  /* ------------------------------------------------------------------------ */

  const visibleColumns = useMemo(
    () =>
      columns
        .filter((col) => col.isVisible)
        .sort((a, b) => a.columnOrder - b.columnOrder),
    [columns],
  );

  /* Checkbox column only once real rows for the current query are shown. */
  const showSelectionColumn =
    enableRowSelection &&
    !loading &&
    loadedQueryKey === currentQueryKey &&
    data.length > 0;

  /* Left offsets for pinned (sticky) columns, so several can be pinned. */
  const pinnedOffsets = useMemo(() => {
    const offsets: Record<string, number> = {};
    let left = showSelectionColumn ? SELECTION_COL_WIDTH : 0;
    visibleColumns.forEach((col) => {
      if (col.isPinned) {
        offsets[col.columnKey] = left;
        left += col.columnWidth || DEFAULT_COL_WIDTH;
      }
    });
    return offsets;
  }, [visibleColumns, showSelectionColumn]);

  const activeFilterCount = useMemo(
    () => Object.values(filters).filter((f) => isFilterActive(f)).length,
    [filters],
  );

  const totalPages = Math.max(1, Math.ceil(totalRecords / pageSize));
  const startRecord = totalRecords > 0 ? (page - 1) * pageSize + 1 : 0;
  const endRecord =
    totalRecords > 0 ? Math.min(page * pageSize, totalRecords) : 0;

  const visibleRowIds = useMemo(
    () => data.map((row, index) => getRowId(row, index, rowKey)),
    [data, rowKey],
  );

  const isAllSelected =
    showSelectionColumn &&
    visibleRowIds.length > 0 &&
    visibleRowIds.every((id) => selectedIds.has(id));

  const isSomeSelected =
    showSelectionColumn &&
    !isAllSelected &&
    visibleRowIds.some((id) => selectedIds.has(id));

  const selectAllRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = isSomeSelected;
    }
  }, [isSomeSelected]);

  /* ------------------------------------------------------------------------ */
  /* Load columns                                                             */
  /* ------------------------------------------------------------------------ */

  const loadColumns = useCallback(async () => {
    try {
      const config = await columnsConfigApi.get(moduleKey);
      setColumns([...config].sort((a, b) => a.columnOrder - b.columnOrder));
    } catch (err) {
      console.error("Failed to load column configuration:", err);
    } finally {
      setColumnsLoaded(true);
    }
  }, [moduleKey, columnsConfigApi]);

  useEffect(() => {
    void loadColumns();
  }, [loadColumns]);

  /* ------------------------------------------------------------------------ */
  /* Load data                                                                */
  /* ------------------------------------------------------------------------ */

  useEffect(() => {
    const currentRequestId = ++requestIdRef.current;
    const requestQueryKey = currentQueryKey;

    setLoading(true);
    setLoadError("");
    setLoadedQueryKey(null);

    const params: FetchParams = {
      page,
      pageSize,
      filters: debouncedFilters,
      search: debouncedSearch,
      sortBy,
      sortOrder,
      statusFilter,
    };

    fetchApi(params)
      .then((response) => {
        if (currentRequestId !== requestIdRef.current) return;
        setData(response.data || []);
        setTotalRecords(response.totalRecords || 0);
        setLoadedQueryKey(requestQueryKey);
      })
      .catch((err) => {
        if (currentRequestId !== requestIdRef.current) return;
        console.error("Failed to fetch table data:", err);
        setData([]);
        setTotalRecords(0);
        setLoadError("Couldn't load records. Please try again.");
      })
      .finally(() => {
        if (currentRequestId === requestIdRef.current) setLoading(false);
      });
    // reloadToken lets the Refresh button re-run the same query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentQueryKey, fetchApi, reloadToken]);

  /* If the page is past the end (e.g. after filtering), step back. */
  useEffect(() => {
    if (!loading && page > totalPages) setPage(totalPages);
  }, [loading, page, totalPages]);

  /* Selection resets whenever the query changes. */
  useEffect(() => {
    setSelectedIds(new Set());
  }, [currentQueryKey]);

  useEffect(() => {
    onSelectionChange?.(Array.from(selectedIds));
  }, [selectedIds, onSelectionChange]);

  /* ------------------------------------------------------------------------ */
  /* Handlers                                                                 */
  /* ------------------------------------------------------------------------ */

  const handleFilterChange = useCallback(
    (columnKey: string, filterData: FilterValue[string]) => {
      setFilters((previous) => ({ ...previous, [columnKey]: filterData }));
      setPage(1);
    },
    [],
  );

  const handleClearFilter = useCallback((columnKey: string) => {
    setFilters((previous) => {
      const next = { ...previous };
      delete next[columnKey];
      return next;
    });
    setPage(1);
  }, []);

  const handleClearFilters = useCallback(() => {
    setFilters({});
    setDebouncedFilters({});
    setPage(1);
  }, []);

  const handleStatusChange = useCallback(
    (nextStatus: ListingStatus) => {
      if (nextStatus === statusFilter) return;
      setStatusFilter(nextStatus);
      setPage(1);
    },
    [statusFilter],
  );

  /* asc → desc → off (computed without nested state updates). */
  const handleSortChange = useCallback(
    (columnKey: string) => {
      if (columnKey === "actions") return;

      if (sortBy !== columnKey) {
        setSortBy(columnKey);
        setSortOrder("asc");
      } else if (sortOrder === "asc") {
        setSortOrder("desc");
      } else {
        setSortBy(undefined);
        setSortOrder(undefined);
      }
      setPage(1);
    },
    [sortBy, sortOrder],
  );

  const handleToggleSelection = useCallback((rowId: string | number) => {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  }, []);

  const handleSelectAll = useCallback(() => {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      const allSelected =
        visibleRowIds.length > 0 && visibleRowIds.every((id) => next.has(id));
      visibleRowIds.forEach((id) =>
        allSelected ? next.delete(id) : next.add(id),
      );
      return next;
    });
  }, [visibleRowIds]);

  /* Active filter chips (label + readable value). */
  const filterChips = useMemo(() => {
    return Object.entries(filters)
      .filter(([, f]) => isFilterActive(f))
      .map(([key, f]) => {
        const col = columns.find((c) => c.columnKey === key);
        let text = "";
        if (f.type === "select") {
          text =
            col?.options?.find((o) => String(o.value) === String(f.value))
              ?.label ?? String(f.value);
        } else if (f.type === "date" || f.type === "number") {
          const from = f.from !== undefined && f.from !== "" ? String(f.from) : "";
          const to = f.to !== undefined && f.to !== "" ? String(f.to) : "";
          text = from && to ? `${from} – ${to}` : from ? `≥ ${from}` : `≤ ${to}`;
        } else {
          text = `"${f.value}"`;
        }
        return { key, label: col?.label ?? key, text };
      });
  }, [filters, columns]);

  const colSpan = visibleColumns.length + (showSelectionColumn ? 1 : 0);
  const skeletonRows = Math.min(pageSize, 8);

  /* ------------------------------------------------------------------------ */
  /* Render                                                                   */
  /* ------------------------------------------------------------------------ */

  const toolbarButton =
    "inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40";

  return (
    <div className="w-full overflow-hidden rounded-2xl border border-slate-200/90 bg-white font-sans text-slate-800 shadow-2xs dark:border-slate-800 dark:bg-[#11161D] dark:text-slate-100">
      {/* ------------------------------------------------------------------ */}
      {/* Toolbar                                                            */}
      {/* ------------------------------------------------------------------ */}

      <div className="flex flex-col gap-3 border-b border-slate-200/90 bg-slate-50/60 px-3 py-3 dark:border-slate-800 dark:bg-slate-900/40 lg:flex-row lg:items-center lg:justify-between">
        {/* Search */}
        <div className="relative w-full lg:max-w-sm">
          <Icon
            icon="tabler:search"
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
          />
          <input
            type="text"
            placeholder="Search records…"
            value={globalSearch}
            onChange={(e) => setGlobalSearch(e.target.value)}
            className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-9 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          {globalSearch && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setGlobalSearch("")}
              className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
            >
              <Icon icon="tabler:x" className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {enableRowSelection && selectedIds.size > 0 && (
            <span className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-100 px-3 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
              <Icon icon="tabler:checks" className="h-4 w-4" />
              {selectedIds.size} selected
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="ml-0.5 rounded hover:text-emerald-950"
                aria-label="Clear selection"
              >
                <Icon icon="tabler:x" className="h-3.5 w-3.5" />
              </button>
            </span>
          )}

          {/* Active / Inactive */}
          {showStatusToggle && (
          <div
            className="inline-flex h-9 items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-950"
            role="group"
            aria-label="Filter records by status"
          >
            {(["active", "inactive"] as ListingStatus[]).map((status) => {
              const on = statusFilter === status;
              return (
                <button
                  key={status}
                  type="button"
                  aria-pressed={on}
                  onClick={() => handleStatusChange(status)}
                  className={`inline-flex h-full items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors ${
                    on
                      ? status === "active"
                        ? "bg-emerald-700 text-white shadow-sm"
                        : "bg-amber-500 text-white shadow-sm"
                      : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      on
                        ? "bg-white"
                        : status === "active"
                          ? "bg-emerald-500"
                          : "bg-amber-500"
                    }`}
                  />
                  {status === "active" ? "Active" : "Inactive"}
                </button>
              );
            })}
          </div>
          )}

          <button
            type="button"
            aria-pressed={showFilters}
            onClick={() => setShowFilters((previous) => !previous)}
            disabled={visibleColumns.length === 0}
            className={`${toolbarButton} ${
              showFilters || activeFilterCount > 0
                ? "border-emerald-600 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
            } disabled:opacity-50`}
          >
            <Icon
              icon={showFilters ? "tabler:filter-off" : "tabler:filter"}
              className="h-4 w-4"
            />
            {showFilters ? "Hide Filters" : "Column Filters"}
            {activeFilterCount > 0 && (
              <span className="rounded-full bg-emerald-700 px-1.5 text-[10px] font-bold text-white">
                {activeFilterCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setIsModalOpen(true)}
            disabled={!columnsLoaded}
            className={`${toolbarButton} border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800`}
          >
            <Icon icon="tabler:layout-columns" className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
            Customise
          </button>

          <button
            type="button"
            onClick={() => setReloadToken((t) => t + 1)}
            disabled={loading}
            title="Refresh"
            aria-label="Refresh"
            className={`${toolbarButton} w-9 justify-center border-slate-200 bg-white px-0 text-slate-600 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800`}
          >
            <Icon
              icon="tabler:refresh"
              className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
            />
          </button>
        </div>
      </div>

      {/* Active filter chips */}
      {filterChips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200/90 bg-emerald-50/40 px-3 py-2 dark:border-slate-800 dark:bg-emerald-950/10">
          <span className="mr-1 text-[11px] font-semibold tracking-wide text-slate-500">
            Filtered by
          </span>
          {filterChips.map((chip) => (
            <span
              key={chip.key}
              className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-white py-0.5 pl-2.5 pr-1 text-xs text-slate-700 dark:border-emerald-900 dark:bg-slate-900 dark:text-slate-200"
            >
              <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                {chip.label}:
              </span>
              <span className="max-w-[180px] truncate">{chip.text}</span>
              <button
                type="button"
                onClick={() => handleClearFilter(chip.key)}
                aria-label={`Remove ${chip.label} filter`}
                className="flex h-4.5 w-4.5 items-center justify-center rounded-full text-slate-400 hover:bg-red-50 hover:text-red-600"
              >
                <Icon icon="tabler:x" className="h-3 w-3" />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={handleClearFilters}
            className="ml-1 text-xs font-semibold text-red-600 hover:underline"
          >
            Clear all
          </button>
        </div>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Table                                                              */}
      {/* ------------------------------------------------------------------ */}

      <div className="relative overflow-x-auto">
        <table className="w-full min-w-max table-fixed border-collapse text-left">
          <colgroup>
            {showSelectionColumn && <col style={{ width: SELECTION_COL_WIDTH }} />}
            {visibleColumns.map((col) => (
              <col
                key={`col-${col.columnKey}`}
                style={{ width: col.columnWidth || DEFAULT_COL_WIDTH }}
              />
            ))}
          </colgroup>

          <thead>
            <tr className="bg-emerald-800 text-emerald-50 dark:bg-emerald-900">
              {showSelectionColumn && (
                <th className="sticky left-0 z-20 bg-emerald-800 px-3 py-3 text-center dark:bg-emerald-900">
                  <input
                    ref={selectAllRef}
                    type="checkbox"
                    checked={isAllSelected}
                    onChange={handleSelectAll}
                    aria-label="Select all rows"
                    className="h-4 w-4 cursor-pointer rounded accent-emerald-400"
                  />
                </th>
              )}

              {visibleColumns.map((col) => {
                const sortable = col.columnKey !== "actions";
                const sorted = sortBy === col.columnKey;
                const pinnedLeft = pinnedOffsets[col.columnKey];
                const filtered = isFilterActive(filters[col.columnKey]);

                return (
                  <th
                    key={col.columnKey}
                    scope="col"
                    aria-sort={
                      sorted
                        ? sortOrder === "asc"
                          ? "ascending"
                          : "descending"
                        : undefined
                    }
                    style={{
                      backgroundColor: col.headerColor || undefined,
                      left: pinnedLeft,
                    }}
                    className={`select-none px-3 py-3 text-[11px] font-semibold tracking-wide ${
                      pinnedLeft !== undefined
                        ? "sticky z-20 bg-emerald-800 shadow-[1px_0_0_rgba(255,255,255,0.12)] dark:bg-emerald-900"
                        : ""
                    }`}
                  >
                    {sortable ? (
                      <button
                        type="button"
                        onClick={() => handleSortChange(col.columnKey)}
                        title={`Sort by ${col.label}`}
                        className="group/sort flex w-full items-center justify-between gap-1.5 text-left"
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate">{col.label}</span>
                          {filtered && (
                            <Icon
                              icon="tabler:filter-filled"
                              className="h-3 w-3 shrink-0 text-emerald-300"
                              aria-label="Filtered"
                            />
                          )}
                        </span>
                        <Icon
                          icon={
                            sorted
                              ? sortOrder === "asc"
                                ? "tabler:sort-ascending"
                                : "tabler:sort-descending"
                              : "tabler:arrows-sort"
                          }
                          className={`h-3.5 w-3.5 shrink-0 transition-opacity ${
                            sorted
                              ? "text-emerald-200 opacity-100"
                              : "text-emerald-200/60 opacity-60 group-hover/sort:opacity-100"
                          }`}
                        />
                      </button>
                    ) : (
                      <span className="truncate">{col.label}</span>
                    )}
                  </th>
                );
              })}
            </tr>

            {/* Filter row */}
            {showFilters && (
              <tr className="border-b border-emerald-200/70 bg-emerald-50/80 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                {showSelectionColumn && (
                  <td className="sticky left-0 z-20 bg-emerald-50 dark:bg-emerald-950" />
                )}

                {visibleColumns.map((col) => {
                  const pinnedLeft = pinnedOffsets[col.columnKey];
                  return (
                    <td
                      key={`filter-${col.columnKey}`}
                      style={{ left: pinnedLeft }}
                      className={`px-2 py-2 align-top ${
                        pinnedLeft !== undefined
                          ? "sticky z-20 bg-emerald-50 dark:bg-emerald-950"
                          : ""
                      }`}
                    >
                      {col.columnKey === "actions" ? null : (
                        <ColumnHeaderFilter
                          column={col}
                          filters={filters}
                          onFilterChange={handleFilterChange}
                        />
                      )}
                    </td>
                  );
                })}
              </tr>
            )}
          </thead>

          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {!columnsLoaded || loading ? (
              Array.from({ length: skeletonRows }).map((_, rowIndex) => (
                <tr key={`skeleton-row-${rowIndex}`} className="animate-pulse">
                  {(visibleColumns.length ? visibleColumns : [null, null, null, null]).map(
                    (col, i) => (
                      <td key={`skeleton-${col?.columnKey ?? i}`} className="px-3 py-3">
                        <div
                          className="h-3.5 rounded bg-slate-200/80 dark:bg-slate-800"
                          style={{ width: `${55 + ((rowIndex + i) % 4) * 10}%` }}
                        />
                      </td>
                    ),
                  )}
                </tr>
              ))
            ) : loadError ? (
              <tr>
                <td colSpan={colSpan || 1} className="px-6 py-14 text-center">
                  <Icon
                    icon="tabler:alert-triangle"
                    className="mx-auto mb-2 h-8 w-8 text-red-400"
                  />
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    {loadError}
                  </p>
                  <button
                    type="button"
                    onClick={() => setReloadToken((t) => t + 1)}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    <Icon icon="tabler:refresh" className="h-4 w-4" />
                    Try again
                  </button>
                </td>
              </tr>
            ) : data.length === 0 ? (
              <tr>
                <td colSpan={colSpan || 1} className="px-6 py-14 text-center">
                  <Icon
                    icon={
                      activeFilterCount > 0 || debouncedSearch
                        ? "tabler:filter-search"
                        : "tabler:database-off"
                    }
                    className="mx-auto mb-2 h-9 w-9 text-emerald-300"
                  />
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    {activeFilterCount > 0 || debouncedSearch
                      ? "No records match your search or filters"
                      : statusFilter === "inactive"
                        ? "No inactive records"
                        : "No records yet"}
                  </p>
                  {(activeFilterCount > 0 || debouncedSearch) && (
                    <button
                      type="button"
                      onClick={() => {
                        handleClearFilters();
                        setGlobalSearch("");
                      }}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                    >
                      <Icon icon="tabler:filter-off" className="h-4 w-4" />
                      Clear search & filters
                    </button>
                  )}
                </td>
              </tr>
            ) : (
              data.map((row, index) => {
                const rowId = getRowId(row, index, rowKey);
                return (
                  <DataTableRow
                    key={rowId}
                    row={row}
                    rowId={rowId}
                    visibleColumns={visibleColumns}
                    pinnedOffsets={pinnedOffsets}
                    renderRowCell={renderRowCell}
                    enableRowSelection={showSelectionColumn}
                    isSelected={selectedIds.has(rowId)}
                    onToggleSelection={handleToggleSelection}
                    zebra={index % 2 === 1}
                  />
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* Pagination                                                         */}
      {/* ------------------------------------------------------------------ */}

      <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-200/90 bg-slate-50/60 px-3 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-300 sm:flex-row">
        <div>
          {totalRecords > 0 ? (
            <>
              Showing{" "}
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                {startRecord.toLocaleString()}–{endRecord.toLocaleString()}
              </span>{" "}
              of{" "}
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                {totalRecords.toLocaleString()}
              </span>{" "}
              records
            </>
          ) : (
            "No records"
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1.5">
            Rows
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="h-8 cursor-pointer rounded-lg border border-slate-200 bg-white px-2 pr-4 text-xs outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950"
            >
              {PAGE_SIZE_OPTIONS.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>

          <div className="flex items-center gap-1">
            {[
              { icon: "tabler:chevrons-left", label: "First page", target: 1, disabled: page <= 1 },
              { icon: "tabler:chevron-left", label: "Previous page", target: page - 1, disabled: page <= 1 },
            ].map((b) => (
              <button
                key={b.label}
                type="button"
                aria-label={b.label}
                title={b.label}
                disabled={loading || b.disabled}
                onClick={() => setPage(Math.max(1, b.target))}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-emerald-50 hover:text-emerald-800 disabled:opacity-40 disabled:hover:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
              >
                <Icon icon={b.icon} className="h-4 w-4" />
              </button>
            ))}

            <span className="px-2 font-medium">
              Page{" "}
              <span className="font-bold text-emerald-800 dark:text-emerald-300">
                {Math.min(page, totalPages)}
              </span>{" "}
              of {totalPages}
            </span>

            {[
              { icon: "tabler:chevron-right", label: "Next page", target: page + 1, disabled: page >= totalPages },
              { icon: "tabler:chevrons-right", label: "Last page", target: totalPages, disabled: page >= totalPages },
            ].map((b) => (
              <button
                key={b.label}
                type="button"
                aria-label={b.label}
                title={b.label}
                disabled={loading || b.disabled}
                onClick={() => setPage(Math.min(totalPages, b.target))}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-emerald-50 hover:text-emerald-800 disabled:opacity-40 disabled:hover:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
              >
                <Icon icon={b.icon} className="h-4 w-4" />
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* Customisation modal                                                */}
      {/* ------------------------------------------------------------------ */}

      <CustomisationModal
        key={`${isModalOpen}-${columns.length}`}
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        columns={columns}
        onSave={async (updatedCols) => {
          await columnsConfigApi.save(moduleKey, updatedCols);
          setColumns(
            [...updatedCols].sort((a, b) => a.columnOrder - b.columnOrder),
          );
          setIsModalOpen(false);
        }}
        onResetDefault={async () => {
          const defaultConfig = await columnsConfigApi.reset(moduleKey);
          setColumns(
            [...defaultConfig].sort((a, b) => a.columnOrder - b.columnOrder),
          );
          setIsModalOpen(false);
        }}
      />
    </div>
  );
}
{/* <div className="flex flex-col sm:flex-row items-center justify-between bg-emerald-950 px-3 py-2 text-emerald-100 border-b border-emerald-900 gap-2">
        <div className="flex items-center gap-1.5 w-full">
          // Search
          <div className="relative w-full max-w-md">
            <input
              type="text"
              placeholder="Search current page data..."
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              className="w-full rounded-md bg-emerald-900/60 border border-emerald-700/50 px-3 py-1.5 pl-8 text-xs text-emerald-100 placeholder-emerald-400/70 outline-none focus:border-emerald-400 focus:ring-1 focus:ring-emerald-400"
            />

            // Active / Inactive Filter
            <div className="flex items-center gap-1 shrink-0 rounded-md border border-emerald-700/50 bg-emerald-900/60 p-1">
              <button
                type="button"
                aria-pressed={statusFilter === "active"}
                disabled={loading && statusFilter === "active"}
                onClick={() => handleStatusChange("active")}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  statusFilter === "active"
                    ? "bg-emerald-500 text-white"
                    : "text-emerald-200 hover:bg-emerald-800"
                }`}
              >
                Active
              </button>

              <button
                type="button"
                aria-pressed={statusFilter === "inactive"}
                disabled={loading && statusFilter === "inactive"}
                onClick={() => handleStatusChange("inactive")}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  statusFilter === "inactive"
                    ? "bg-amber-500 text-white"
                    : "text-emerald-200 hover:bg-emerald-800"
                }`}
              >
                Inactive
              </button>
            </div>

            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-emerald-400">
              🔍
            </span>

            {globalSearch && (
              <button
                type="button"
                onClick={() => setGlobalSearch("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-emerald-400 hover:text-white"
              >
                ✕
              </button>
            )}
          </div>

          // Customize
          <button
            type="button"
            onClick={() => setIsModalOpen(true)}
            className="p-1.5 rounded-md bg-emerald-900/60 hover:bg-emerald-800 text-emerald-200 border border-emerald-700/50 transition-colors shrink-0"
          >
            ⚙️ Customise Table
          </button>

          //Filters
          <button
            type="button"
            onClick={() => setShowFilters((previous) => !previous)}
            className={`relative p-1.5 rounded-md transition-colors border shrink-0 ${
              showFilters
                ? "bg-emerald-700 text-white border-emerald-500"
                : "bg-emerald-900/60 hover:bg-emerald-800 text-emerald-200 border border-emerald-700/50"
            }`}
          >
            🔻 Column Filters
          </button>

          // Clear Filters
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="flex items-center gap-1 text-[11px] font-semibold bg-rose-950/80 hover:bg-rose-900 text-rose-200 px-2.5 py-1 rounded-md border border-rose-800/80 transition-colors shrink-0"
            >
              ✕ Clear ({activeFilterCount})
            </button>
          )}
        </div>

        // Selection count 
        <div className="text-xs text-emerald-300 font-medium self-end sm:self-auto whitespace-nowrap">
          {enableRowSelection && selectedIds.size > 0 && (
            <>{selectedIds.size} selected</>
          )}
        </div>
      </div> */}