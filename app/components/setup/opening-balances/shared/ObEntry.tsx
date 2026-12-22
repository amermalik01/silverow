// app/components/setup/opening-balances/shared/ObEntry.tsx
// Entry screen shared by the five opening balance tabs: add several lines at once or
// change one open line, then Save Draft or Save & Post (General Journal look).

"use client";

import { useMemo, useState, type ComponentType, type ReactNode } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { DatePicker } from "@/components/ui/date-picker";
import { GeneralConfirmModal } from "@/app/components/shared/modals/GeneralConfirmModal";
import { useFinanceAccess } from "@/app/components/finance/hooks/useFinanceAccess";

import { apiJson, btnOutline, card, datePickerCls, labelCls, parseYmd, SectionIcon, ymdLocal } from "./ob-ui";

export type ObLine = { key: string; id?: string };

export type CellApi<L> = {
  update: (patch: Partial<L>) => void;
  readOnly: boolean;
  /** The line's problem, once the user tried to save. */
  problem: string | null;
  openPicker: (kind: string) => void;
};

export type EntryColumn<L> = {
  label: string;
  className?: string;
  align?: "left" | "right" | "center";
  cell: (line: L, api: CellApi<L>) => ReactNode;
};

export type Picker = { kind: string; key: string } | null;

export type PickerProps<L> = {
  picker: Picker;
  lines: L[];
  close: () => void;
  update: (key: string, patch: Partial<L>) => void;
};

export type AddControlsProps<L> = { add: (lines: L[]) => void; disabled: boolean };

export type SummaryItem = { label: string; value: ReactNode; strong?: boolean };

export type ObEntryProps<L extends ObLine> = {
  title: string;
  subtitle: string;
  icon: string;
  noun: string;
  apiBase: string;
  /** Change this saved, open line (instead of adding new lines). */
  editLine?: L | null;
  editDate?: string;
  editLabel?: string;
  /** "Add Line" button (lines without a lookup, e.g. G/L accounts). */
  makeLine?: () => L;
  /** Extra add buttons (customer / item lookups…). */
  AddControls?: ComponentType<AddControlsProps<L>>;
  /** Lookups opened from a line. */
  Pickers?: ComponentType<PickerProps<L>>;
  columns: EntryColumn<L>[];
  problem: (line: L) => string | null;
  toPayload: (line: L, postingDate: string) => Record<string, unknown>;
  summary: (lines: L[]) => SummaryItem[];
  /** Blocks "Save & Post" (e.g. the lines don't balance). */
  postProblem?: (lines: L[]) => string | null;
  sideNote?: ReactNode;
  /** Show "Save & Post" (default true). */
  allowPost?: boolean;
  emptyText: string;
  minWidth?: number;
  onClose: (saved: boolean) => void;
};

