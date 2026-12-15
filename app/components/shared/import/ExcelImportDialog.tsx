// app/components/shared/import/ExcelImportDialog.tsx
// One import dialog for every Excel import in the app (data migration, order lines, …).
// Steps: get the template → choose the filled-in file → check it → import with a progress bar.
// Imports are all-or-nothing: if any row can't be saved, or the person cancels, nothing is saved.
// While importing, everything else is locked – the only thing that can be done is cancel.

"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@iconify/react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { allColumns, rowList, sheetOf } from "@/lib/import/check";
import {
  ACCEPTED_FILES,
  checkRows,
  downloadRowsToFix,
  downloadTemplate,
  hasTabs,
  readImportFile,
  rowKey,
  rowName,
  type IgnoredColumn,
} from "@/lib/import/excel";
import type { ImportLists, ImportRow, ImportRowProblem, ImportRunner, ImportTemplate } from "@/types/import";

type Step =
  | { name: "pick"; error?: string }
  | { name: "reading"; fileName: string }
  | {
      name: "check";
      fileName: string;
      rows: ImportRow[];
      problems: ImportRowProblem[];
      missingColumns: string[];
      ignoredColumns: IgnoredColumn[];
      ignoredSheets: string[];
    }
  | { name: "importing"; total: number; done: number; finishing: boolean; confirmCancel: boolean; cancelling: boolean }
  | { name: "done"; imported: number }
  /** Some rows couldn't be saved, so nothing was saved. */
  | { name: "rejected"; rows: ImportRow[]; problems: ImportRowProblem[] }
  | { name: "cancelled" }
  | { name: "failed"; message: string };

export interface ExcelImportDialogProps {
  open: boolean;
  onClose: () => void;
  /** e.g. "Import Customers – Contact". */
  title: string;
  /** Small line under the title, e.g. "PO0050 · Curry". */
  subtitle?: string;
  template: ImportTemplate;
  onImport: ImportRunner;
  canImport?: boolean;
  maxRows?: number;
  /** Your Setup values for the template's dropdowns (sources, currencies, …), fetched when it is downloaded. */
  loadLists?: () => Promise<ImportLists>;
}

const STEPS = ["Get the template", "Fill it in", "Choose the file", "Import"];

/** Keys still allowed while importing, so the Cancel buttons can be reached and pressed. */
const KEYS_ALLOWED_WHILE_IMPORTING = new Set(["Tab", "Enter", " "]);

