// app/components/crm/prospects/components/ProspectFollowUpPanel.tsx

"use client";

import { useCallback, useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import { format, parseISO, isBefore, startOfDay } from "date-fns";

import { DatePicker } from "@/components/ui/date-picker";
import SalespersonLookupModal, {
  type Employee,
} from "@/app/components/shared/modals/SalespersonLookupModal";

export type ProspectFollowUpValues = {
  last_contacted_at: string;
  next_follow_up_at: string;
  reminder_enabled: boolean;
};

type FollowUpHistoryEntry = {
  id: string;
  last_contacted_at: string | null;
  next_follow_up_at: string | null;
  reminder_enabled: boolean;
  notes: string | null;
  assigned_to: string | null;
  assigned_to_name: string | null;
  created_by_name: string | null;
  created_at: string;
};

type Props = {
  prospectId: string;
  values: ProspectFollowUpValues;
  readOnly?: boolean;
  onSaved: (values: ProspectFollowUpValues) => void;
};

const NOTES_MAX = 2000;

function toDateInput(value: string | null | undefined): string {
  return value ? String(value).slice(0, 10) : "";
}

function formatDate(value: string | null | undefined, empty = "Not set"): string {
  if (!value) return empty;
  const date = parseISO(value);
  return Number.isNaN(date.getTime()) ? value : format(date, "dd/MM/yyyy");
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : format(date, "dd/MM/yyyy 'at' HH:mm");
}

export default function ProspectFollowUpPanel({
  prospectId,
  values,
  readOnly = false,
  onSaved,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<ProspectFollowUpValues>(values);
  const [draftNotes, setDraftNotes] = useState("");
  const [draftAssignee, setDraftAssignee] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [assigneeModalOpen, setAssigneeModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [history, setHistory] = useState<FollowUpHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [showHistory, setShowHistory] = useState(false);

  const latestNotes = history[0]?.notes || "";

  /* The current assignee is the one on the latest follow-up entry. */
  const currentAssignee =
    history[0]?.assigned_to && history[0]?.assigned_to_name
      ? { id: history[0].assigned_to, name: history[0].assigned_to_name }
      : null;

  const loadHistory = useCallback(async () => {
    if (!prospectId) return;
    setHistoryLoading(true);
    setHistoryError("");

    try {
      const response = await fetch(
        `/api/sales/crm/prospects/${prospectId}/follow-up`,
        { cache: "no-store" },
      );
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
        history?: FollowUpHistoryEntry[];
      };

      if (!response.ok) {
        throw new Error(result.error || "Failed to load follow-up history.");
      }

      setHistory(result.history ?? []);
    } catch (err) {
      setHistoryError(
        err instanceof Error ? err.message : "Failed to load follow-up history.",
      );
    } finally {
      setHistoryLoading(false);
    }
  }, [prospectId]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  /* Keep the view in sync when the parent reloads the prospect. */
  useEffect(() => {
    if (!editing) setDraft(values);
  }, [values, editing]);

  useEffect(() => {
    if (readOnly) setEditing(false);
  }, [readOnly]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const startEdit = () => {
    setDraft(values);
    setDraftNotes("");
    setDraftAssignee(currentAssignee);
    setError("");
    setNotice("");
    setEditing(true);
  };

  const cancelEdit = () => {
    setDraft(values);
    setDraftNotes("");
    setDraftAssignee(null);
    setError("");
    setEditing(false);
  };

  const save = async () => {
    setSaving(true);
    setError("");

    try {
      const response = await fetch(
        `/api/sales/crm/prospects/${prospectId}/follow-up`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            last_contacted_at: draft.last_contacted_at || null,
            next_follow_up_at: draft.next_follow_up_at || null,
            reminder_enabled: draft.reminder_enabled,
            notes: draftNotes.trim() || null,
            assigned_to: draftAssignee?.id ?? null,
          }),
        },
      );

      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
        prospect?: {
          last_contacted_at: string | null;
          next_follow_up_at: string | null;
          reminder_enabled: boolean;
        };
      };

      if (!response.ok) {
        throw new Error(result.error || "Failed to update follow-up.");
      }

      const saved: ProspectFollowUpValues = result.prospect
        ? {
            last_contacted_at: toDateInput(result.prospect.last_contacted_at),
            next_follow_up_at: toDateInput(result.prospect.next_follow_up_at),
            reminder_enabled: Boolean(result.prospect.reminder_enabled),
          }
        : draft;

      onSaved(saved);
      setEditing(false);
      setDraftNotes("");
      setNotice("Follow-up updated.");
      void loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update follow-up.");
    } finally {
      setSaving(false);
    }
  };

  const isOverdue =
    Boolean(values.next_follow_up_at) &&
    isBefore(parseISO(values.next_follow_up_at), startOfDay(new Date()));

  return (
    <section className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
          <Icon icon="lucide:calendar-days" className="text-xl text-emerald-600" />
          Follow-up Schedule
        </h3>

        <div className="flex items-center gap-2">
          {!editing && (
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              className={`flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
                showHistory
                  ? "border-emerald-600 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                  : "border-slate-300 text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
              }`}
            >
              <Icon icon="lucide:history" className="text-sm" />
              History
              {history.length > 0 && (
                <span className="rounded-full bg-emerald-700 px-1.5 text-[10px] font-bold text-white">
                  {history.length}
                </span>
              )}
            </button>
          )}

          {!readOnly && !editing && (
            <button
              type="button"
              onClick={startEdit}
              className="flex items-center gap-1.5 rounded-md bg-emerald-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-900"
            >
              <Icon icon="lucide:calendar-plus" className="text-sm" />
              {values.next_follow_up_at ? "Update Follow-up" : "Schedule Follow-up"}
            </button>
          )}

          {editing && (
            <>
              <button
                type="button"
                onClick={cancelEdit}
                disabled={saving}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void save()}
                disabled={saving}
                className="flex items-center gap-1.5 rounded-md bg-emerald-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-900 disabled:opacity-50"
              >
                <Icon
                  icon={saving ? "lucide:loader-2" : "lucide:check"}
                  className={saving ? "animate-spin text-sm" : "text-sm"}
                />
                {saving ? "Saving..." : "Save"}
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {editing ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <label className="space-y-2 text-sm text-slate-700 dark:text-slate-200">
              Last Contacted
              <DatePicker
                value={
                  draft.last_contacted_at
                    ? parseISO(draft.last_contacted_at)
                    : undefined
                }
                containerClassName="text-sm"
                maxDate={new Date()}
                onChange={(date) =>
                  setDraft((current) => ({
                    ...current,
                    last_contacted_at: date ? format(date, "yyyy-MM-dd") : "",
                  }))
                }
              />
            </label>

            <label className="space-y-2 text-sm text-slate-700 dark:text-slate-200">
              Next Follow-up
              <DatePicker
                value={
                  draft.next_follow_up_at
                    ? parseISO(draft.next_follow_up_at)
                    : undefined
                }
                containerClassName="text-sm"
                onChange={(date) =>
                  setDraft((current) => ({
                    ...current,
                    next_follow_up_at: date ? format(date, "yyyy-MM-dd") : "",
                  }))
                }
              />
            </label>
          </div>

          <div className="space-y-2 text-sm text-slate-700 dark:text-slate-200">
            <span className="block">Assigned To</span>
            <div className="flex min-w-0 gap-1">
              <input
                readOnly
                value={draftAssignee?.name ?? ""}
                placeholder="Select Person..."
                onClick={() => setAssigneeModalOpen(true)}
                className="h-9 w-full min-w-0 cursor-pointer rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              />
              {draftAssignee && (
                <button
                  type="button"
                  onClick={() => setDraftAssignee(null)}
                  title="Remove assignment"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-500 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:bg-slate-900"
                >
                  <Icon icon="lucide:x" className="text-base" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setAssigneeModalOpen(true)}
                title="Select employee"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-emerald-700 hover:bg-emerald-50 dark:border-slate-700 dark:bg-slate-900"
              >
                <Icon icon="lucide:external-link" className="text-lg" />
              </button>
            </div>
            <span className="block text-xs text-slate-500 dark:text-slate-400">
              Hand this follow-up to another employee. Leave empty if it isn&apos;t assigned.
            </span>
          </div>

          <label className="block space-y-2 text-sm text-slate-700 dark:text-slate-200">
            <span className="flex items-center justify-between">
              <span>Follow-up Notes</span>
              <span className="text-xs text-slate-400">
                {draftNotes.length}/{NOTES_MAX}
              </span>
            </span>
            <textarea
              value={draftNotes}
              maxLength={NOTES_MAX}
              rows={4}
              placeholder="What was discussed, what was promised, what to do on the next call..."
              onChange={(event) => setDraftNotes(event.target.value)}
              className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            />
            <span className="block text-xs text-slate-500 dark:text-slate-400">
              Saved with this follow-up in the history.
            </span>
          </label>

          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={draft.reminder_enabled}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  reminder_enabled: event.target.checked,
                }))
              }
              className="h-4 w-4 accent-emerald-700"
            />
            Enable follow-up reminder
          </label>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <div className="text-xs font-medium text-slate-500">Last Contacted</div>
              <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                {formatDate(values.last_contacted_at)}
              </div>
            </div>

            <div
              className={`rounded-lg p-3 ${
                isOverdue
                  ? "bg-red-50 text-red-800"
                  : "bg-emerald-50 text-emerald-800"
              }`}
            >
              <div className="text-xs font-medium">
                {isOverdue ? "Follow-up overdue" : "Next Follow-up"}
              </div>
              <div className="mt-1 text-sm font-semibold">
                {formatDate(values.next_follow_up_at, "Not scheduled")}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <div className="text-xs font-medium text-slate-500">Assigned To</div>
              <div className="mt-1 flex min-w-0 items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white">
                <Icon
                  icon={currentAssignee ? "lucide:user-check" : "lucide:user-x"}
                  className={`shrink-0 ${currentAssignee ? "text-emerald-600" : "text-slate-400"}`}
                />
                <span className="truncate" title={currentAssignee?.name}>
                  {currentAssignee?.name ?? "Unassigned"}
                </span>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <div className="text-xs font-medium text-slate-500">Reminder</div>
              <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white">
                <Icon
                  icon={values.reminder_enabled ? "lucide:bell-ring" : "lucide:bell-off"}
                  className={values.reminder_enabled ? "text-emerald-600" : "text-slate-400"}
                />
                {values.reminder_enabled ? "Enabled" : "Off"}
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <Icon icon="lucide:sticky-note" className="text-sm text-amber-500" />
              Latest Follow-up Notes
            </div>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-800 dark:text-slate-200">
              {latestNotes || (
                <span className="text-slate-400">No notes added yet.</span>
              )}
            </p>
          </div>
        </div>
      )}

      {/* Follow-up history */}
      {showHistory && !editing && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-700 dark:bg-slate-900/40">
          <div className="mb-3 flex items-center justify-between">
            <h4 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white">
              <Icon icon="lucide:history" className="text-emerald-600" />
              Follow-up History
            </h4>
            <button
              type="button"
              onClick={() => void loadHistory()}
              disabled={historyLoading}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-500 hover:bg-white hover:text-slate-800 disabled:opacity-50 dark:hover:bg-slate-800"
              title="Refresh"
            >
              <Icon
                icon="lucide:refresh-cw"
                className={historyLoading ? "animate-spin" : ""}
              />
              Refresh
            </button>
          </div>

          {historyError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {historyError}
            </div>
          )}

          {!historyError && historyLoading && history.length === 0 && (
            <div className="flex items-center gap-2 py-4 text-sm text-slate-500">
              <Icon icon="lucide:loader-2" className="animate-spin" />
              Loading history...
            </div>
          )}

          {!historyError && !historyLoading && history.length === 0 && (
            <div className="py-6 text-center text-sm text-slate-500">
              <Icon
                icon="lucide:calendar-x"
                className="mx-auto mb-1 text-2xl text-slate-300"
              />
              No follow-up changes recorded yet.
            </div>
          )}

          {history.length > 0 && (
            <ol className="max-h-[360px] space-y-0 overflow-y-auto pr-1">
              {history.map((entry, index) => (
                <li key={entry.id} className="relative flex gap-3 pb-4 last:pb-0">
                  {index < history.length - 1 && (
                    <span className="absolute left-[11px] top-6 h-[calc(100%-1rem)] w-px bg-slate-200 dark:bg-slate-700" />
                  )}
                  <span
                    className={`relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                      index === 0
                        ? "bg-emerald-600 text-white"
                        : "bg-white text-emerald-700 ring-1 ring-emerald-200 dark:bg-slate-800 dark:ring-emerald-900"
                    }`}
                  >
                    <Icon icon="lucide:calendar-check" className="text-xs" />
                  </span>

                  <div className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-800 dark:text-slate-100">
                        {entry.created_by_name || "Unknown user"}
                      </span>
                      <span className="text-slate-500">
                        {formatDateTime(entry.created_at)}
                      </span>
                    </div>

                    <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        Last contacted: {formatDate(entry.last_contacted_at)}
                      </span>
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                        Next: {formatDate(entry.next_follow_up_at, "Not scheduled")}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 font-medium ${
                          entry.reminder_enabled
                            ? "bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                            : "bg-slate-100 text-slate-500 dark:bg-slate-800"
                        }`}
                      >
                        Reminder {entry.reminder_enabled ? "on" : "off"}
                      </span>
                    </div>

                    {(() => {
                      /* history is newest first: the entry after this one is the previous change */
                      const previous = history[index + 1];
                      const prevId = previous?.assigned_to ?? null;
                      const changed = Boolean(previous) && prevId !== (entry.assigned_to ?? null);

                      if (!entry.assigned_to && !changed) return null;

                      return (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                          <Icon
                            icon={entry.assigned_to ? "lucide:user-check" : "lucide:user-x"}
                            className={entry.assigned_to ? "text-sky-600" : "text-slate-400"}
                          />
                          {entry.assigned_to ? (
                            <>
                              <span className="text-slate-500">
                                {changed && previous?.assigned_to_name
                                  ? "Reassigned to"
                                  : "Assigned to"}
                              </span>
                              <span className="rounded-full bg-sky-50 px-2 py-0.5 font-semibold text-sky-800 dark:bg-sky-950/50 dark:text-sky-300">
                                {entry.assigned_to_name}
                              </span>
                              {changed && previous?.assigned_to_name && (
                                <span className="text-slate-400 line-through">
                                  {previous.assigned_to_name}
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="text-slate-500">
                              Unassigned
                              {previous?.assigned_to_name
                                ? ` (was ${previous.assigned_to_name})`
                                : ""}
                            </span>
                          )}
                        </div>
                      );
                    })()}

                    {entry.notes && (
                      <p className="mt-2 whitespace-pre-wrap break-words border-l-2 border-amber-300 pl-2 text-sm text-slate-700 dark:text-slate-300">
                        {entry.notes}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
      <SalespersonLookupModal
        open={assigneeModalOpen}
        onClose={() => setAssigneeModalOpen(false)}
        onSelect={(employee: Employee) => {
          setDraftAssignee({
            id: employee.id,
            name: `${employee.employee_code}-${employee.display_name}`,
          });
          setAssigneeModalOpen(false);
        }}
      />
    </section>
  );
}
