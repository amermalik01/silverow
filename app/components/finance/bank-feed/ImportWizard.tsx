// app/components/finance/bank-feed/ImportWizard.tsx
//
// Import a CSV or Excel statement: choose the account and the file, check the columns and the
// transactions it found (already-imported ones are marked and skipped), then import.

"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { EmployeeFormLook } from "@/app/components/hr/employees/profile/profileUi";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { useConfirm } from "@/components/ui/confirm-dialog";
import type { ImportPreview, ImportTemplate, StatementImport } from "@/types/finance/bank-feed";

import TemplateEditor, { BLANK_TEMPLATE } from "./TemplateEditor";
import {
  BANK_FEED_API,
  ErrorNote,
  ModuleHeading,
  Section,
  SignedAmount,
  WarningList,
  cardClass,
  errorText,
  inputClass,
  labelClass,
  money,
  outlineButton,
  shortDate,
  solidButton,
  useFeedAccounts,
} from "./bankFeedUi";

async function postForm<T>(url: string, form: FormData): Promise<T> {
  const res = await fetch(url, { method: "POST", body: form });
  const json: { data?: T; error?: string } = await res.json().catch(() => ({ error: "The server did not answer" }));
  if (!res.ok || json.data === undefined) throw new Error(json.error ?? "Something went wrong");
  return json.data;
}