export default function ExcelImportDialog({
  open,
  onClose,
  title,
  subtitle,
  template,
  onImport,
  canImport = true,
  maxRows = 5000,
  loadLists,
}: ExcelImportDialogProps) {
  const [step, setStep] = useState<Step>({ name: "pick" });
  const [preparing, setPreparing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);

  const importing = step.name === "importing";
  const busy = importing || step.name === "reading";

  // While importing, lock everything else: no leaving the page, no going back, no shortcuts.
  useEffect(() => {
    if (!importing) return;

    const warn = (e: BeforeUnloadEvent) => e.preventDefault();

    const keys = (e: KeyboardEvent) => {
      const inside = dialogRef.current?.contains(e.target as Node) ?? false;
      const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
      if (inside && plain && KEYS_ALLOWED_WHILE_IMPORTING.has(e.key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };

    // The browser's Back button: put this page straight back.
    window.history.pushState({ importLock: true }, "", window.location.href);
    const stayHere = () => window.history.pushState({ importLock: true }, "", window.location.href);

    window.addEventListener("beforeunload", warn);
    window.addEventListener("keydown", keys, true);
    window.addEventListener("popstate", stayHere);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("keydown", keys, true);
      window.removeEventListener("popstate", stayHere);
    };
  }, [importing]);

  // Closing resets it, so the next time it opens it starts at the beginning.
  const finish = () => {
    setStep({ name: "pick" });
    onClose();
  };

  const close = () => {
    if (!busy) finish();
  };

  // Dropdowns of Setup values need them fetched first; without them the template still works, just without those dropdowns.
  async function getTemplate() {
    const needsLists = allColumns(template).some((c) => c.list);
    setPreparing(true);
    try {
      const lists = needsLists && loadLists ? await loadLists().catch(() => ({})) : {};
      downloadTemplate(template, lists);
    } finally {
      setPreparing(false);
    }
  }

  async function choose(file: File | undefined) {
    if (!file || !canImport) return;
    setStep({ name: "reading", fileName: file.name });

    const read = await readImportFile(file, template);
    if (!read.ok) return setStep({ name: "pick", error: read.message });
    if (!read.rows.length && !read.missingColumns.length) {
      return setStep({ name: "pick", error: "There are no rows to import under the headers. Fill in at least one row." });
    }
    if (read.rows.length > maxRows) {
      return setStep({
        name: "pick",
        error: `That file has ${read.rows.length.toLocaleString()} rows, more than the ${maxRows.toLocaleString()} that can go in at once. Please split it into files of up to ${maxRows.toLocaleString()} rows and import them one after another.`,
      });
    }

    setStep({
      name: "check",
      fileName: file.name,
      rows: read.rows,
      problems: read.missingColumns.length ? [] : checkRows(read.rows, template),
      missingColumns: read.missingColumns,
      ignoredColumns: read.ignoredColumns,
      ignoredSheets: read.ignoredSheets,
    });
  }

  async function runImport(rows: ImportRow[]) {
    const controller = new AbortController();
    abort.current = controller;
    setStep({ name: "importing", total: rows.length, done: 0, finishing: false, confirmCancel: false, cancelling: false });

    const update = (change: Partial<Extract<Step, { name: "importing" }>>) =>
      setStep((s) => (s.name === "importing" ? { ...s, ...change } : s));

    try {
      const result = await onImport(rows, {
        progress: (done) => update({ done: Math.min(done, rows.length) }),
        saving: () => update({ finishing: true, confirmCancel: false }),
        signal: controller.signal,
      });
      if (result.status === "imported") setStep({ name: "done", imported: result.imported });
      else if (result.status === "rejected") setStep({ name: "rejected", rows, problems: result.problems });
      else setStep({ name: "cancelled" });
    } catch (e) {
      setStep({ name: "failed", message: e instanceof Error ? e.message : "Something went wrong, so nothing was saved." });
    } finally {
      abort.current = null;
    }
  }

  const cancelImport = () => {
    setStep((s) => (s.name === "importing" && !s.finishing ? { ...s, cancelling: true, confirmCancel: false } : s));
    abort.current?.abort();
  };

  // 0–1 (get and fill the template) happen outside the app, so the dialog opens on "Choose the file".
  const activeStep = step.name === "pick" || step.name === "reading" || step.name === "check" ? 2 : step.name === "done" ? 4 : 3;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent
        ref={dialogRef}
        className={cn("max-h-[90vh] max-w-3xl gap-0 overflow-y-auto p-0", busy && "[&>button:last-child]:hidden")}
        onEscapeKeyDown={(e) => busy && e.preventDefault()}
        onInteractOutside={(e) => busy && e.preventDefault()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-6 pb-4 pt-6 pr-12 dark:border-slate-800">
          <div>
            <DialogTitle className="text-lg font-bold text-slate-900 dark:text-white">{title}</DialogTitle>
            <DialogDescription className="mt-0.5 text-xs text-slate-500">
              {subtitle ?? "Bring your records in from an Excel file."}
            </DialogDescription>
          </div>
          {canImport && !importing && (
            <button
              type="button"
              onClick={() => void getTemplate()}
              disabled={preparing}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-wait disabled:opacity-70"
            >
              <Icon icon={preparing ? "svg-spinners:ring-resize" : "solar:download-minimalistic-linear"} className="text-base" />
              {preparing ? "Preparing…" : "Download Template"}
            </button>
          )}
        </div>

        <div className="space-y-4 px-6 py-5">
          <Stepper active={activeStep} />

          {(step.name === "pick" || step.name === "reading") && (
            <>
              <div
                role="button"
                tabIndex={0}
                aria-disabled={!canImport}
                onClick={() => canImport && !busy && fileInput.current?.click()}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && canImport && fileInput.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (canImport) setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  void choose(e.dataTransfer.files[0]);
                }}
                className={cn(
                  "flex min-h-[170px] flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors",
                  canImport ? "cursor-pointer border-emerald-300 hover:border-emerald-500 hover:bg-emerald-50/50 dark:border-emerald-800 dark:hover:bg-emerald-950/20" : "cursor-not-allowed border-slate-200 opacity-60",
                  dragging && "border-emerald-600 bg-emerald-50 dark:bg-emerald-950/30",
                )}
              >
                {step.name === "reading" ? (
                  <>
                    <Icon icon="svg-spinners:ring-resize" className="text-3xl text-emerald-600" />
                    <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">Reading {step.fileName}…</p>
                  </>
                ) : (
                  <>
                    <Icon icon="vscode-icons:file-type-excel" className="text-4xl" />
                    <p className="text-base font-semibold text-emerald-700 dark:text-emerald-400">
                      {canImport ? "Drag Excel File Here" : "You don't have permission to import here"}
                    </p>
                    {canImport && <p className="text-xs text-slate-500">or click anywhere in this box to choose a file</p>}
                  </>
                )}
              </div>
              <input
                ref={fileInput}
                type="file"
                accept={ACCEPTED_FILES}
                className="hidden"
                onChange={(e) => {
                  void choose(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />

              {step.name === "pick" && step.error && <ErrorNote message={step.error} />}

              <ColumnGuide template={template} />
            </>
          )}

          {step.name === "check" && (
            <CheckStep
              step={step}
              template={template}
              onBack={() => setStep({ name: "pick" })}
              onImport={() => void runImport(step.rows)}
            />
          )}

          {step.name === "importing" && (
            <ImportingStep
              step={step}
              onAskCancel={() => setStep((s) => (s.name === "importing" ? { ...s, confirmCancel: true } : s))}
              onKeepGoing={() => setStep((s) => (s.name === "importing" ? { ...s, confirmCancel: false } : s))}
              onCancel={cancelImport}
            />
          )}

          {step.name === "done" && (
            <DoneStep imported={step.imported} onAgain={() => setStep({ name: "pick" })} onClose={finish} />
          )}

          {step.name === "rejected" && (
            <div className="space-y-4">
              <NothingSaved
                title="Nothing was imported"
                text={`${step.problems.length === 1 ? "1 row" : `${step.problems.length.toLocaleString()} rows`} couldn't be saved, so we undid the whole import – none of the ${step.rows.length.toLocaleString()} rows went in. Fix ${step.problems.length === 1 ? "that row" : "those rows"} in your file and import the whole file again.`}
              />
              <ProblemList template={template} rows={step.rows} problems={step.problems} />
              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                <SecondaryButton onClick={finish}>Close</SecondaryButton>
                <PrimaryButton onClick={() => setStep({ name: "pick" })}>Choose the fixed file</PrimaryButton>
              </div>
            </div>
          )}

          {step.name === "cancelled" && (
            <div className="space-y-4">
              <NothingSaved title="Import cancelled" text="Everything from this import was undone. Nothing was saved." />
              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                <SecondaryButton onClick={finish}>Close</SecondaryButton>
                <PrimaryButton onClick={() => setStep({ name: "pick" })}>Import a file</PrimaryButton>
              </div>
            </div>
          )}

          {step.name === "failed" && (
            <div className="space-y-4">
              <ErrorNote message={step.message} />
              <div className="flex justify-end gap-2">
                <SecondaryButton onClick={finish}>Close</SecondaryButton>
                <PrimaryButton onClick={() => setStep({ name: "pick" })}>Try again</PrimaryButton>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ----------------------------------------------------------------------- pieces */

function Stepper({ active }: { active: number }) {
  return (
    <ol className="grid grid-cols-4 gap-2">
      {STEPS.map((label, i) => (
        <li key={label} className="flex items-center gap-2">
          <span
            className={cn(
              "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold",
              i < active ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400" : i === active ? "bg-emerald-600 text-white ring-4 ring-emerald-100 dark:ring-emerald-900/50" : "bg-slate-100 text-slate-400 dark:bg-slate-800",
            )}
          >
            {i < active ? <Icon icon="solar:check-read-linear" className="text-sm" /> : i + 1}
          </span>
          <span className={cn("text-[11px] leading-tight", i <= active ? "font-semibold text-slate-700 dark:text-slate-200" : "text-slate-400")}>
            {label}
          </span>
        </li>
      ))}
    </ol>
  );
}

function ColumnGuide({ template }: { template: ImportTemplate }) {
  const columns = allColumns(template);
  const tabs = hasTabs(template);
  return (
    <details className="group rounded-lg border border-slate-200 dark:border-slate-800">
      <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
        <span className="inline-flex items-center gap-2">
          <Icon icon="solar:document-text-linear" className="text-base text-emerald-600" />
          What goes in the file ({tabs ? `${template.sheets.length} tabs, ` : ""}
          {columns.length} columns, {columns.filter((c) => c.required).length} must be filled in)
        </span>
        <Icon icon="solar:alt-arrow-down-linear" className="transition-transform group-open:rotate-180" />
      </summary>
      <div className="max-h-72 overflow-y-auto border-t border-slate-100 dark:border-slate-800">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-slate-50 text-slate-500 dark:bg-slate-900">
            <tr>
              <th className="px-3 py-1.5 font-semibold">Column</th>
              <th className="px-3 py-1.5 font-semibold">Example</th>
              <th className="px-3 py-1.5 font-semibold">Description</th>
            </tr>
          </thead>
          {template.sheets.map((sheet) => (
            <tbody key={sheet.name}>
              {tabs && (
                <tr className="border-t border-slate-200 bg-emerald-50/60 dark:border-slate-700 dark:bg-emerald-950/20">
                  <td colSpan={3} className="px-3 py-1.5 font-semibold text-emerald-800 dark:text-emerald-300">
                    {sheet.name} tab{sheet.required ? "" : " (fill in if you have any)"}
                  </td>
                </tr>
              )}
              {sheet.columns.map((c) => (
                <tr key={`${sheet.name}-${c.label}`} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="px-3 py-1.5 font-medium text-slate-800 dark:text-slate-200">
                    {c.label}
                    {c.required && <span className="ml-1 text-red-500" title="Must be filled in">*</span>}
                  </td>
                  <td className="px-3 py-1.5 text-slate-500">{c.example || "–"}</td>
                  <td className="px-3 py-1.5 text-slate-500">
                    {c.hint ?? ""}
                    {c.options && <span className="block text-slate-400">Pick one: {c.options.join(", ")}</span>}
                    {c.list && <span className="block text-slate-400">Pick from the dropdown in the template.</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </details>
  );
}

function CheckStep({
  step,
  template,
  onBack,
  onImport,
}: {
  step: Extract<Step, { name: "check" }>;
  template: ImportTemplate;
  onBack: () => void;
  onImport: () => void;
}) {
  const bad = new Set(step.problems.map(rowKey));
  const tabs = hasTabs(template);
  // Preview the first tab that has rows.
  const previewRows = step.rows.filter((r) => r.sheet === step.rows[0]?.sheet).slice(0, 5);
  const previewColumns = (sheetOf(template, step.rows[0]?.sheet ?? "")?.columns ?? []).slice(0, 5);
  const perTab = template.sheets
    .map((s) => ({ name: s.name, count: step.rows.filter((r) => r.sheet === s.name).length }))
    .filter((t) => t.count > 0);

  if (step.missingColumns.length) {
    return (
      <div className="space-y-4">
        <FileLine fileName={step.fileName} rows={step.rows.length} />
        <ErrorNote
          message={`This file is missing ${step.missingColumns.length === 1 ? "a column" : "columns"} we need: ${step.missingColumns.join(", ")}. Download the template and copy your rows into it.`}
        />
        <div className="flex justify-end">
          <SecondaryButton onClick={onBack}>Choose another file</SecondaryButton>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <FileLine fileName={step.fileName} rows={step.rows.length} tabs={tabs ? perTab : undefined} />

      <div className="grid grid-cols-2 gap-3">
        <Stat icon="solar:check-circle-bold" tone="good" value={step.rows.length - bad.size} label="rows ready to import" />
        <Stat icon="solar:danger-triangle-bold" tone={bad.size ? "bad" : "muted"} value={bad.size} label="rows need fixing" />
      </div>

      {(step.ignoredColumns.length > 0 || step.ignoredSheets.length > 0) && (
        <IgnoredColumns columns={step.ignoredColumns} sheets={step.ignoredSheets} showTab={tabs} />
      )}

      {bad.size > 0 && (
        <>
          <ErrorNote
            message={`Nothing is imported until every row is right. Fix ${bad.size === 1 ? "the row" : `the ${bad.size.toLocaleString()} rows`} below in your file, then choose it again.`}
          />
          <ProblemList template={template} rows={step.rows} problems={step.problems} />
        </>
      )}

      {!bad.size && (
        <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
          <div className="border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
            First rows we will import{tabs && step.rows[0] ? ` – ${step.rows[0].sheet} tab` : ""}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-slate-500">
                <tr>
                  <th className="px-3 py-1.5 font-semibold">Row</th>
                  {previewColumns.map((c) => (
                    <th key={c.label} className="whitespace-nowrap px-3 py-1.5 font-semibold">{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {previewRows.map((r) => (
                  <tr key={rowKey(r)} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="px-3 py-1.5 text-slate-400">{r.rowNumber}</td>
                    {previewColumns.map((c) => (
                      <td key={c.label} className="max-w-[180px] truncate px-3 py-1.5 text-slate-700 dark:text-slate-300">{r.values[c.label] || "–"}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
        <SecondaryButton onClick={onBack}>{bad.size ? "Choose the fixed file" : "Choose another file"}</SecondaryButton>
        {!bad.size && (
          <PrimaryButton onClick={onImport}>
            <Icon icon="solar:upload-minimalistic-linear" className="text-base" />
            Import {step.rows.length.toLocaleString()} {step.rows.length === 1 ? "row" : "rows"}
          </PrimaryButton>
        )}
      </div>
    </div>
  );
}

/** Columns (and tabs) in the file that won't be imported, and which rows have something in them. */
function IgnoredColumns({ columns, sheets, showTab }: { columns: IgnoredColumn[]; sheets: string[]; showTab: boolean }) {
  const many = columns.length + sheets.length > 1;
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
      <p className="flex items-center gap-1.5 font-semibold">
        <Icon icon="solar:info-circle-linear" className="text-sm" />
        {many ? "These won't be imported" : "This won't be imported"} – only the template&apos;s tabs and columns are read:
      </p>
      <ul className="mt-1 space-y-0.5 pl-5">
        {sheets.map((name) => (
          <li key={`tab-${name}`} className="list-disc">
            The &ldquo;{name}&rdquo; tab isn&apos;t in the template, so what is on it will be left behind.
          </li>
        ))}
        {columns.map((c) => (
          <li key={`${c.sheet}-${c.letter}`} className="list-disc">
            {showTab ? `${c.sheet} tab, column ${c.letter}` : `Column ${c.letter}`}
            {c.header ? <> &ldquo;{c.header}&rdquo; isn&apos;t in the template</> : " has no header"}
            {c.rows.length ? `. ${rowList(c.rows)} ${c.rows.length === 1 ? "has" : "have"} something in it that will be left behind.` : "."}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Every row that needs fixing, and a download of the whole file with what to fix on each. */
function ProblemList({ template, rows, problems }: { template: ImportTemplate; rows: ImportRow[]; problems: ImportRowProblem[] }) {
  return (
    <div className="rounded-lg border border-red-200 dark:border-red-900/50">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-red-100 bg-red-50 px-3 py-2 dark:border-red-900/50 dark:bg-red-950/30">
        <span className="text-xs font-semibold text-red-700 dark:text-red-300">
          {problems.length === 1 ? "This row needs fixing" : `These ${problems.length.toLocaleString()} rows need fixing`}
        </span>
        <button
          type="button"
          onClick={() => downloadRowsToFix(template, rows, problems)}
          className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 underline-offset-2 hover:underline dark:text-red-300"
        >
          <Icon icon="solar:download-minimalistic-linear" />
          Download your file with what to fix
        </button>
      </div>
      <ul className="max-h-48 overflow-y-auto text-xs">
        {problems.slice(0, 200).map((p) => (
          <li key={rowKey(p)} className="flex gap-3 border-t border-red-50 px-3 py-1.5 first:border-t-0 dark:border-red-950">
            <span className={cn("shrink-0 font-semibold text-slate-600 dark:text-slate-300", hasTabs(template) ? "w-28" : "w-14")}>
              {rowName(template, p)}
            </span>
            <span className="text-slate-600 dark:text-slate-400">{p.message}</span>
          </li>
        ))}
        {problems.length > 200 && (
          <li className="px-3 py-1.5 text-slate-500">…and {(problems.length - 200).toLocaleString()} more. Download the file to see them all.</li>
        )}
      </ul>
    </div>
  );
}

function ImportingStep({
  step,
  onAskCancel,
  onKeepGoing,
  onCancel,
}: {
  step: Extract<Step, { name: "importing" }>;
  onAskCancel: () => void;
  onKeepGoing: () => void;
  onCancel: () => void;
}) {
  const { done, total, finishing, confirmCancel, cancelling } = step;
  const percent = total ? Math.round((done / total) * 100) : 0;

  const heading = cancelling ? "Cancelling – undoing everything…" : finishing ? "Finishing up…" : "Importing your rows…";

  return (
    <div className="space-y-4 py-4 text-center" aria-live="polite">
      <Icon icon="svg-spinners:ring-resize" className={cn("mx-auto text-4xl", cancelling ? "text-slate-400" : "text-emerald-600")} />
      <div>
        <p className="text-base font-semibold text-slate-800 dark:text-slate-100">{heading}</p>
        <p className="mt-1 text-xs text-slate-500">
          {done.toLocaleString()} of {total.toLocaleString()} done
        </p>
      </div>
      <div className="mx-auto h-3 w-full max-w-md overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <div
          className={cn("h-full rounded-full transition-[width] duration-300", cancelling ? "bg-slate-400" : "bg-emerald-600")}
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="text-sm font-bold text-emerald-700 dark:text-emerald-400">{percent}%</p>

      <p className="mx-auto flex max-w-md items-center justify-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
        <Icon icon="solar:lock-keyhole-minimalistic-linear" className="shrink-0 text-base" />
        Everything else is paused until this finishes. Nothing is saved until every row is in.
      </p>

      {!finishing && !cancelling && (
        confirmCancel ? (
          <div className="mx-auto max-w-md space-y-3 rounded-lg border border-slate-200 px-4 py-3 dark:border-slate-700">
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">Stop and undo this import?</p>
            <p className="text-xs text-slate-500">Rows done so far will be removed. Nothing from this file will be saved.</p>
            <div className="flex justify-center gap-2">
              <SecondaryButton onClick={onKeepGoing}>Keep importing</SecondaryButton>
              <button
                type="button"
                onClick={onCancel}
                className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-900 dark:bg-slate-200 dark:text-slate-900"
              >
                Yes, cancel import
              </button>
            </div>
          </div>
        ) : (
          <SecondaryButton onClick={onAskCancel}>Cancel import</SecondaryButton>
        )
      )}
      {finishing && !cancelling && <p className="text-xs text-slate-500">Saving everything now – this can&apos;t be cancelled any more.</p>}
    </div>
  );
}

function DoneStep({ imported, onAgain, onClose }: { imported: number; onAgain: () => void; onClose: () => void }) {
  return (
    <div className="space-y-4 py-2">
      <div className="text-center">
        <Icon icon="solar:check-circle-bold" className="mx-auto text-5xl text-emerald-600" />
        <p className="mt-2 text-lg font-bold text-slate-800 dark:text-slate-100">Import finished</p>
        <p className="text-sm text-slate-500">
          All {imported.toLocaleString()} {imported === 1 ? "row was" : "rows were"} imported.
        </p>
      </div>

      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
        <SecondaryButton onClick={onAgain}>Import another file</SecondaryButton>
        <PrimaryButton onClick={onClose}>Done</PrimaryButton>
      </div>
    </div>
  );
}

function NothingSaved({ title, text }: { title: string; text: string }) {
  return (
    <div className="text-center">
      <Icon icon="solar:undo-left-round-linear" className="mx-auto text-5xl text-slate-400" />
      <p className="mt-2 text-lg font-bold text-slate-800 dark:text-slate-100">{title}</p>
      <p className="mx-auto max-w-lg text-sm text-slate-500">{text}</p>
    </div>
  );
}

function FileLine({ fileName, rows, tabs }: { fileName: string; rows: number; tabs?: { name: string; count: number }[] }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800">
      <Icon icon="vscode-icons:file-type-excel" className="text-2xl" />
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{fileName}</p>
        <p className="text-xs text-slate-500">
          {rows.toLocaleString()} {rows === 1 ? "row" : "rows"} found
          {tabs?.length ? `: ${tabs.map((t) => `${t.name} ${t.count.toLocaleString()}`).join(", ")}` : ""}
        </p>
      </div>
    </div>
  );
}

function Stat({ icon, tone, value, label }: { icon: string; tone: "good" | "bad" | "muted"; value: number; label: string }) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-lg border px-3 py-2.5",
        tone === "good" && "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-400",
        tone === "bad" && "border-red-200 bg-red-50 text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300",
        tone === "muted" && "border-slate-200 bg-slate-50 text-slate-400 dark:border-slate-800 dark:bg-slate-900",
      )}
    >
      <Icon icon={icon} className="text-2xl" />
      <div>
        <p className="text-xl font-bold leading-none">{value.toLocaleString()}</p>
        <p className="mt-0.5 text-xs">{label}</p>
      </div>
    </div>
  );
}

function ErrorNote({ message }: { message: string }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
      <Icon icon="solar:danger-circle-linear" className="mt-px shrink-0 text-base" />
      {message}
    </div>
  );
}

function PrimaryButton({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {children}
    </button>
  );
}

function SecondaryButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
    >
      {children}
    </button>
  );
}
