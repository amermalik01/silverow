// app/components/setup/opening-balances/shared/ObList.tsx
// Opening balance listing shared by the five opening balance tabs:
// Open / Posted / All tabs, search, totals, row actions and "Post selected".

"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { GeneralConfirmModal } from "@/app/components/shared/modals/GeneralConfirmModal";
import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";
import { useFinanceAccess } from "@/app/components/finance/hooks/useFinanceAccess";

import { apiJson, btnGhost, btnPrimary, card, inputCls, StatusPill } from "./ob-ui";

export type ObRow = {
  id: string;
  status: "Open" | "Posted";
  general_ledger_document_no?: string | null;
};

export type ObColumn<R> = {
  label: string;
  align?: "left" | "right" | "center";
  className?: string;
  render: (row: R) => ReactNode;
};

type StatusTab = "Open" | "Posted" | "All";

/** Top KPI card (same cards as the Items Dashboard). */
export type ObTotal = {
  label: string;
  value: string;
  icon: string;
  /** Small text after the value. */
  sub?: string;
  /** Right-hand note, e.g. "3 posted". */
  aside?: { text: string; hint?: string; tone?: "neutral" | "warn" | "bad" | "good" };
  /** Clicking the card shows this tab. */
  tab?: StatusTab;
};

/** The Open / Posted cards every opening balance list starts with. */
export function statusTotals(rows: ObRow[]): ObTotal[] {
  const open = rows.filter((r) => r.status === "Open").length;
  const posted = rows.length - open;
  return [
    {
      label: "Total Lines",
      value: rows.length.toLocaleString("en-GB"),
      icon: "tabler:list-numbers",
      aside: { text: `${posted.toLocaleString("en-GB")} posted`, tone: posted ? "good" : "neutral" },
      tab: "All",
    },
    {
      label: "Open Lines",
      value: open.toLocaleString("en-GB"),
      icon: "tabler:file-pencil",
      aside: open ? { text: "To post", hint: "Waiting to be posted", tone: "warn" } : { text: "All posted", tone: "good" },
      tab: "Open",
    },
  ];
}

const TABS: { key: StatusTab; label: string; icon: string }[] = [
  { key: "Open", label: "Open", icon: "tabler:file-pencil" },
  { key: "Posted", label: "Posted", icon: "tabler:circle-check" },
  { key: "All", label: "All", icon: "tabler:list-details" },
];

export type ObListProps<R extends ObRow> = {
  title: string;
  subtitle: string;
  icon: string;
  /** e.g. "customer opening balance" */
  noun: string;
  apiBase: string;
  columns: ObColumn<R>[];
  mapRow: (raw: Record<string, unknown>) => R;
  searchText: (row: R) => string;
  totals: (rows: R[]) => ObTotal[];
  /** Why the selected lines can't be posted together (e.g. they don't balance). */
  checkPostTogether?: (rows: R[]) => string | null;
  /** Shown above the table, e.g. how posting works. */
  note?: ReactNode;
  onAdd: () => void;
  onEdit: (row: R) => void;
  /** Bumped by the parent to reload (after a save). */
  reloadKey?: number;
};

