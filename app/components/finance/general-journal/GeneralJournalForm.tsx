// app/components/finance/general-journal/GeneralJournalForm.tsx
// General Journal entry screen (create / edit draft / view posted).
// Its own component: customer and supplier journals keep using JournalForm.
//
// Layout: header · journal details (date, reference) · journal lines
// (account from the G/L lookup, description, currency, rate, debit, credit, amount in
// base currency) with totals · notes, and a side column with
// the debit/credit summary and attachments · footer with Cancel / Save Draft / Post.

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { DatePicker } from "@/components/ui/date-picker";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import AttachmentLinks from "@/app/components/shared/AttachmentLinks";
import { useAttachmentUpload } from "@/app/components/shared/AttachmentPicker";
import { GeneralConfirmModal } from "@/app/components/shared/modals/GeneralConfirmModal";
import { PostedTransactionsModal } from "@/app/components/finance/posted-entries/PostedTransactionsModal";
import { useFinanceAccess } from "@/app/components/finance/hooks/useFinanceAccess";
import DeleteDraftJournalButton from "@/app/components/finance/journals/DeleteDraftJournalButton";

import GLAccountLookupModal, { GLAccountLookupRecord } from "@/app/components/shared/modals/GLAccountLookupModal";

import { JournalTemplate, SaveTemplateModal, TemplateData, UseTemplateModal } from "./JournalTemplateModals";

/* ------------------------------------------------------------------ */
/* Types & helpers                                                     */
/* ------------------------------------------------------------------ */

type Line = {
  key: string;
  account_id: string;
  account_label: string;
  description: string;
  /** Kept as typed text so the user can type freely; parsed when needed. */
  debit: string;
  credit: string;
  /** "" = company base currency */
  currency_id: string;
  /** Base currency per 1 unit of the line currency, as typed. */
  rate: string;
};

type LoadedLine = {
  currency_id?: string | null;
  exchange_rate?: number | string | null;
  account_id?: string | null;
  account_code?: string | null;
  account_name?: string | null;
  description?: string | null;
  debit?: number | string | null;
  credit?: number | string | null;
  reference_id?: string | null;
  balancing_account_code?: string | null;
  balancing_account_name?: string | null;
};

type LoadedJournal = {
  id: string;
  entry_no?: string | null;
  entry_date?: string | null;
  reference?: string | null;
  description?: string | null;
  notes?: string | null;
  is_posted?: boolean;
};

type Currency = { id: string; code: string; name?: string; exchange_rate?: number | string; is_base?: boolean };

const MODULE = "general_journal";
const ACCEPT = "application/pdf,image/png,image/jpeg";
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_FILES = 5;

let keySeq = 0;
const newKey = () => `l${Date.now().toString(36)}${(keySeq++).toString(36)}`;
const emptyLine = (): Line => ({
  key: newKey(),
  account_id: "",
  account_label: "",
  description: "",
  debit: "",
  credit: "",
  currency_id: "",
  rate: "1",
});

