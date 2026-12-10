// app/components/shared/email/SendDocumentEmailDialog.tsx
// "Send by email" for any quote, order or invoice: who it goes to, an optional note, extra files and a live preview.
// The document itself always goes along as a PDF attachment.
// Use it from any document page: <SendDocumentEmailDialog templateKey="sales_order" recordId={id} … />

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { inputClass, primaryButtonClass, secondaryButtonClass, sendJson } from "@/app/components/hr/leaves/leaveUi";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { EmailExtraFile, EmailPreview, EmailSource, EmailTemplateKey } from "@/types/email";

import EmailFilesField from "./EmailFilesField";
import EmailPreviewFrame from "./EmailPreviewFrame";

type Props = {
  templateKey: EmailTemplateKey;
  recordId: string;
  /** "prospect_offer" when recordId is a prospect's price offer (sent as a sales quote). */
  source?: EmailSource;
  /** e.g. "Sales order SO0044", for the title. */
  title: string;
  onClose: () => void;
  onSent?: () => void;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function splitEmails(value: string): string[] {
  return value
    .split(/[,;\s]+/)
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);
}

export default function SendDocumentEmailDialog({ templateKey, recordId, source = "document", title, onClose, onSent }: Props) {
  const [preview, setPreview] = useState<EmailPreview>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [to, setTo] = useState("");
  const [cc, setCc] = useState("");
  const [subject, setSubject] = useState("");
  const [note, setNote] = useState("");
  const [debouncedNote, setDebouncedNote] = useState("");
  const [files, setFiles] = useState<EmailExtraFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState("");
  const filled = useRef(false);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedNote(note), 450);
    return () => window.clearTimeout(t);
  }, [note]);

  useEffect(() => {
    let cancelled = false;
    sendJson<EmailPreview>("/api/emails/preview", "POST", {
      template_key: templateKey,
      record_id: recordId,
      source,
      note: debouncedNote,
      files: files.map((f) => ({ name: f.name, size: f.size })),
    })
      .then((p) => {
        if (cancelled) return;
        setPreview(p);
        setError(null);
        if (!filled.current) {
          filled.current = true;
          setTo(p.to.join(", "));
          setSubject(p.subject);
        }
      })
      .catch((err: unknown) => !cancelled && setError(err instanceof Error ? err.message : "Could not build the preview"))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [templateKey, recordId, source, debouncedNote, files]);

  const toList = useMemo(() => splitEmails(to), [to]);
  const ccList = useMemo(() => splitEmails(cc), [cc]);

  const send = async () => {
    setProblem("");
    if (!toList.length) return setProblem("Add who it goes to.");
    const bad = [...toList, ...ccList].find((e) => !EMAIL_RE.test(e));
    if (bad) return setProblem(`“${bad}” isn't a valid email address.`);

    setSending(true);
    try {
      await sendJson("/api/emails/send", "POST", {
        template_key: templateKey,
        record_id: recordId,
        source,
        to: toList,
        cc: ccList,
        subject,
        note,
        files,
      });
      toast.success(`Sent to ${toList.join(", ")}`, { description: title });
      onSent?.();
      onClose();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Could not send the email");
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !next && !sending && onClose()}>
      <DialogContent className="max-h-[94vh] max-w-6xl overflow-y-auto">
        <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
          <Icon icon="tabler:mail-forward" className="text-2xl text-emerald-700" />
          Email {title}
        </DialogTitle>
        <DialogDescription className="text-xs text-slate-500">
          Check who it goes to, add a note or files if you like, and send. The document goes along as a PDF.
        </DialogDescription>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
          <div className="space-y-3">
            <label className="block space-y-1 text-xs font-medium text-slate-600 dark:text-slate-400">
              To
              <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="customer@example.com" className={inputClass} />
            </label>
            <label className="block space-y-1 text-xs font-medium text-slate-600 dark:text-slate-400">
              Copy to <span className="font-normal text-slate-400">(optional, separate with commas)</span>
              <input value={cc} onChange={(e) => setCc(e.target.value)} className={inputClass} />
            </label>
            <label className="block space-y-1 text-xs font-medium text-slate-600 dark:text-slate-400">
              Subject
              <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={250} className={inputClass} />
            </label>
            <label className="block space-y-1 text-xs font-medium text-slate-600 dark:text-slate-400">
              Personal note <span className="font-normal text-slate-400">(optional)</span>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={4}
                maxLength={2000}
                placeholder="e.g. Great speaking with you today – here is the order we discussed."
                className={`${inputClass} h-auto py-2`}
              />
            </label>

            <div className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-400">
              <div>
                Attachments <span className="font-normal text-slate-400">(the PDF is always included)</span>
              </div>
              <EmailFilesField templateKey={templateKey} source={source} files={files} onChange={setFiles} onBusyChange={setUploading} disabled={sending} />
            </div>

            {problem && (
              <p className="flex items-start gap-1.5 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                <Icon icon="tabler:alert-circle" className="mt-0.5 shrink-0" />
                {problem}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button type="button" disabled={sending} onClick={onClose} className={secondaryButtonClass}>
                Cancel
              </button>
              <button type="button" disabled={sending || uploading || !preview} onClick={() => void send()} className={primaryButtonClass}>
                <Icon icon={sending ? "tabler:loader-2" : "tabler:send"} className={sending ? "animate-spin" : ""} />
                {sending ? "Sending…" : "Send email"}
              </button>
            </div>
          </div>

          <EmailPreviewFrame
            preview={preview}
            loading={loading}
            error={error}
            to={toList}
            height={640}
            pdfHref={`/api/emails/pdf?template_key=${templateKey}&record_id=${recordId}${source === "document" ? "" : `&source=${source}`}`}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
