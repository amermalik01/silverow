// app/components/purchases/posted-debit-notes/PostedTransactionsModal.tsx

"use client";

import React, { useCallback, useEffect, useState } from "react";

import PostedEntriesView, {
  type PostedEntryRow,
} from "@/app/components/finance/posted-entries/PostedEntriesView";

export interface PostedLedgerEntry {
  entry_no: number | string;
  posting_date: string;
  document_type: string;
  document_number: string;
  gl_no: string;
  name: string;
  source_no: string;
  debit: number;
  credit: number;
  amount_lcy: number;
  user_id: string;
  created_at?: string;
}

interface PostedTransactionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  debitNoteId?: string;
  debitNoteNo?: string;
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export const PostedTransactionsModal: React.FC<PostedTransactionsModalProps> = ({
  isOpen,
  onClose,
  debitNoteId,
  debitNoteNo,
}) => {
  const [rows, setRows] = useState<PostedEntryRow[]>([]);
  const [postedInfo, setPostedInfo] = useState<{ user: string; date: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const fetchEntries = useCallback(async () => {
    if (!debitNoteId) return;
    setLoading(true);
    setError("");

    try {
      const res = await fetch(`/api/posted-debit-notes/${debitNoteId}/posted-entries`);
      const json = await res.json();

      if (!res.ok || !json.success) throw new Error(json.error || "Failed to load posted entries.");

      setRows(
        ((json.data || []) as PostedLedgerEntry[]).map((e, i) => {
          const debit = num(e.debit);
          const credit = num(e.credit);
          return {
            key: `${e.entry_no}-${e.gl_no}-${i}`,
            postingDate: e.posting_date,
            entryNo: e.entry_no,
            documentType: e.document_type || "DEBIT_NOTE",
            documentNo: e.document_number || debitNoteNo,
            glNo: e.gl_no,
            name: e.name,
            sourceNo: e.source_no,
            debitLcy: debit,
            creditLcy: credit,
            netLcy: e.amount_lcy !== undefined && e.amount_lcy !== null ? num(e.amount_lcy) : debit - credit,
            user: e.user_id,
          };
        }),
      );
      setPostedInfo(json.posted_by ? { user: json.posted_by, date: json.posted_at || "" } : null);
    } catch (err) {
      console.error("Failed to load posted entries:", err);
      setRows([]);
      setError(err instanceof Error ? err.message : "Failed to load posted entries.");
    } finally {
      setLoading(false);
    }
  }, [debitNoteId, debitNoteNo]);

  useEffect(() => {
    if (isOpen) void fetchEntries();
  }, [isOpen, fetchEntries]);

  if (!isOpen) return null;

  return (
    <PostedEntriesView
      isOpen
      onClose={onClose}
      documentTitle="Debit Note"
      documentNo={debitNoteNo}
      rows={rows}
      loading={loading}
      error={error || null}
      onRetry={() => void fetchEntries()}
      postedBy={postedInfo?.user}
      postedAt={postedInfo?.date}
    />
  );
};