const toNum = (v: string | number | null | undefined) => {
  const n = Number(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const round2 = (n: number) => Math.round(n * 100) / 100;
const fmt2 = (n: number) => n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Amount text for an input: "" for zero, otherwise 2 decimals without separators. */
const amountText = (n: number) => (n ? n.toFixed(2) : "");

const ymdLocal = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parseYmd = (s?: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined;
};

const card = "rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]";
const labelCls = "mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300";
const inputCls =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-900";

function SectionIcon({ icon }: { icon: string }) {
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-100 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400">
      <Icon icon={icon} className="h-5 w-5" />
    </span>
  );
}

/** Lines from the API. A line with an inline balancing account becomes two lines. */
function linesFromApi(rows: LoadedLine[]): Line[] {
  const out: Line[] = [];
  rows.forEach((l) => {
    const debit = toNum(l.debit);
    const credit = toNum(l.credit);
    out.push({
      key: newKey(),
      account_id: l.account_id || "",
      account_label: l.account_code ? `${l.account_code} – ${l.account_name || ""}` : l.account_name || "",
      description: l.description || "",
      debit: amountText(debit),
      credit: amountText(credit),
      currency_id: l.currency_id || "",
      rate: String(toNum(l.exchange_rate) || 1),
    });
    if (l.reference_id) {
      out.push({
        key: newKey(),
        account_id: l.reference_id,
        account_label: l.balancing_account_code
          ? `${l.balancing_account_code} – ${l.balancing_account_name || ""}`
          : l.balancing_account_name || "",
        description: l.description || "",
        debit: amountText(credit),
        credit: amountText(debit),
        currency_id: l.currency_id || "",
        rate: String(toNum(l.exchange_rate) || 1),
      });
    }
  });
  return out;
}

/** Line amounts in the company base currency. */
const lineRate = (l: Line) => (l.currency_id ? toNum(l.rate) : 1);
const lcy = (l: Line) => ({
  debit: round2(toNum(l.debit) * lineRate(l)),
  credit: round2(toNum(l.credit) * lineRate(l)),
});

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function GeneralJournalForm({ slug, journalId }: { slug: string; journalId?: string }) {
  const router = useRouter();
  const listPath = `/${slug}/finance/general-journal`;
  const apiBase = "/api/finance/general-journal";

  const [loading, setLoading] = useState(Boolean(journalId));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState<"draft" | "post" | null>(null);
  const [confirmPost, setConfirmPost] = useState(false);
  const [showEntries, setShowEntries] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  // Lookups
  const [currencies, setCurrencies] = useState<Currency[]>([]);
  const [currencyCode, setCurrencyCode] = useState("GBP");
  const [accountPickerFor, setAccountPickerFor] = useState<string | null>(null);
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [useTemplateOpen, setUseTemplateOpen] = useState(false);

  // Journal
  const [entryNo, setEntryNo] = useState("");
  const [isPosted, setIsPosted] = useState(false);
  const [journalDate, setJournalDate] = useState<Date | undefined>(new Date());
  const [reference, setReference] = useState("");
  const [description, setDescription] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>(() => [emptyLine(), emptyLine()]);

  // Attachments chosen before the journal exists
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [fileProblem, setFileProblem] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const { upload, isUploading } = useAttachmentUpload();

  // Role permissions (General Journal): Add / Edit to save, Post to post, Delete for drafts.
  const access = useFinanceAccess("gl_journal");
  const canSave = journalId ? access.canEdit : access.canCreate;
  const readOnly = isPosted || !canSave;

  /* Load lookups and the journal */
  useEffect(() => {
    let cancelled = false;

    fetch("/api/parties/currencies")
      .then((r) => (r.ok ? r.json() : []))
      .then((list: Currency[]) => {
        if (cancelled || !Array.isArray(list)) return;
        setCurrencies(list);
        const base = list.find((c) => c.is_base);
        if (base?.code) setCurrencyCode(base.code);
      })
      .catch(() => undefined);

    if (journalId) {
      fetch(`${apiBase}/${journalId}`)
        .then(async (r) => {
          const json = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(json.error || "Could not load the journal.");
          return json as { journal: LoadedJournal; lines: LoadedLine[] };
        })
        .then(({ journal, lines: loaded }) => {
          if (cancelled) return;
          setEntryNo(journal.entry_no || "");
          setIsPosted(Boolean(journal.is_posted));
          setJournalDate(parseYmd(journal.entry_date) ?? new Date());
          setReference(journal.reference && journal.reference !== journal.entry_no ? journal.reference : "");
          setDescription(journal.description || "");
          setNotes(journal.notes || "");
          const mapped = linesFromApi(loaded || []);
          setLines(mapped.length ? mapped : [emptyLine(), emptyLine()]);
        })
        .catch((err) => !cancelled && setLoadError(err instanceof Error ? err.message : "Could not load the journal."))
        .finally(() => !cancelled && setLoading(false));
    }

    return () => {
      cancelled = true;
    };
  }, [journalId]);

  /* Totals */
  const totals = useMemo(() => {
    const debit = round2(lines.reduce((s, l) => s + lcy(l).debit, 0));
    const credit = round2(lines.reduce((s, l) => s + lcy(l).credit, 0));
    return { debit, credit, diff: round2(debit - credit) };
  }, [lines]);
  const balanced = totals.debit > 0 && Math.abs(totals.diff) < 0.005;

  const money = useMemo(() => {
    try {
      const f = new Intl.NumberFormat("en-GB", { style: "currency", currency: currencyCode });
      return (n: number) => f.format(n);
    } catch {
      return (n: number) => `${currencyCode} ${fmt2(n)}`;
    }
  }, [currencyCode]);

  /* Line editing */
  const updateLine = (key: string, patch: Partial<Line>) =>
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const setAmount = (key: string, side: "debit" | "credit", raw: string) => {
    const clean = raw.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");
    // A line is either a debit or a credit: typing one side clears the other.
    const patch: Partial<Line> = { [side]: clean };
    if (clean) patch[side === "debit" ? "credit" : "debit"] = "";
    updateLine(key, patch);
  };

  const tidyAmount = (key: string, side: "debit" | "credit", raw: string) => {
    const n = round2(toNum(raw));
    updateLine(key, { [side]: amountText(n) } as Partial<Line>);
  };

  const addLine = () => {
    setLines((prev) => {
      // Suggest the amount that balances the journal on the new line.
      const d = round2(prev.reduce((s, l) => s + lcy(l).debit, 0));
      const c = round2(prev.reduce((s, l) => s + lcy(l).credit, 0));
      const line = emptyLine();
      if (d > c) line.credit = amountText(round2(d - c));
      else if (c > d) line.debit = amountText(round2(c - d));
      return [...prev, line];
    });
  };

  const removeLine = (key: string) => setLines((prev) => (prev.length <= 1 ? [emptyLine()] : prev.filter((l) => l.key !== key)));

  const currencyOf = (id: string) => currencies.find((c) => c.id === id);
  const codeOf = (l: Line) => (l.currency_id ? currencyOf(l.currency_id)?.code || "?" : currencyCode);

  const setLineCurrency = (key: string, id: string) => {
    const c = currencyOf(id);
    const base = !id || c?.is_base;
    updateLine(key, { currency_id: base ? "" : id, rate: base ? "1" : String(toNum(c?.exchange_rate) || 1) });
  };

  const setLineRate = (key: string, raw: string) =>
    updateLine(key, { rate: raw.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1") });

  /* Templates */
  const templateData = (): TemplateData => ({
    description: description.trim(),
    reference: reference.trim(),
    notes,
    lines: lines
      .filter((l) => l.account_id)
      .map((l) => ({
        account_id: l.account_id,
        account_label: l.account_label,
        description: l.description,
        debit: round2(toNum(l.debit)),
        credit: round2(toNum(l.credit)),
        currency_id: l.currency_id || null,
        exchange_rate: lineRate(l) || 1,
      })),
  });

  const applyTemplate = (t: JournalTemplate) => {
    const d = t.data;
    const tl: Line[] = (d.lines || []).map((l) => ({
      key: newKey(),
      account_id: l.account_id,
      account_label: l.account_label,
      description: l.description || "",
      debit: amountText(Number(l.debit) || 0),
      credit: amountText(Number(l.credit) || 0),
      currency_id: l.currency_id && !currencyOf(l.currency_id)?.is_base ? l.currency_id : "",
      // Foreign lines take today's rate from the currency setup, not the rate saved with the template.
      rate:
        l.currency_id && !currencyOf(l.currency_id)?.is_base
          ? String(toNum(currencyOf(l.currency_id)?.exchange_rate) || Number(l.exchange_rate) || 1)
          : "1",
    }));
    while (tl.length < 2) tl.push(emptyLine());
    setLines(tl);
    if (d.description) setDescription(d.description);
    if (d.reference) setReference(d.reference);
    if (d.notes) setNotes(d.notes);
    setSubmitted(false);
    toast.success(`Template "${t.name}" applied. Check the date and amounts, then save.`);
  };

  /* Validation */
  const usedLines = lines.filter((l) => l.account_id || toNum(l.debit) || toNum(l.credit) || l.description.trim());

  const lineProblem = (l: Line): string | null => {
    const used = l.account_id || toNum(l.debit) || toNum(l.credit) || l.description.trim();
    if (!used) return null;
    if (!l.account_id) return "Choose an account";
    if (!toNum(l.debit) && !toNum(l.credit)) return "Enter a debit or a credit";
    if (l.currency_id && toNum(l.rate) <= 0) return "Enter the exchange rate";
    return null;
  };

  const validate = (): string | null => {
    if (!journalDate) return "Please choose the journal date.";
    if (usedLines.length < 2) return "A journal needs at least two lines.";
    const bad = usedLines.map(lineProblem).find(Boolean);
    if (bad) return `${bad} on every line.`;
    if (!balanced) return `The journal is not balanced: debits and credits differ by ${fmt2(Math.abs(totals.diff))}.`;
    return null;
  };

  /* Save / post */
  const save = async (post: boolean) => {
    setSubmitted(true);
    const problem = validate();
    if (problem) {
      toast.error(problem);
      return;
    }

    setSaving(post ? "post" : "draft");
    // No description field on the form: use the first line's description, else the journal's earlier one, the reference, or a plain label.
    const journalDescription =
      usedLines.map((l) => l.description.trim()).find(Boolean) || description.trim() || reference.trim() || "General Journal";
    try {
      const payload = {
        entry_date: ymdLocal(journalDate as Date),
        reference: reference.trim(),
        description: journalDescription,
        notes,
        is_posted: post,
        lines: usedLines.map((l) => ({
          transaction_type: "gl_no",
          account_id: l.account_id,
          description: l.description.trim() || journalDescription,
          debit: round2(toNum(l.debit)),
          credit: round2(toNum(l.credit)),
          currency_id: l.currency_id || undefined,
          exchange_rate: lineRate(l) || 1,
          document_type: "General Journal",
        })),
      };

      const res = await fetch(journalId ? `${apiBase}/${journalId}` : apiBase, {
        method: journalId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));

      const savedId: string | undefined = journalId || json?.id;

      if (!res.ok) {
        // New journal saved, but posting was refused (e.g. closed period): open the draft.
        if (json.saved_as_draft && json.id && !journalId) {
          await uploadPending(json.id);
          toast.error(json.error || "Saved as a draft, but the journal could not be posted.");
          router.replace(`${listPath}/${json.id}`);
          return;
        }
        throw new Error(json.error || (post ? "Could not post the journal." : "Could not save the journal."));
      }

      if (savedId) await uploadPending(savedId);

      if (post) {
        toast.success(`Journal${json?.entry_no ? ` ${json.entry_no}` : entryNo ? ` ${entryNo}` : ""} posted to the ledger.`);
        router.push(listPath);
        router.refresh();
      } else {
        toast.success(`Journal${json?.entry_no ? ` ${json.entry_no}` : entryNo ? ` ${entryNo}` : ""} saved as a draft.`);
        if (!journalId && savedId) router.replace(`${listPath}/${savedId}`);
        else router.refresh();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setSaving(null);
      setConfirmPost(false);
    }
  };

  /* Attachments */
  const uploadPending = async (id: string) => {
    if (!pendingFiles.length) return;
    try {
      await upload(MODULE, id, pendingFiles);
      setPendingFiles([]);
    } catch {
      toast.error("The journal was saved, but the attachment could not be uploaded. Please add it again.");
    }
  };

  const addFiles = async (picked: FileList | null) => {
    if (!picked?.length) return;
    setFileProblem("");
    const ok: File[] = [];
    for (const file of Array.from(picked)) {
      if (!/^(application\/pdf|image\/(png|jpe?g))$/.test(file.type)) {
        setFileProblem(`${file.name}: only PDF, JPG or PNG files.`);
        continue;
      }
      if (file.size > MAX_BYTES) {
        setFileProblem(`${file.name} is larger than 8 MB.`);
        continue;
      }
      ok.push(file);
    }
    if (fileInput.current) fileInput.current.value = "";
    if (!ok.length) return;

    if (journalId) {
      // Saved journal: upload straight away.
      try {
        await upload(MODULE, journalId, ok.slice(0, MAX_FILES));
        toast.success(ok.length === 1 ? "File attached." : `${ok.length} files attached.`);
      } catch {
        toast.error("The file could not be uploaded. Please try again.");
      }
    } else {
      setPendingFiles((prev) => {
        const next = [...prev];
        ok.forEach((f) => {
          if (next.length < MAX_FILES && !next.some((x) => x.name === f.name && x.size === f.size)) next.push(f);
        });
        if (prev.length + ok.length > MAX_FILES) setFileProblem(`You can add up to ${MAX_FILES} files.`);
        return next;
      });
    }
  };

  /* ------------------------------------------------------------------ */
  /* Render                                                              */
  /* ------------------------------------------------------------------ */

  if (loadError) {
    return (
      <div className="space-y-4">
        <Breadcrumbs items={[{ label: "General Journals", href: listPath }, { label: "Journal" }]} />
        <div className={`${card} flex flex-col items-center gap-3 px-6 py-14 text-center`}>
          <Icon icon="tabler:alert-triangle" className="h-8 w-8 text-rose-500" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{loadError}</p>
          <button type="button" onClick={() => router.push(listPath)} className="text-sm font-semibold text-emerald-700 hover:underline">
            Back to General Journals
          </button>
        </div>
      </div>
    );
  }

  const busy = Boolean(saving) || isUploading;
  const pageLabel = journalId ? entryNo || "Journal" : "New Journal";

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex-1 space-y-5 pb-6">
        <Breadcrumbs items={[{ label: "General Journals", href: listPath }, { label: pageLabel }]} />

        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-sm">
              <Icon icon="tabler:book-2" className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white">General Journal</h1>
                {journalId && (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
                      isPosted
                        ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-950/50 dark:text-emerald-400"
                        : "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-950/50 dark:text-amber-400"
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${isPosted ? "bg-emerald-500" : "bg-amber-500"}`} />
                    {isPosted ? "Posted" : "Draft"}
                    {entryNo ? ` · ${entryNo}` : ""}
                  </span>
                )}
              </div>
              <p className="text-sm text-emerald-800/80 dark:text-emerald-300/80">
                Record manual journal entries for non-customer and non-supplier transactions.
              </p>
            </div>
          </div>
          {!readOnly && !loading && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setUseTemplateOpen(true)}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <Icon icon="tabler:template" className="h-4.5 w-4.5 text-emerald-700" />
                Use Template
              </button>
              <button
                type="button"
                onClick={() => setSaveTemplateOpen(true)}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 dark:border-emerald-900 dark:bg-slate-900 dark:text-emerald-300"
              >
                <Icon icon="tabler:device-floppy" className="h-4.5 w-4.5" />
                Save as Template
              </button>
            </div>
          )}
          {isPosted && journalId && (
            <button
              type="button"
              onClick={() => setShowEntries(true)}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 dark:border-emerald-900 dark:bg-slate-900 dark:text-emerald-300"
            >
              <Icon icon="tabler:route" className="h-4.5 w-4.5" />
              Navigate
            </button>
          )}
        </div>

        {loading ? (
          <div className={`${card} flex items-center justify-center gap-2 py-20 text-sm text-slate-500`}>
            <Icon icon="tabler:loader-2" className="h-5 w-5 animate-spin text-emerald-600" />
            Loading journal...
          </div>
        ) : (
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
            {/* Main column */}
            <div className="min-w-0 space-y-5">
              {/* Details */}
              <section className={`${card} grid gap-4 p-5 md:grid-cols-2`}>
                <div>
                  <label className={labelCls}>
                    Journal Date <span className="text-rose-500">*</span>
                  </label>
                  <DatePicker
                    id="gj-date"
                    value={journalDate}
                    onChange={setJournalDate}
                    disabled={readOnly}
                    className={`${inputCls} ${submitted && !journalDate ? "border-rose-400" : ""}`}
                  />
                </div>
                <div>
                  <label htmlFor="gj-reference" className={labelCls}>
                    Reference
                  </label>
                  <input
                    id="gj-reference"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    disabled={readOnly}
                    placeholder={entryNo || "Journal number, given on save"}
                    maxLength={100}
                    className={inputCls}
                  />
                </div>
              </section>

              {/* Lines */}
              <section className={card}>
                <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                  <div className="flex items-center gap-3">
                    <SectionIcon icon="tabler:layout-grid" />
                    <div>
                      <h2 className="text-base font-bold text-slate-900 dark:text-white">Journal Lines</h2>
                      <p className="text-xs text-emerald-800/80 dark:text-emerald-300/80">Add debit and credit entries (double-entry).</p>
                    </div>
                  </div>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={addLine}
                      className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-600 bg-white px-4 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 dark:bg-slate-900 dark:text-emerald-300"
                    >
                      <Icon icon="tabler:plus" className="h-4 w-4" />
                      Add Line
                    </button>
                  )}
                </div>

                <div className="overflow-x-auto px-2 pb-2">
                  <table className="w-full min-w-[1080px] border-separate border-spacing-0 text-sm">
                    <thead>
                      <tr className="bg-emerald-800 text-left text-[13px] font-semibold text-white dark:bg-emerald-900">
                        <th className="rounded-l-lg px-3 py-3 pl-4">Account</th>
                        <th className="px-3 py-3">Description</th>
                        <th className="w-28 px-3 py-3">Currency</th>
                        <th className="w-28 px-3 py-3 text-right">Rate</th>
                        <th className="w-32 px-3 py-3 text-right">Debit</th>
                        <th className="w-32 px-3 py-3 text-right">Credit</th>
                        <th className="w-36 px-3 py-3 text-right">Amount ({currencyCode})</th>
                        <th className="w-16 rounded-r-lg px-3 py-3 text-center">{readOnly ? "" : "Actions"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lines.map((l) => {
                        const problem = submitted ? lineProblem(l) : null;
                        const foreign = Boolean(l.currency_id);
                        const conv = lcy(l);
                        return (
                          <tr key={l.key} className="align-top even:bg-slate-50/70 dark:even:bg-slate-900/40">
                            <td className="w-[24%] px-2 pb-1 pt-2.5 pl-2">
                              <button
                                type="button"
                                disabled={readOnly}
                                onClick={() => setAccountPickerFor(l.key)}
                                title={l.account_label || undefined}
                                className={`flex h-10 w-full items-center justify-between gap-2 rounded-lg border bg-white px-3 text-left text-sm text-slate-900 outline-none transition hover:border-emerald-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-900 ${
                                  problem === "Choose an account" ? "border-rose-400" : "border-slate-200 dark:border-slate-700"
                                }`}
                              >
                                <span className={`truncate ${l.account_label ? "" : "text-slate-400"}`}>{l.account_label || "Select account"}</span>
                                {!readOnly && <Icon icon="tabler:external-link" className="h-4 w-4 shrink-0 text-slate-400" />}
                              </button>
                              {problem && <p className="mt-1 text-[11px] font-medium text-rose-600">{problem}</p>}
                            </td>
                            <td className="px-2 pb-1 pt-2.5">
                              <input
                                value={l.description}
                                onChange={(e) => updateLine(l.key, { description: e.target.value })}
                                disabled={readOnly}
                                placeholder="Line description"
                                maxLength={250}
                                className={inputCls}
                              />
                            </td>
                            <td className="px-2 pb-1 pt-2.5">
                              <select
                                value={l.currency_id}
                                onChange={(e) => setLineCurrency(l.key, e.target.value)}
                                disabled={readOnly}
                                className={`${inputCls} px-2`}
                                title="Line currency"
                              >
                                <option value="">{currencyCode}</option>
                                {currencies
                                  .filter((c) => !c.is_base)
                                  .map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.code}
                                    </option>
                                  ))}
                                {l.currency_id && !currencyOf(l.currency_id) && <option value={l.currency_id}>?</option>}
                              </select>
                            </td>
                            <td className="px-2 pb-1 pt-2.5">
                              {foreign ? (
                                <input
                                  inputMode="decimal"
                                  value={l.rate}
                                  onChange={(e) => setLineRate(l.key, e.target.value)}
                                  onBlur={() => updateLine(l.key, { rate: String(toNum(l.rate) || "") })}
                                  disabled={readOnly}
                                  title={`${currencyCode} per 1 ${codeOf(l)}`}
                                  className={`${inputCls} text-right tabular-nums ${problem === "Enter the exchange rate" ? "border-rose-400" : ""}`}
                                />
                              ) : (
                                <p className="flex h-10 items-center justify-end px-3 text-sm text-slate-400" title="Base currency: no conversion">
                                  1
                                </p>
                              )}
                            </td>
                            <td className="px-2 pb-1 pt-2.5">
                              <input
                                inputMode="decimal"
                                value={l.debit}
                                onChange={(e) => setAmount(l.key, "debit", e.target.value)}
                                onBlur={(e) => tidyAmount(l.key, "debit", e.target.value)}
                                disabled={readOnly}
                                placeholder="0.00"
                                className={`${inputCls} text-right tabular-nums ${problem === "Enter a debit or a credit" ? "border-rose-400" : ""}`}
                              />
                            </td>
                            <td className="px-2 pb-1 pt-2.5">
                              <input
                                inputMode="decimal"
                                value={l.credit}
                                onChange={(e) => setAmount(l.key, "credit", e.target.value)}
                                onBlur={(e) => tidyAmount(l.key, "credit", e.target.value)}
                                disabled={readOnly}
                                placeholder="0.00"
                                className={`${inputCls} text-right tabular-nums ${problem === "Enter a debit or a credit" ? "border-rose-400" : ""}`}
                              />
                            </td>
                            <td className="px-2 pb-1 pt-2.5">
                              <p
                                className={`flex h-10 items-center justify-end gap-1 rounded-lg px-3 text-sm font-semibold tabular-nums ${
                                  conv.debit || conv.credit ? "bg-emerald-50 text-slate-900 dark:bg-emerald-950/30 dark:text-white" : "text-slate-400"
                                }`}
                              >
                                {conv.debit ? fmt2(conv.debit) : conv.credit ? fmt2(conv.credit) : "0.00"}
                                {(conv.debit || conv.credit) > 0 && (
                                  <span className={`text-[10px] font-bold ${conv.debit ? "text-emerald-700" : "text-amber-700"}`}>{conv.debit ? "Dr" : "Cr"}</span>
                                )}
                              </p>
                            </td>
                            <td className="px-2 pb-1 pt-2.5 text-center">
                              {!readOnly && (
                                <button
                                  type="button"
                                  onClick={() => removeLine(l.key)}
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
                      })}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td colSpan={8} className="h-2" />
                      </tr>
                      <tr className="bg-emerald-50 text-[15px] font-bold text-slate-900 dark:bg-emerald-950/30 dark:text-white">
                        <td colSpan={4} className="rounded-l-lg px-3 py-3.5 text-right">
                          Total ({currencyCode})
                        </td>
                        <td className="px-3 py-3.5 text-right tabular-nums">{fmt2(totals.debit)}</td>
                        <td className="px-3 py-3.5 text-right tabular-nums">{fmt2(totals.credit)}</td>
                        <td className="px-3 py-3.5 text-right text-sm">
                          {balanced ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                              <Icon icon="tabler:check" className="h-4 w-4" />
                              Balanced
                            </span>
                          ) : totals.debit || totals.credit ? (
                            <span className="text-amber-700 dark:text-amber-400">Out by {fmt2(Math.abs(totals.diff))}</span>
                          ) : (
                            ""
                          )}
                        </td>
                        <td className="rounded-r-lg px-3 py-3.5" />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </section>

              {/* Notes */}
              {/* <section className={`${card} p-5`}>
                <div className="mb-3 flex items-center gap-2">
                  <Icon icon="tabler:notes" className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Notes <span className="text-sm font-normal text-emerald-700 dark:text-emerald-400">(Optional)</span>
                  </h2>
                </div>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  disabled={readOnly}
                  rows={3}
                  maxLength={2000}
                  placeholder={readOnly ? "No notes." : "Add a note..."}
                  className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-900"
                />
              </section> */}
            </div>

            {/* Side column */}
            <aside className="space-y-5">
              <section className={`${card} p-5`}>
                <div className="mb-4 flex items-center gap-2.5">
                  <Icon icon="tabler:file-analytics" className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">Summary</h2>
                </div>
                <dl className="space-y-3 text-sm">
                  <div className="flex items-center justify-between">
                    <dt className="text-emerald-800/80 dark:text-emerald-300/80">Total Debit</dt>
                    <dd className="font-bold tabular-nums text-slate-900 dark:text-white">{money(totals.debit)}</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-emerald-800/80 dark:text-emerald-300/80">Total Credit</dt>
                    <dd className="font-bold tabular-nums text-slate-900 dark:text-white">{money(totals.credit)}</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-emerald-800/80 dark:text-emerald-300/80">Status</dt>
                    <dd>
                      {balanced ? (
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1.5 text-sm font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                          <Icon icon="tabler:check" className="h-4 w-4" />
                          Balanced
                        </span>
                      ) : totals.debit === 0 && totals.credit === 0 ? (
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-1.5 text-sm font-semibold text-slate-500 dark:bg-slate-800">
                          No amounts
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-1.5 text-sm font-semibold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                          <Icon icon="tabler:alert-triangle" className="h-4 w-4" />
                          Out by {fmt2(Math.abs(totals.diff))}
                        </span>
                      )}
                    </dd>
                  </div>
                </dl>
              </section>

              <section className={`${card} p-5`}>
                <div className="mb-3 flex items-center gap-2.5">
                  <Icon icon="tabler:paperclip" className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Attachment <span className="text-sm font-normal text-emerald-700 dark:text-emerald-400">(Optional)</span>
                  </h2>
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => fileInput.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    void addFiles(e.dataTransfer.files);
                  }}
                  className={`flex w-full flex-col items-center gap-1.5 rounded-xl border border-dashed px-4 py-6 text-center transition disabled:cursor-wait disabled:opacity-60 ${
                    dragging
                      ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/30"
                      : "border-slate-300 hover:border-emerald-500 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/50"
                  }`}
                >
                  <Icon
                    icon={isUploading ? "tabler:loader-2" : "tabler:upload"}
                    className={`h-6 w-6 text-slate-700 dark:text-slate-300 ${isUploading ? "animate-spin" : ""}`}
                  />
                  <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
                    {isUploading ? "Uploading..." : "Drop file here or click to upload"}
                  </span>
                  <span className="text-xs text-emerald-700 dark:text-emerald-400">PDF, JPG, PNG (Max 8 MB)</span>
                </button>
                <input ref={fileInput} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => void addFiles(e.target.files)} />
                {fileProblem && <p className="mt-2 text-xs text-rose-600">{fileProblem}</p>}

                {pendingFiles.length > 0 && (
                  <ul className="mt-3 space-y-1.5">
                    {pendingFiles.map((f) => (
                      <li
                        key={`${f.name}-${f.size}`}
                        className="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700"
                      >
                        <Icon icon={f.type === "application/pdf" ? "tabler:file-type-pdf" : "tabler:photo"} className="h-4 w-4 shrink-0 text-emerald-700" />
                        <span className="min-w-0 flex-1 truncate">{f.name}</span>
                        <button
                          type="button"
                          aria-label={`Remove ${f.name}`}
                          onClick={() => setPendingFiles((prev) => prev.filter((x) => x !== f))}
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Icon icon="tabler:x" className="h-4 w-4" />
                        </button>
                      </li>
                    ))}
                    <li className="text-[11px] text-slate-500">Uploaded when you save the journal.</li>
                  </ul>
                )}

                {journalId && (
                  <div className="mt-3">
                    <AttachmentLinks module={MODULE} recordId={journalId} title="Attached files" emptyText="No files attached yet." />
                  </div>
                )}
              </section>

              <section className={`${card} p-5`}>
                              <div className="mb-3 flex items-center gap-2.5">
                                <Icon icon="tabler:notes" className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
                                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                                  Notes <span className="text-sm font-normal text-emerald-700 dark:text-emerald-400">(Optional)</span>
                                </h2>
                              </div>
                              <textarea
                                value={notes}
                                onChange={(e) => setNotes(e.target.value)}
                                disabled={readOnly}
                                rows={3}
                                maxLength={2000}
                                placeholder={readOnly ? "No notes." : "Add a note..."}
                                className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-900"
                              />
                            </section>
            </aside>
          </div>
        )}
      </div>

      {/* Footer actions */}
      <div className="sticky bottom-0 z-20 mt-auto rounded-2xl border border-slate-200 bg-white/95 px-4 py-3 shadow-[0_-4px_16px_-8px_rgba(15,23,42,0.15)] backdrop-blur dark:border-slate-800 dark:bg-[#0d1117]/95">
        <div className="flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => router.push(listPath)}
            disabled={busy}
            className="inline-flex h-11 items-center rounded-xl border border-slate-200 bg-white px-6 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {readOnly ? "Back" : "Cancel"}
          </button>
          {journalId && !isPosted && access.canDelete && (
            <DeleteDraftJournalButton
              endpoint={`/api/finance/general-journal/${journalId}`}
              entryNo={entryNo}
              disabled={busy || loading}
              onDeleted={() => router.push(listPath)}
            />
          )}
          {!readOnly && (
            <>
              <button
                type="button"
                onClick={() => void save(false)}
                disabled={busy || loading}
                className="inline-flex h-11 items-center gap-2 rounded-xl border border-emerald-600 bg-white px-5 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 disabled:opacity-50 dark:bg-slate-900 dark:text-emerald-300"
              >
                <Icon icon={saving === "draft" ? "tabler:loader-2" : "tabler:device-floppy"} className={`h-5 w-5 ${saving === "draft" ? "animate-spin" : ""}`} />
                Save Draft
              </button>
              {access.canPost && (
              <button
                type="button"
                onClick={() => {
                  setSubmitted(true);
                  const problem = validate();
                  if (problem) {
                    toast.error(problem);
                    return;
                  }
                  setConfirmPost(true);
                }}
                disabled={busy || loading}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-700 to-emerald-800 px-6 text-sm font-semibold text-white shadow-sm transition hover:from-emerald-800 hover:to-emerald-900 disabled:opacity-50"
              >
                <Icon icon={saving === "post" ? "tabler:loader-2" : "tabler:check"} className={`h-5 w-5 ${saving === "post" ? "animate-spin" : ""}`} />
                Post Journal
              </button>
              )}
            </>
          )}
        </div>
      </div>

      {accountPickerFor && (
        <GLAccountLookupModal
          open={Boolean(accountPickerFor)}
          onClose={() => setAccountPickerFor(null)}
          onSelect={(a: GLAccountLookupRecord) => {
            updateLine(accountPickerFor, { account_id: a.id, account_label: `${a.code} – ${a.name}` });
            setAccountPickerFor(null);
          }}
        />
      )}

      <SaveTemplateModal
        open={saveTemplateOpen}
        defaultName={description.trim() || reference.trim()}
        data={templateData()}
        onClose={() => setSaveTemplateOpen(false)}
      />
      <UseTemplateModal
        open={useTemplateOpen}
        hasLines={usedLines.length > 0}
        onClose={() => setUseTemplateOpen(false)}
        onUse={applyTemplate}
      />

      <GeneralConfirmModal
        isOpen={confirmPost}
        title="Post Journal"
        message={
          <span>
            Post this journal of <strong>{money(totals.debit)}</strong> on{" "}
            <strong>{journalDate ? journalDate.toLocaleDateString("en-GB") : ""}</strong> to the general ledger? Posted journals can&apos;t be edited.
          </span>
        }
        onConfirm={() => void save(true)}
        onCancel={() => setConfirmPost(false)}
        loading={saving === "post"}
      />

      {isPosted && journalId && (
        <PostedTransactionsModal
          isOpen={showEntries}
          onClose={() => setShowEntries(false)}
          documentNo={entryNo}
          documentTitle="Journal"
          fetchEndpoint={`${apiBase}/${journalId}/posted-entries`}
        />
      )}
    </div>
  );
}
