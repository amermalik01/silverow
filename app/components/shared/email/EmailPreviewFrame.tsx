// app/components/shared/email/EmailPreviewFrame.tsx
// Shows an email the way the customer will get it: inbox-style header, then the email itself.

"use client";

import { Icon } from "@iconify/react";

import type { EmailPreview } from "@/types/email";

type Props = {
  preview: EmailPreview | undefined;
  loading: boolean;
  error: string | null;
  /** Overrides the "To" shown in the header (e.g. what is typed in the send form). */
  to?: string[];
  height?: number;
  /** Opens the document PDF that goes with the email. */
  pdfHref?: string;
};

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 gap-2 text-xs">
      <span className="w-14 shrink-0 text-slate-400">{label}</span>
      <span className="truncate text-slate-700 dark:text-slate-300">{value}</span>
    </div>
  );
}

export default function EmailPreviewFrame({ preview, loading, error, to, height = 720, pdfHref }: Props) {
  const recipients = to ?? preview?.to ?? [];

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-950">
      <div className="flex items-center gap-1.5 border-b border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
        <span className="h-2.5 w-2.5 rounded-full bg-rose-300" />
        <span className="h-2.5 w-2.5 rounded-full bg-amber-300" />
        <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
        <span className="ml-2 text-[11px] font-medium text-slate-500">Preview</span>
        {loading && <Icon icon="tabler:loader-2" className="ml-auto animate-spin text-sm text-emerald-700" />}
        {preview?.is_sample && !loading && (
          <span className="ml-auto rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
            Sample document
          </span>
        )}
      </div>

      {error ? (
        <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
          <Icon icon="tabler:mail-off" className="text-3xl text-rose-500" />
          <p className="text-sm text-rose-600">{error}</p>
        </div>
      ) : !preview ? (
        <div className="space-y-2 p-4">
          <div className="h-5 w-2/3 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
          <div className="h-80 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
        </div>
      ) : (
        <>
          <div className="space-y-1 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{preview.subject}</div>
            <Row label="From" value={preview.from} />
            {preview.reply_to && <Row label="Reply to" value={preview.reply_to} />}
            <Row label="To" value={recipients.length ? recipients.join(", ") : "—"} />
            {preview.cc.length > 0 && <Row label="Cc" value={preview.cc.join(", ")} />}
            {preview.attachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1.5">
                {preview.attachments.map((a) => {
                  const chip = (
                    <>
                      <Icon icon={a.is_document ? "tabler:file-type-pdf" : "tabler:paperclip"} className="shrink-0 text-sm text-emerald-700" />
                      <span className="max-w-[16rem] truncate">{a.name}</span>
                      {a.is_document && pdfHref && <Icon icon="tabler:external-link" className="shrink-0 text-xs text-slate-400" />}
                    </>
                  );
                  const cls =
                    "inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300";
                  return a.is_document && pdfHref ? (
                    <a
                      key={a.name}
                      href={pdfHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open the PDF"
                      className={`${cls} hover:border-emerald-500 hover:text-emerald-800`}
                    >
                      {chip}
                    </a>
                  ) : (
                    <span key={a.name} className={cls}>
                      {chip}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
          <iframe
            title="Email preview"
            srcDoc={preview.html}
            sandbox=""
            className={`block w-full bg-[#eef2f0] transition-opacity ${loading ? "opacity-60" : ""}`}
            style={{ height }}
          />
        </>
      )}
    </div>
  );
}