export default function ObEntry<L extends ObLine>(props: ObEntryProps<L>) {
  const {
    title,
    subtitle,
    icon,
    noun,
    apiBase,
    editLine,
    editDate,
    editLabel,
    makeLine,
    AddControls,
    Pickers,
    columns,
    problem,
    toPayload,
    summary,
    postProblem,
    sideNote,
    allowPost = true,
    emptyText,
    minWidth = 1100,
    onClose,
  } = props;

  const access = useFinanceAccess("opening_balance");
  const editing = Boolean(editLine?.id);
  const canSave = editing ? access.canEdit : access.canCreate;
  const readOnly = !canSave;

  const [lines, setLines] = useState<L[]>(() => (editLine ? [editLine] : makeLine ? [makeLine()] : []));
  const [postingDate, setPostingDate] = useState<Date | undefined>(() => parseYmd(editDate) ?? new Date());
  const [picker, setPicker] = useState<Picker>(null);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState<"draft" | "post" | null>(null);
  const [confirmPost, setConfirmPost] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const updateLine = (key: string, patch: Partial<L>) => setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const addLines = (more: L[]) => setLines((prev) => [...prev.filter((l) => !isBlank(l, makeLine)), ...more]);
  const removeLine = (key: string) => setLines((prev) => prev.filter((l) => l.key !== key));

  const problems = useMemo(() => new Map(lines.map((l) => [l.key, problem(l)])), [lines, problem]);
  const items = useMemo(() => summary(lines), [lines, summary]);
  const firstProblem = () => {
    if (!postingDate) return "Choose the posting date.";
    if (!lines.length) return `Add at least one line.`;
    const idx = lines.findIndex((l) => problems.get(l.key));
    return idx >= 0 ? `${lines.length > 1 ? `Line ${idx + 1}: ` : ""}${problems.get(lines[idx].key)}` : null;
  };

  const save = async (andPost: boolean) => {
    setSubmitted(true);
    setError(null);
    const issue = firstProblem() ?? (andPost ? (postProblem?.(lines) ?? null) : null);
    if (issue) {
      setError(issue);
      toast.error(issue);
      setConfirmPost(false);
      return;
    }
    const date = ymdLocal(postingDate as Date);
    setSaving(andPost ? "post" : "draft");

    let ids: string[] = [];
    try {
      if (editing) {
        await apiJson(`${apiBase}/${editLine!.id}`, { method: "PUT", body: JSON.stringify(toPayload(lines[0], date)) });
        ids = [editLine!.id as string];
      } else {
        const json = await apiJson<{ data?: Array<{ id?: string }> }>(apiBase, {
          method: "POST",
          body: JSON.stringify({ lines: lines.map((l) => toPayload(l, date)) }),
        });
        ids = (json.data ?? []).map((r) => String(r.id ?? "")).filter(Boolean);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "The opening balances could not be saved.";
      setError(message);
      toast.error(message);
      setSaving(null);
      setConfirmPost(false);
      return;
    }

    if (!andPost) {
      toast.success(editing ? `The ${noun} was updated.` : `${ids.length} ${noun} line${ids.length === 1 ? "" : "s"} saved as open.`);
      setSaving(null);
      onClose(true);
      return;
    }

    try {
      const json = await apiJson<{ message?: string }>(`${apiBase}/post`, { method: "POST", body: JSON.stringify({ ids }) });
      toast.success(json.message || "Posted.");
    } catch (err) {
      toast.error(`Saved as open, but not posted: ${err instanceof Error ? err.message : "posting failed."}`);
    }
    setSaving(null);
    setConfirmPost(false);
    onClose(true);
  };

  const busy = Boolean(saving);

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex-1 space-y-5 pb-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={() => onClose(false)}
              disabled={busy}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              title="Back to the list"
              aria-label="Back to the list"
            >
              <Icon icon="tabler:arrow-left" className="h-5 w-5" />
            </button>
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-sm">
              <Icon icon={icon} className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white">{title}</h2>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-950/50 dark:text-amber-400">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                  {editing ? `Open${editLabel ? ` · ${editLabel}` : ""}` : "New"}
                </span>
              </div>
              <p className="text-sm text-emerald-800/80 dark:text-emerald-300/80">{subtitle}</p>
            </div>
          </div>
        </div>

        {error && (
          <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">
            <Icon icon="tabler:alert-circle" className="mt-0.5 h-4.5 w-4.5 shrink-0" />
            <span className="flex-1">{error}</span>
            <button type="button" onClick={() => setError(null)} aria-label="Dismiss">
              <Icon icon="tabler:x" className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0 space-y-5">
            {/* Details */}
            <section className={`${card} grid gap-4 p-5 md:grid-cols-2`}>
              <div>
                <label className={labelCls}>
                  Posting Date <span className="text-rose-500">*</span>
                </label>
                <DatePicker
                  value={postingDate}
                  onChange={setPostingDate}
                  disabled={readOnly || busy}
                  className={`${datePickerCls} ${submitted && !postingDate ? "border-rose-400" : ""}`}
                />
                {submitted && !postingDate && <p className="mt-1 text-[11px] font-medium text-rose-600">Choose the posting date.</p>}
              </div>
              <div className="flex items-end">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Use the day before go-live. {editing ? "" : "Every line on this screen is saved with this date."}
                </p>
              </div>
            </section>

            {/* Lines */}
            <section className={card}>
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div className="flex items-center gap-3">
                  <SectionIcon icon="tabler:layout-grid" />
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">Opening Balance Lines</h3>
                    <p className="text-xs text-emerald-800/80 dark:text-emerald-300/80">
                      {editing ? `Change this ${noun}.` : `${lines.length} line${lines.length === 1 ? "" : "s"}`}
                    </p>
                  </div>
                </div>
                {!readOnly && !editing && (
                  <div className="flex flex-wrap items-center gap-2">
                    {AddControls && <AddControls add={addLines} disabled={busy} />}
                    {makeLine && (
                      <button type="button" onClick={() => setLines((prev) => [...prev, makeLine()])} disabled={busy} className={btnOutline}>
                        <Icon icon="tabler:plus" className="h-4 w-4" />
                        Add Line
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="overflow-x-auto px-2 pb-2">
                <table className="w-full border-separate border-spacing-0 text-sm" style={{ minWidth }}>
                  <thead>
                    <tr className="bg-emerald-800 text-left text-[13px] font-semibold text-white dark:bg-emerald-900">
                      {columns.map((c, i) => (
                        <th
                          key={c.label}
                          className={`px-3 py-3 ${i === 0 ? "rounded-l-lg pl-4" : ""} ${c.align === "right" ? "text-right" : c.align === "center" ? "text-center" : ""} ${
                            c.className ?? ""
                          }`}
                        >
                          {c.label}
                        </th>
                      ))}
                      <th className="w-14 rounded-r-lg px-3 py-3 text-center">{readOnly || editing ? "" : "Remove"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.length === 0 ? (
                      <tr>
                        <td colSpan={columns.length + 1} className="py-14 text-center">
                          <Icon icon="tabler:table-plus" className="mx-auto h-8 w-8 text-slate-300" />
                          <p className="mt-2 text-sm text-slate-500">{emptyText}</p>
                        </td>
                      </tr>
                    ) : (
                      lines.map((l) => {
                        const p = submitted ? (problems.get(l.key) ?? null) : null;
                        const api: CellApi<L> = {
                          update: (patch) => updateLine(l.key, patch),
                          readOnly: readOnly || busy,
                          problem: p,
                          openPicker: (kind) => setPicker({ kind, key: l.key }),
                        };
                        return (
                          <tr key={l.key} className="align-top even:bg-slate-50/70 dark:even:bg-slate-900/40">
                            {columns.map((c, i) => (
                              <td key={c.label} className={`px-2 pb-1.5 pt-2.5 ${i === 0 ? "pl-2" : ""} ${c.className ?? ""}`}>
                                {c.cell(l, api)}
                                {i === 0 && p && <p className="mt-1 text-[11px] font-medium text-rose-600">{p}</p>}
                              </td>
                            ))}
                            <td className="px-2 pb-1.5 pt-2.5 text-center">
                              {!readOnly && !editing && (
                                <button
                                  type="button"
                                  onClick={() => removeLine(l.key)}
                                  disabled={busy}
                                  aria-label="Remove line"
                                  title="Remove line"
                                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-emerald-700 transition hover:bg-rose-50 hover:text-rose-600 dark:text-emerald-400 dark:hover:bg-rose-950/40"
                                >
                                  <Icon icon="tabler:trash" className="h-5 w-5" />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {/* Side column */}
          <aside className="space-y-5">
            <section className={`${card} p-5`}>
              <div className="mb-4 flex items-center gap-2.5">
                <Icon icon="tabler:file-analytics" className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Summary</h3>
              </div>
              <dl className="space-y-3 text-sm">
                {items.map((s) => (
                  <div
                    key={s.label}
                    className={`flex items-center justify-between gap-3 ${s.strong ? "border-t border-slate-200 pt-3 font-bold dark:border-slate-800" : ""}`}
                  >
                    <dt className={s.strong ? "text-slate-900 dark:text-white" : "text-emerald-800/80 dark:text-emerald-300/80"}>{s.label}</dt>
                    <dd className="text-right font-semibold tabular-nums text-slate-900 dark:text-white">{s.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
            {sideNote && (
              <section className={`${card} p-5 text-sm text-slate-600 dark:text-slate-300`}>
                <div className="mb-2 flex items-center gap-2.5">
                  <Icon icon="tabler:info-circle" className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">How it posts</h3>
                </div>
                {sideNote}
              </section>
            )}
          </aside>
        </div>
      </div>

      {/* Footer actions */}
      <div className="sticky bottom-0 z-20 mt-auto rounded-2xl border border-slate-200 bg-white/95 px-4 py-3 shadow-[0_-4px_16px_-8px_rgba(15,23,42,0.15)] backdrop-blur dark:border-slate-800 dark:bg-[#0d1117]/95">
        <div className="flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => onClose(false)}
            disabled={busy}
            className="inline-flex h-11 items-center rounded-xl border border-slate-200 bg-white px-6 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {readOnly ? "Back" : "Cancel"}
          </button>
          {!readOnly && (
            <button
              type="button"
              onClick={() => void save(false)}
              disabled={busy || lines.length === 0}
              className="inline-flex h-11 items-center gap-2 rounded-xl border border-emerald-600 bg-white px-5 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 disabled:opacity-50 dark:bg-slate-900 dark:text-emerald-300"
            >
              <Icon icon={saving === "draft" ? "tabler:loader-2" : "tabler:device-floppy"} className={`h-5 w-5 ${saving === "draft" ? "animate-spin" : ""}`} />
              {editing ? "Save Changes" : "Save Draft"}
            </button>
          )}
          {!readOnly && allowPost && access.canPost && (
            <button
              type="button"
              onClick={() => {
                setSubmitted(true);
                const issue = firstProblem() ?? postProblem?.(lines) ?? null;
                if (issue) {
                  setError(issue);
                  toast.error(issue);
                  return;
                }
                setConfirmPost(true);
              }}
              disabled={busy || lines.length === 0}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-700 to-emerald-800 px-6 text-sm font-semibold text-white shadow-sm transition hover:from-emerald-800 hover:to-emerald-900 disabled:opacity-50"
            >
              <Icon icon={saving === "post" ? "tabler:loader-2" : "tabler:check"} className={`h-5 w-5 ${saving === "post" ? "animate-spin" : ""}`} />
              Save &amp; Post
            </button>
          )}
        </div>
      </div>

      {Pickers && <Pickers picker={picker} lines={lines} close={() => setPicker(null)} update={updateLine} />}

      <GeneralConfirmModal
        isOpen={confirmPost}
        title="Post Opening Balances"
        message={
          <span>
            Save and post <strong>{lines.length}</strong> {noun} line{lines.length === 1 ? "" : "s"} to the ledger? Posted lines can&apos;t be changed or deleted.
          </span>
        }
        onConfirm={() => void save(true)}
        onCancel={() => !busy && setConfirmPost(false)}
        loading={saving === "post"}
      />
    </div>
  );
}

/** An untouched starter line (replaced when lines are added from a lookup). */
function isBlank<L extends ObLine>(line: L, makeLine?: () => L): boolean {
  if (!makeLine || line.id) return false;
  const fresh = makeLine() as Record<string, unknown>;
  return Object.entries(line as Record<string, unknown>).every(([k, v]) => k === "key" || fresh[k] === v);
}
