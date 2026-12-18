// app/components/support/tickets/page/HistoryTab.tsx

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";
import useSWR from "swr";

import { DatePicker } from "@/components/ui/date-picker";
import {
  HISTORY_FILTERS,
  HISTORY_FILTER_LABELS,
  type HistoryFilter,
  type HistoryKind,
} from "@/lib/support/ticket-options";
import type { SupportTicketDetail, SupportTicketHistory } from "@/types/support/ticket";

import { fetchData, selectClass } from "../ticketUi";
import { Card, TabError, TabSkeleton } from "./pageUi";

const KIND_ICON: Record<HistoryKind, string> = {
  created: "tabler:plus",
  status: "tabler:refresh",
  communication: "tabler:message-circle",
  parts: "tabler:tool",
  warranty: "tabler:shield-check",
  attachment: "tabler:paperclip",
  edit: "tabler:pencil",
  other: "tabler:user-plus",
};

export function HistoryIcon({ kind, className = "" }: { kind: HistoryKind; className?: string }) {
  return <Icon icon={KIND_ICON[kind]} className={className} />;
}

const SUMMARY: { key: Exclude<HistoryFilter, "all">; icon: string }[] = [
  { key: "communication", icon: "tabler:mail" },
  { key: "parts", icon: "tabler:tool" },
  { key: "warranty", icon: "tabler:shield-check" },
  { key: "status", icon: "tabler:refresh" },
  { key: "other", icon: "tabler:file-text" },
];

const toIso = (date: Date | undefined) => (date ? format(date, "yyyy-MM-dd") : "");

export default function HistoryTab({ ticket }: { ticket: SupportTicketDetail }) {
  const [type, setType] = useState<HistoryFilter>("all");
  const [user, setUser] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const query = new URLSearchParams({ type, user, from, to }).toString();
  const { data, error, isLoading } = useSWR<SupportTicketHistory, Error>(
    `/api/support/tickets/${ticket.id}/history?${query}`,
    fetchData<SupportTicketHistory>,
    { keepPreviousData: true },
  );

  if (error && !data) return <TabError message={error.message} />;
  if (!data) return <TabSkeleton />;

  const total = Object.values(data.counts).reduce((sum, n) => sum + n, 0);
  const filtered = type !== "all" || user || from || to;

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      <Card title="Ticket History" icon="solar:history-linear" className="xl:col-span-8">
        {data.entries.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            {filtered ? "Nothing matches these filters." : "No activity yet."}
          </p>
        ) : (
          <ol className={`relative space-y-3 ${isLoading ? "opacity-60" : ""}`}>
            <span className="absolute bottom-4 left-[19px] top-4 w-px bg-slate-200 dark:bg-slate-700" aria-hidden />
            {data.entries.map((e, i) => (
              <li key={e.id} className="relative grid grid-cols-[40px_150px_1fr] items-start gap-4">
                <span className="z-10 flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-emerald-700 dark:border-slate-700 dark:bg-slate-900">
                  <HistoryIcon kind={e.kind} className="text-lg" />
                </span>
                <div className="pt-1 text-sm">
                  <p className="font-semibold text-slate-800 dark:text-slate-100">{format(parseISO(e.at), "d MMM yyyy, HH:mm")}</p>
                  <p className="text-slate-500">{e.user_name ?? "System"}</p>
                </div>
                <div
                  className={`rounded-lg border px-4 py-3 text-sm ${
                    i === 0 && !filtered
                      ? "border-emerald-200 bg-emerald-50/70 dark:border-emerald-900 dark:bg-emerald-950/20"
                      : "border-slate-200 dark:border-slate-700"
                  }`}
                >
                  <p className="font-semibold text-slate-900 dark:text-slate-100">{e.title}</p>
                  {e.detail && <p className="mt-0.5 whitespace-pre-line break-words text-slate-600 dark:text-slate-400">{e.detail}</p>}
                </div>
              </li>
            ))}
          </ol>
        )}
      </Card>

      <div className="space-y-4 xl:col-span-4">
        <Card
          title="History Filters"
          icon="tabler:filter"
          action={
            filtered ? (
              <button
                type="button"
                onClick={() => {
                  setType("all");
                  setUser("");
                  setFrom("");
                  setTo("");
                }}
                className="text-sm font-semibold text-emerald-700 underline underline-offset-2"
              >
                Reset
              </button>
            ) : undefined
          }
        >
          <div className="space-y-3 text-sm">
            <label className="grid grid-cols-[90px_1fr] items-center gap-3">
              <span className="text-slate-600 dark:text-slate-400">Type</span>
              <select value={type} onChange={(e) => setType(e.target.value as HistoryFilter)} className={selectClass}>
                {HISTORY_FILTERS.map((f) => (
                  <option key={f} value={f}>
                    {HISTORY_FILTER_LABELS[f]}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid grid-cols-[90px_1fr] items-center gap-3">
              <span className="text-slate-600 dark:text-slate-400">User</span>
              <select value={user} onChange={(e) => setUser(e.target.value)} className={selectClass}>
                <option value="">All Users</option>
                {data.users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-[90px_1fr] items-center gap-3">
              <span className="text-slate-600 dark:text-slate-400">From</span>
              <DatePicker
                id="history-from"
                value={from ? parseISO(from) : undefined}
                onChange={(d) => setFrom(toIso(d))}
                maxDate={to ? parseISO(to) : undefined}
                placeholder="Any date"
              />
            </div>
            <div className="grid grid-cols-[90px_1fr] items-center gap-3">
              <span className="text-slate-600 dark:text-slate-400">To</span>
              <DatePicker
                id="history-to"
                value={to ? parseISO(to) : undefined}
                onChange={(d) => setTo(toIso(d))}
                minDate={from ? parseISO(from) : undefined}
                placeholder="Any date"
              />
            </div>
          </div>
        </Card>

        <Card title="Activity Summary" icon="tabler:users" bodyClassName="p-2">
          <ul className="text-sm">
            {SUMMARY.map((s) => (
              <li key={s.key}>
                <button
                  type="button"
                  onClick={() => setType(s.key)}
                  className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                >
                  <span className="flex items-center gap-3 text-slate-700 dark:text-slate-300">
                    <Icon icon={s.icon} className="text-lg text-slate-500" />
                    {HISTORY_FILTER_LABELS[s.key]}
                  </span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{data.counts[s.key]}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-1 flex items-center justify-between rounded-lg bg-emerald-50 px-3 py-3 font-bold text-slate-900 dark:bg-emerald-950/30 dark:text-slate-100">
            Total Activities
            <span className="text-lg">{total}</span>
          </div>
        </Card>
      </div>
    </div>
  );
}
