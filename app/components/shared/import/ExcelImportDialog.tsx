// app/components/shared/import/ExcelImportDialog.tsx
// One import dialog for every Excel import in the app (data migration, order lines, …).
// Steps: get the template → choose the filled-in file → check it → import with a progress bar.
// While importing, the dialog can't be closed and the rest of the page can't be used.

"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@iconify/react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { ACCEPTED_FILES, checkRows, downloadProblemRows, downloadTemplate, readImportFile } from "@/lib/import/excel";
import type { ImportOutcome, ImportRow, ImportRowProblem, ImportRunner, ImportTemplate } from "@/types/import";

type Step =
  | { name: "pick"; error?: string }
  | { name: "reading"; fileName: string }
  | { name: "check"; fileName: string; rows: ImportRow[]; problems: ImportRowProblem[]; missingColumns: string[]; extraColumns: string[] }
  | { name: "importing"; total: number; done: number }
  | { name: "done"; allRows: ImportRow[]; outcome: ImportOutcome; skipped: ImportRowProblem[] }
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
}

const STEPS = ["Get the template", "Fill it in", "Choose the file", "Import"];

export default function ExcelImportDialog({
  open,
  onClose,
  title,
  subtitle,
  template,
  onImport,
  canImport = true,
  maxRows = 5000,
}: ExcelImportDialogProps) {
  const [step, setStep] = useState<Step>({ name: "pick" });
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const busy = step.name === "importing" || step.name === "reading";

  // Leaving or reloading the page mid-import would cut it off half way: ask the browser to warn.
  useEffect(() => {
    if (step.name !== "importing") return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [step.name]);

  // Closing resets it, so the next time it opens it starts at the beginning.
  const finish = () => {
    setStep({ name: "pick" });
    onClose();
  };

  const close = () => {
    if (!busy) finish();
  };

  async function choose(file: File | undefined) {
    if (!file || !canImport) return;
    setStep({ name: "reading", fileName: file.name });

    const read = await readImportFile(file, template);
    if (!read.ok) return setStep({ name: "pick", error: read.message });
    if (!read.rows.length) return setStep({ name: "pick", error: "There are no rows to import under the headers. Fill in at least one row." });
    if (read.rows.length > maxRows) {
      return setStep({ name: "pick", error: `That file has ${read.rows.length.toLocaleString()} rows. Please split it into files of up to ${maxRows.toLocaleString()} rows.` });
    }

    setStep({
      name: "check",
      fileName: file.name,
      rows: read.rows,
      problems: read.missingColumns.length ? [] : checkRows(read.rows, template),
      missingColumns: read.missingColumns,
      extraColumns: read.extraColumns,
    });
  }

  async function runImport(rows: ImportRow[], skipped: ImportRowProblem[], allRows: ImportRow[]) {
    setStep({ name: "importing", total: rows.length, done: 0 });
    try {
      const outcome = await onImport(rows, (done) =>
        setStep((s) => (s.name === "importing" ? { ...s, done: Math.min(done, s.total) } : s)),
      );
      setStep({ name: "done", allRows, outcome, skipped });
    } catch (e) {
      setStep({ name: "failed", message: e instanceof Error ? e.message : "Something went wrong while importing." });
    }
  }

  // 0–1 (get and fill the template) happen outside the app, so the dialog opens on "Choose the file".
  const activeStep = step.name === "pick" || step.name === "reading" || step.name === "check" ? 2 : step.name === "done" ? 4 : 3;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent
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
          {canImport && step.name !== "importing" && (
            <button
              type="button"
              onClick={() => downloadTemplate(template)}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Icon icon="solar:download-minimalistic-linear" className="text-base" />
              Download Template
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
              onImport={(rows, skipped) => void runImport(rows, skipped, step.rows)}
            />
          )}

          {step.name === "importing" && <ImportingStep done={step.done} total={step.total} />}

          {step.name === "done" && (
            <DoneStep
              step={step}
              template={template}
              onAgain={() => setStep({ name: "pick" })}
              onClose={finish}
            />
          )}

          {step.name === "failed" && (
            <div className="space-y-4">
              <ErrorNote message={step.message} />
              <p className="text-xs text-slate-500">Rows already brought in stay in. Fix the problem and import the file again – rows that are already in are matched, not doubled.</p>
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
  return (
    <details className="group rounded-lg border border-slate-200 dark:border-slate-800">
      <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
        <span className="inline-flex items-center gap-2">
          <Icon icon="solar:document-text-linear" className="text-base text-emerald-600" />
          What goes in the file ({template.columns.length} columns,{" "}
          {template.columns.filter((c) => c.required).length} must be filled in)
        </span>
        <Icon icon="solar:alt-arrow-down-linear" className="transition-transform group-open:rotate-180" />
      </summary>
      <div className="max-h-56 overflow-y-auto border-t border-slate-100 dark:border-slate-800">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-slate-50 text-slate-500 dark:bg-slate-900">
            <tr>
              <th className="px-3 py-1.5 font-semibold">Column</th>
              <th className="px-3 py-1.5 font-semibold">Example</th>
              <th className="px-3 py-1.5 font-semibold">Notes</th>
            </tr>
          </thead>
          <tbody>
            {template.columns.map((c) => (
              <tr key={c.label} className="border-t border-slate-100 dark:border-slate-800">
                <td className="px-3 py-1.5 font-medium text-slate-800 dark:text-slate-200">
                  {c.label}
                  {c.required && <span className="ml-1 text-red-500" title="Must be filled in">*</span>}
                </td>
                <td className="px-3 py-1.5 text-slate-500">{c.example || "–"}</td>
                <td className="px-3 py-1.5 text-slate-500">{c.hint ?? ""}</td>
              </tr>
            ))}
          </tbody>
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
  onImport: (rows: ImportRow[], skipped: ImportRowProblem[]) => void;
}) {
  const bad = new Set(step.problems.map((p) => p.rowNumber));
  const good = step.rows.filter((r) => !bad.has(r.rowNumber));
  const previewColumns = template.columns.slice(0, 5);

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
      <FileLine fileName={step.fileName} rows={step.rows.length} />

      <div className="grid grid-cols-2 gap-3">
        <Stat icon="solar:check-circle-bold" tone="good" value={good.length} label="rows ready to import" />
        <Stat icon="solar:danger-triangle-bold" tone={bad.size ? "bad" : "muted"} value={bad.size} label="rows need fixing" />
      </div>

      {step.extraColumns.length > 0 && (
        <p className="text-xs text-slate-500">
          Ignored columns we don&apos;t use: {step.extraColumns.join(", ")}.
        </p>
      )}

      {step.problems.length > 0 && (
        <div className="rounded-lg border border-red-200 dark:border-red-900/50">
          <div className="flex items-center justify-between gap-2 border-b border-red-100 bg-red-50 px-3 py-2 dark:border-red-900/50 dark:bg-red-950/30">
            <span className="text-xs font-semibold text-red-700 dark:text-red-300">These rows need fixing</span>
            <button
              type="button"
              onClick={() => downloadProblemRows(template, step.rows, step.problems)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 underline-offset-2 hover:underline dark:text-red-300"
            >
              <Icon icon="solar:download-minimalistic-linear" />
              Download them to fix
            </button>
          </div>
          <ul className="max-h-40 overflow-y-auto text-xs">
            {step.problems.slice(0, 100).map((p) => (
              <li key={p.rowNumber} className="flex gap-3 border-t border-red-50 px-3 py-1.5 first:border-t-0 dark:border-red-950">
                <span className="w-14 shrink-0 font-semibold text-slate-600 dark:text-slate-300">Row {p.rowNumber}</span>
                <span className="text-slate-600 dark:text-slate-400">{p.message}</span>
              </li>
            ))}
            {step.problems.length > 100 && (
              <li className="px-3 py-1.5 text-slate-500">…and {step.problems.length - 100} more. Download them to see all.</li>
            )}
          </ul>
        </div>
      )}

      {good.length > 0 && (
        <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
          <div className="border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
            First rows we will import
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
                {good.slice(0, 5).map((r) => (
                  <tr key={r.rowNumber} className="border-t border-slate-100 dark:border-slate-800">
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
        <SecondaryButton onClick={onBack}>Choose another file</SecondaryButton>
        <PrimaryButton disabled={!good.length} onClick={() => onImport(good, step.problems)}>
          <Icon icon="solar:upload-minimalistic-linear" className="text-base" />
          {bad.size ? `Import the ${good.length.toLocaleString()} good rows` : `Import ${good.length.toLocaleString()} ${good.length === 1 ? "row" : "rows"}`}
        </PrimaryButton>
      </div>
    </div>
  );
}

function ImportingStep({ done, total }: { done: number; total: number }) {
  const percent = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="space-y-4 py-4 text-center" aria-live="polite">
      <Icon icon="svg-spinners:ring-resize" className="mx-auto text-4xl text-emerald-600" />
      <div>
        <p className="text-base font-semibold text-slate-800 dark:text-slate-100">Importing your rows…</p>
        <p className="mt-1 text-xs text-slate-500">
          {done.toLocaleString()} of {total.toLocaleString()} done
        </p>
      </div>
      <div className="mx-auto h-3 w-full max-w-md overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-emerald-600 transition-[width] duration-300" style={{ width: `${percent}%` }} />
      </div>
      <p className="text-sm font-bold text-emerald-700 dark:text-emerald-400">{percent}%</p>
      <p className="mx-auto flex max-w-md items-center justify-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
        <Icon icon="solar:lock-keyhole-minimalistic-linear" className="shrink-0 text-base" />
        Please keep this window open. Everything else is paused until it finishes.
      </p>
    </div>
  );
}

function DoneStep({
  step,
  template,
  onAgain,
  onClose,
}: {
  step: Extract<Step, { name: "done" }>;
  template: ImportTemplate;
  onAgain: () => void;
  onClose: () => void;
}) {
  const leftOut = [...step.skipped, ...step.outcome.failed];
  return (
    <div className="space-y-4 py-2">
      <div className="text-center">
        <Icon icon={leftOut.length ? "solar:check-circle-linear" : "solar:check-circle-bold"} className="mx-auto text-5xl text-emerald-600" />
        <p className="mt-2 text-lg font-bold text-slate-800 dark:text-slate-100">
          Import finished
        </p>
        <p className="text-sm text-slate-500">
          {step.outcome.imported.toLocaleString()} {step.outcome.imported === 1 ? "row" : "rows"} imported
          {leftOut.length ? `, ${leftOut.length.toLocaleString()} left out` : ""}.
        </p>
      </div>

      {leftOut.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
          <span>{leftOut.length.toLocaleString()} rows were left out. Download them, fix them and import that file.</span>
          <button
            type="button"
            onClick={() => downloadProblemRows(template, step.allRows, leftOut)}
            className="inline-flex items-center gap-1 font-semibold underline-offset-2 hover:underline"
          >
            <Icon icon="solar:download-minimalistic-linear" />
            Download rows to fix
          </button>
        </div>
      )}

      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
        <SecondaryButton onClick={onAgain}>Import another file</SecondaryButton>
        <PrimaryButton onClick={onClose}>Done</PrimaryButton>
      </div>
    </div>
  );
}

function FileLine({ fileName, rows }: { fileName: string; rows: number }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800">
      <Icon icon="vscode-icons:file-type-excel" className="text-2xl" />
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{fileName}</p>
        <p className="text-xs text-slate-500">{rows.toLocaleString()} {rows === 1 ? "row" : "rows"} found</p>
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