export default function ObList<R extends ObRow>(props: ObListProps<R>) {
  const { title, subtitle, icon, noun, apiBase, columns, mapRow, searchText, totals, checkPostTogether, note, onAdd, onEdit, reloadKey } = props;
  const access = useFinanceAccess("opening_balance");

  const [rows, setRows] = useState<R[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<StatusTab>("Open");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [confirm, setConfirm] = useState<{ kind: "post" | "delete"; rows: R[] } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const json = await apiJson<{ data?: unknown }>(apiBase);
      const list = Array.isArray(json.data) ? (json.data as Record<string, unknown>[]) : [];
      setRows(list.map(mapRow));
      setSelected(new Set());
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : `Could not load the ${noun}s.`);
    } finally {
      setLoading(false);
    }
  }, [apiBase, mapRow, noun]);

  useEffect(() => {
    void load();
  }, [load, reload, reloadKey]);

  const counts = useMemo(
    () => ({ Open: rows.filter((r) => r.status === "Open").length, Posted: rows.filter((r) => r.status === "Posted").length, All: rows.length }),
    [rows],
  );

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => (tab === "All" || r.status === tab) && (!q || searchText(r).toLowerCase().includes(q)));
  }, [rows, tab, search, searchText]);

  const selectable = visible.filter((r) => r.status === "Open");
  const selectedRows = rows.filter((r) => selected.has(r.id));
  const allSelected = selectable.length > 0 && selectable.every((r) => selected.has(r.id));
  const kpis = useMemo(() => totals(rows), [totals, rows]);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(selectable.map((r) => r.id)));

  const askPost = (target: R[]) => {
    const problem = checkPostTogether?.(target) ?? null;
    if (problem) {
      toast.error(problem);
      return;
    }
    setConfirm({ kind: "post", rows: target });
  };

  const run = async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      if (confirm.kind === "post") {
        const json = await apiJson<{ message?: string }>(`${apiBase}/post`, {
          method: "POST",
          body: JSON.stringify({ ids: confirm.rows.map((r) => r.id) }),
        });
        toast.success(json.message || "Posted.");
      } else {
        const json = await apiJson<{ message?: string }>(`${apiBase}/${confirm.rows[0].id}`, { method: "DELETE" });
        toast.success(json.message || "Deleted.");
      }
      setConfirm(null);
      setReload((k) => k + 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  const colCount = columns.length + 3;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex items-center gap-3.5">
          <div className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-sm sm:flex">
            <Icon icon={icon} className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-2xl">{title}</h2>
            <p className="text-sm text-emerald-800/80 dark:text-emerald-300/80">{subtitle}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button type="button" onClick={() => setReload((k) => k + 1)} className={btnGhost} title="Reload">
            <Icon icon="tabler:refresh" className={`h-4.5 w-4.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          {access.canCreate && (
            <button type="button" onClick={onAdd} className={btnPrimary}>
              <Icon icon="tabler:plus" className="h-4.5 w-4.5" />
              Add Opening Balances
            </button>
          )}
        </div>
      </div>

      {/* KPI cards (same design as the Items Dashboard) */}
      {kpis.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {kpis.map((k, index) => (
            <KpiCard
              key={k.label}
              tone={KPI_TONE_ORDER[index % KPI_TONE_ORDER.length]}
              icon={k.icon}
              label={k.label}
              value={k.value}
              sub={k.sub}
              aside={k.aside}
              loading={loading && rows.length === 0}
              refreshing={loading && rows.length > 0}
              title={k.tab ? `Show ${k.tab === "All" ? "all" : k.tab.toLowerCase()} lines` : undefined}
              onClick={
                k.tab
                  ? () => {
                      setTab(k.tab as StatusTab);
                      setSelected(new Set());
                    }
                  : undefined
              }
            />
          ))}
        </div>
      )}

      {note && (
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-100 bg-emerald-50/60 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/20 dark:text-emerald-200">
          <Icon icon="tabler:info-circle" className="mt-0.5 h-4.5 w-4.5 shrink-0" />
          <div>{note}</div>
        </div>
      )}

      <div className={`${card} overflow-hidden`}>
        {/* Tabs + search */}
        <div className="flex flex-col gap-3 border-b border-slate-200/90 px-4 pt-2 dark:border-slate-800 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex gap-1">
            {TABS.map((t) => {
              const active = tab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => {
                    setTab(t.key);
                    setSelected(new Set());
                  }}
                  className={`-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-3 text-sm font-semibold transition-colors ${
                    active
                      ? "border-emerald-600 text-emerald-700 dark:border-emerald-500 dark:text-emerald-400"
                      : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800 dark:hover:text-slate-200"
                  }`}
                >
                  <Icon icon={t.icon} className={`h-4.5 w-4.5 ${active ? "text-emerald-600 dark:text-emerald-400" : "text-slate-400"}`} />
                  {t.label}
                  <span
                    className={`rounded-full px-1.5 text-[11px] font-bold ${
                      active ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200" : "bg-slate-100 text-slate-500 dark:bg-slate-800"
                    }`}
                  >
                    {counts[t.key]}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2 pb-2.5">
            {access.canPost && selectedRows.length > 0 && (
              <button type="button" onClick={() => askPost(selectedRows)} className={btnPrimary} disabled={busy}>
                <Icon icon="tabler:check" className="h-4.5 w-4.5" />
                Post Selected ({selectedRows.length})
              </button>
            )}
            <div className="relative w-full sm:w-64">
              <Icon icon="tabler:search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search" className={`${inputCls} pl-9`} />
            </div>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto px-2 py-2">
          <table className="w-full min-w-[960px] border-separate border-spacing-0 text-sm">
            <thead>
              <tr className="bg-emerald-800 text-left text-[13px] font-semibold text-white dark:bg-emerald-900">
                <th className="w-10 rounded-l-lg px-3 py-3">
                  {access.canPost && selectable.length > 0 && (
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleAll}
                      aria-label="Select all open lines"
                      className="h-4 w-4 rounded border-white/40 accent-emerald-500"
                    />
                  )}
                </th>
                {columns.map((c) => (
                  <th
                    key={c.label}
                    className={`px-3 py-3 ${c.align === "right" ? "text-right" : c.align === "center" ? "text-center" : ""} ${c.className ?? ""}`}
                  >
                    {c.label}
                  </th>
                ))}
                <th className="px-3 py-3">Status</th>
                <th className="w-32 rounded-r-lg px-3 py-3 text-center">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={colCount} className="py-16 text-center text-sm text-slate-500">
                    <Icon icon="tabler:loader-2" className="mr-2 inline h-5 w-5 animate-spin text-emerald-600" />
                    Loading...
                  </td>
                </tr>
              ) : loadError ? (
                <tr>
                  <td colSpan={colCount} className="py-14 text-center text-sm">
                    <p className="font-medium text-rose-600">{loadError}</p>
                    <button type="button" onClick={() => setReload((k) => k + 1)} className="mt-2 font-semibold text-emerald-700 underline">
                      Try again
                    </button>
                  </td>
                </tr>
              ) : visible.length === 0 ? (
                <tr>
                  <td colSpan={colCount} className="py-16 text-center">
                    <Icon icon="tabler:file-off" className="mx-auto h-8 w-8 text-slate-300" />
                    <p className="mt-2 text-sm text-slate-500">
                      {search ? "No lines match the search." : tab === "Posted" ? `No posted ${noun}s yet.` : `No ${tab === "Open" ? "open " : ""}${noun}s.`}
                    </p>
                    {access.canCreate && tab !== "Posted" && !search && (
                      <button type="button" onClick={onAdd} className="mt-3 text-sm font-semibold text-emerald-700 hover:underline dark:text-emerald-400">
                        Add opening balances
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                visible.map((r) => {
                  const open = r.status === "Open";
                  return (
                    <tr key={r.id} className={`align-middle even:bg-slate-50/70 dark:even:bg-slate-900/40 ${selected.has(r.id) ? "!bg-emerald-50/70 dark:!bg-emerald-950/30" : ""}`}>
                      <td className="px-3 py-2.5">
                        {open && access.canPost && (
                          <input
                            type="checkbox"
                            checked={selected.has(r.id)}
                            onChange={() => toggle(r.id)}
                            aria-label="Select line"
                            className="h-4 w-4 rounded border-slate-300 accent-emerald-600"
                          />
                        )}
                      </td>
                      {columns.map((c) => (
                        <td
                          key={c.label}
                          className={`px-3 py-2.5 text-slate-700 dark:text-slate-200 ${
                            c.align === "right" ? "text-right tabular-nums" : c.align === "center" ? "text-center" : ""
                          } ${c.className ?? ""}`}
                        >
                          {c.render(r)}
                        </td>
                      ))}
                      <td className="px-3 py-2.5">
                        <StatusPill status={r.status} documentNo={r.general_ledger_document_no} />
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-center gap-1">
                          {open && access.canEdit && (
                            <RowAction icon="tabler:edit" title="Edit" onClick={() => onEdit(r)} />
                          )}
                          {open && access.canPost && (
                            <RowAction icon="tabler:send" title="Post" onClick={() => askPost([r])} />
                          )}
                          {open && access.canDelete && (
                            <RowAction icon="tabler:trash" title="Delete" danger onClick={() => setConfirm({ kind: "delete", rows: [r] })} />
                          )}
                          {!open && <Icon icon="tabler:lock" className="h-4 w-4 text-slate-300" aria-label="Posted lines can't be changed" />}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <GeneralConfirmModal
        isOpen={Boolean(confirm)}
        title={confirm?.kind === "delete" ? "Delete Opening Balance" : "Post Opening Balances"}
        message={
          confirm?.kind === "delete" ? (
            <span>Delete this {noun}? This can&apos;t be undone.</span>
          ) : (
            <span>
              Post <strong>{confirm?.rows.length}</strong> {noun} line{confirm?.rows.length === 1 ? "" : "s"} to the ledger? Posted lines can&apos;t be
              changed or deleted.
            </span>
          )
        }
        onConfirm={() => void run()}
        onCancel={() => !busy && setConfirm(null)}
        loading={busy}
      />
    </div>
  );
}

function RowAction({ icon, title, onClick, danger }: { icon: string; title: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg text-emerald-700 transition dark:text-emerald-400 ${
        danger ? "hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40" : "hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
      }`}
    >
      <Icon icon={icon} className="h-4.5 w-4.5" />
    </button>
  );
}