export default function ImportWizard() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const search = useSearchParams();
  const confirm = useConfirm();
  const { accounts, loaded } = useFeedAccounts();
  const active = accounts.filter((a) => a.is_active);
  const [accountId, setAccountId] = useState(search.get("account") ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [template, setTemplate] = useState<ImportTemplate | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [saveTemplate, setSaveTemplate] = useState(true);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState<"" | "reading" | "importing">("");
  const [error, setError] = useState("");
  const [showAll, setShowAll] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const account = accounts.find((a) => a.id === accountId);

  useEffect(() => {
    if (!accountId && loaded && active.length === 1) setAccountId(active[0].id);
  }, [accountId, loaded, active]);

  const form = (withTemplate: ImportTemplate | null) => {
    const f = new FormData();
    f.set("account_id", accountId);
    if (file) f.set("file", file);
    if (withTemplate) f.set("template", JSON.stringify(withTemplate));
    return f;
  };

  const read = async (t: ImportTemplate | null) => {
    if (!accountId || !file) return;
    setBusy("reading");
    setError("");
    try {
      const p = await postForm<ImportPreview>(`${BANK_FEED_API}/imports/preview`, form(t));
      setPreview(p);
      setTemplate(p.template);
      setSaveTemplate(p.guessed || Boolean(t));
    } catch (err) {
      setPreview(null);
      setError(errorText(err, "Could not read the file"));
      if (!t && !template) setTemplate(account?.import_template ?? null);
    } finally {
      setBusy("");
    }
  };

  useEffect(() => {
    setPreview(null);
    setTemplate(null);
    if (accountId && file) void read(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, file]);

  const doImport = async () => {
    if (!preview || !account) return;
    const ok = await confirm({
      title: `Import ${preview.new_count} transaction${preview.new_count === 1 ? "" : "s"} into ${account.name}?`,
      description: (
        <div className="space-y-1 text-sm">
          <p>
            {shortDate(preview.from)} – {shortDate(preview.to)} · money in {money(preview.total_in, account.currency)} · money out{" "}
            {money(preview.total_out, account.currency)}
          </p>
          {preview.duplicate_count > 0 && <p>{preview.duplicate_count} already imported will be skipped.</p>}
          {preview.skipped_count > 0 && <p>{preview.skipped_count} row(s) without a date or amount are left out.</p>}
          <p>Nothing is posted: the lines are added to match and reconcile.</p>
        </div>
      ),
      confirmLabel: "Import",
    });
    if (!ok) return;
    setBusy("importing");
    setError("");
    try {
      const f = form(template);
      if (saveTemplate) f.set("save_template", "1");
      if (notes.trim()) f.set("notes", notes.trim());
      const saved = await postForm<StatementImport>(`${BANK_FEED_API}/imports`, f);
      toast.success(`${saved.import_no}: ${saved.line_count} transactions imported`);
      router.push(`/${slug}/finance/bank-feed/imports/${saved.id}`);
    } catch (err) {
      setError(errorText(err, "Could not import the statement"));
      setBusy("");
    }
  };

  const lines = preview ? (showAll ? preview.lines : preview.lines.slice(0, 50)) : [];

  return (
    <div className="space-y-4">
      <Breadcrumbs
        items={[
          { label: "Finance" },
          { label: "Bank Feed", href: `/${slug}/finance/bank-feed` },
          { label: "Statement Imports", href: `/${slug}/finance/bank-feed/imports` },
          { label: "Import" },
        ]}
      />
      <ModuleHeading icon="tabler:upload" title="Import Statement" subtitle="Upload a CSV or Excel export of a bank or credit card statement." />

      <section className={`${cardClass} p-5`}>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_2fr]">
          <div>
            <label className={`${labelClass} mb-1 block`}>Account</label>
            <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className={inputClass} disabled={busy !== ""}>
              <option value="">Choose…</option>
              {active.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.account_mask ? ` ${a.account_mask}` : ""}
                </option>
              ))}
            </select>
            {loaded && !active.length && (
              <p className="mt-2 text-xs text-slate-500">
                No bank account is set up for Bank Feed yet.{" "}
                <Link href={`/${slug}/finance/bank-feed/accounts/new`} className="font-semibold text-emerald-700 underline">
                  Set one up
                </Link>
              </p>
            )}
            {account && (
              <p className="mt-2 text-xs text-slate-500">
                {account.import_template ? "Uses the account's saved column layout." : "No saved column layout yet: the columns are recognised from the header row."}
                {account.statement_date && ` Last statement ${shortDate(account.statement_date)}.`}
              </p>
            )}
          </div>
          <div>
            <label className={`${labelClass} mb-1 block`}>Statement file</label>
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={busy !== ""}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f) setFile(f);
              }}
              className="flex w-full items-center gap-3 rounded-xl border-2 border-dashed border-slate-300 px-4 py-5 text-left hover:border-emerald-400 hover:bg-emerald-50/40 dark:border-slate-700"
            >
              <Icon icon={file ? "tabler:file-check" : "tabler:file-upload"} className="shrink-0 text-3xl text-emerald-700" />
              <span>
                <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100">{file ? file.name : "Choose or drop a file"}</span>
                <span className="block text-xs text-slate-500">
                  {file ? `${(file.size / 1024).toFixed(0)} KB · choose another to replace it` : "CSV, XLSX or XLS · up to 10 MB"}
                </span>
              </span>
            </button>
            <input
              ref={fileInput}
              type="file"
              accept=".csv,.txt,.xlsx,.xls,.xlsm,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) setFile(f);
                e.target.value = "";
              }}
            />
          </div>
        </div>
        {busy === "reading" && (
          <p className="mt-3 flex items-center gap-2 text-sm text-slate-500">
            <Icon icon="tabler:loader-2" className="animate-spin" /> Reading the file…
          </p>
        )}
        <div className="mt-3">
          <ErrorNote message={error} />
        </div>
      </section>

      {file && accountId && (preview || template || error) && (
        <EmployeeFormLook>
          <div className="space-y-4">
            {preview?.already_imported && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <Icon icon="tabler:copy" className="text-lg" />
                This exact file was already imported as {preview.already_imported.import_no} on {shortDate(preview.already_imported.created_at.slice(0, 10))}.
              </div>
            )}

            <Section
              title="Columns"
              icon="tabler:columns-3"
              description={preview?.guessed ? "Recognised from the header row: check them." : "The account's column layout."}
              actions={
                <button type="button" onClick={() => void read(template)} disabled={busy !== "" || !template} className={outlineButton}>
                  <Icon icon="tabler:refresh" />
                  Read again
                </button>
              }
            >
              {template ? (
                <TemplateEditor value={template} onChange={setTemplate} headers={preview?.headers ?? []} disabled={busy !== ""} />
              ) : (
                <p className="text-sm text-slate-500">Set the columns below, then read the file again.</p>
              )}
              {!template && (
                <button type="button" className={`${outlineButton} mt-2`} onClick={() => setTemplate(account?.import_template ?? BLANK_TEMPLATE)}>
                  Set the columns
                </button>
              )}
              {preview && preview.sample_rows.length > 0 && (
                <details className="mt-4">
                  <summary className="cursor-pointer text-xs font-semibold text-slate-600">The first rows of the file</summary>
                  <div className="mt-2 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-xs">
                      <tbody>
                        {preview.sample_rows.map((r, i) => (
                          <tr key={i} className="border-t border-slate-100 first:border-0 dark:border-slate-800">
                            <td className="bg-slate-50 px-2 py-1 text-right text-slate-400 dark:bg-slate-800/60">{i + 1}</td>
                            {r.map((c, j) => (
                              <td key={j} className="whitespace-nowrap px-2 py-1 text-slate-700 dark:text-slate-300">
                                {c}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              )}
            </Section>

            {preview && (
              <>
                <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
                  {[
                    { label: "Period", value: `${shortDate(preview.from)} – ${shortDate(preview.to)}` },
                    { label: "New transactions", value: String(preview.new_count), sub: preview.duplicate_count ? `${preview.duplicate_count} already imported` : "none imported before" },
                    { label: "Money in", value: money(preview.total_in, account?.currency) },
                    { label: "Money out", value: money(preview.total_out, account?.currency) },
                    {
                      label: "Statement balance",
                      value: money(preview.closing_balance, account?.currency),
                      sub: preview.opening_balance !== null ? `opening ${money(preview.opening_balance, account?.currency)}` : "no balance column",
                    },
                  ].map((t) => (
                    <div key={t.label} className={`${cardClass} px-4 py-3`}>
                      <p className="text-[11px] text-slate-500">{t.label}</p>
                      <p className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">{t.value}</p>
                      {t.sub && <p className="text-[11px] text-slate-500">{t.sub}</p>}
                    </div>
                  ))}
                </div>

                <WarningList warnings={preview.warnings} />

                <Section title="Transactions Found" icon="tabler:list-details" description={`${preview.line_count} in the file`}>
                  <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                    <table className="w-full min-w-[720px] text-sm">
                      <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                        <tr>
                          <th className="px-3 py-2">Row</th>
                          <th className="px-3 py-2">Date</th>
                          <th className="px-3 py-2">Description</th>
                          <th className="px-3 py-2">Reference</th>
                          <th className="px-3 py-2 text-right">Amount</th>
                          <th className="px-3 py-2 text-right">Balance</th>
                          <th className="px-3 py-2" />
                        </tr>
                      </thead>
                      <tbody>
                        {lines.map((l) => (
                          <tr key={l.row} className={`border-t border-slate-100 dark:border-slate-800 ${l.duplicate ? "opacity-50" : ""}`}>
                            <td className="px-3 py-1.5 text-xs text-slate-400">{l.row}</td>
                            <td className="whitespace-nowrap px-3 py-1.5 tabular-nums">{shortDate(l.txn_date)}</td>
                            <td className="max-w-[340px] truncate px-3 py-1.5" title={l.description}>
                              {l.description}
                            </td>
                            <td className="px-3 py-1.5 font-mono text-xs">{l.reference ?? ""}</td>
                            <td className="px-3 py-1.5 text-right">
                              <SignedAmount amount={l.amount} currency={account?.currency} />
                            </td>
                            <td className="px-3 py-1.5 text-right tabular-nums text-slate-500">{l.balance === null ? "" : money(l.balance, account?.currency)}</td>
                            <td className="px-3 py-1.5 text-xs">{l.duplicate && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">Already imported</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {preview.lines.length > 50 && (
                    <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-2 text-xs font-semibold text-emerald-700 hover:underline">
                      {showAll ? "Show fewer" : `Show all ${preview.lines.length}${preview.line_count > preview.lines.length ? ` of ${preview.line_count}` : ""}`}
                    </button>
                  )}
                  {preview.skipped.length > 0 && (
                    <details className="mt-3">
                      <summary className="cursor-pointer text-xs font-semibold text-slate-600">{preview.skipped_count} row(s) left out</summary>
                      <ul className="mt-1 space-y-0.5 text-xs text-slate-500">
                        {preview.skipped.map((s) => (
                          <li key={s.row}>
                            Row {s.row}: {s.reason}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </Section>

                <section className={`${cardClass} flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between`}>
                  <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
                    <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                      <input type="checkbox" checked={saveTemplate} onChange={(e) => setSaveTemplate(e.target.checked)} className="h-4 w-4 accent-emerald-700" />
                      Keep these columns for {account?.name ?? "the account"}
                    </label>
                    <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (optional)" maxLength={1000} className={`${inputClass} sm:max-w-xs`} />
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => router.push(`/${slug}/finance/bank-feed/imports`)} className={outlineButton} disabled={busy !== ""}>
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void doImport()}
                      disabled={busy !== "" || preview.new_count === 0 || Boolean(preview.already_imported)}
                      className={solidButton}
                    >
                      <Icon icon="tabler:file-import" />
                      {busy === "importing" ? "Importing…" : `Import ${preview.new_count}`}
                    </button>
                  </div>
                </section>
              </>
            )}
          </div>
        </EmployeeFormLook>
      )}
      {!file && (
        <p className="text-center text-xs text-slate-500">
          Tip: most banks offer “Export / Download transactions” as CSV. Choose a period that starts where the last statement ended: transactions already imported
          are skipped.
        </p>
      )}
    </div>
  );
}
