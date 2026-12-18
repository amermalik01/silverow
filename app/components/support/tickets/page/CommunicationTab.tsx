// app/components/support/tickets/page/CommunicationTab.tsx
// Emails, replies, calls, notes and WhatsApp messages on a ticket, who is involved,
// and the next follow-up. Messages are recorded here; nothing is sent from Silvin yet.

"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";
import useSWR, { useSWRConfig } from "swr";
import { toast } from "sonner";

import { DatePicker } from "@/components/ui/date-picker";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  COMM_CHANNELS,
  FOLLOW_UP_REMINDERS,
  type CommChannel,
  type FollowUpReminder,
} from "@/lib/support/ticket-options";
import type {
  SupportTicketCommunication,
  SupportTicketCommunicationPage,
  SupportTicketDetail,
  SupportTicketOptions,
} from "@/types/support/ticket";

import { fetchData, inputClass, outlineButtonClass, postJson, primaryButtonClass, selectClass, sendJson } from "../ticketUi";
import { Avatar, Card, TabError, TabSkeleton } from "./pageUi";

const CHANNEL_LABEL: Record<CommChannel, string> = {
  Email: "Emails",
  Call: "Phone Calls",
  Note: "Notes",
  WhatsApp: "WhatsApp",
};

const CHANNEL_ICON: Record<CommChannel, string> = {
  Email: "tabler:mail",
  Call: "tabler:phone",
  Note: "tabler:notes",
  WhatsApp: "tabler:brand-whatsapp",
};

const COMPOSER_TABS: { channel: CommChannel; label: string; icon: string }[] = [
  { channel: "Email", label: "Email", icon: "tabler:mail" },
  { channel: "Note", label: "Note", icon: "tabler:notes" },
  { channel: "Call", label: "Call Log", icon: "tabler:phone" },
  { channel: "WhatsApp", label: "WhatsApp", icon: "tabler:brand-whatsapp" },
];

function entryTitle(m: SupportTicketCommunication): string {
  const inbound = m.direction === "Inbound";
  switch (m.channel) {
    case "Email":
      return inbound ? "Email – From Customer" : "Reply – Sent to Customer";
    case "Call":
      return inbound ? "Phone Call – Inbound" : "Phone Call – Outbound";
    case "WhatsApp":
      return inbound ? "WhatsApp – From Customer" : "WhatsApp – Sent to Customer";
    default:
      return "Internal Note";
  }
}

function entryIcon(m: SupportTicketCommunication): string {
  if (m.channel === "Email" && m.direction === "Outbound") return "tabler:arrow-back-up";
  return CHANNEL_ICON[m.channel];
}

/** Ready-made text for the message box. */
const templates = (customer: string, ticketNo: string) => [
  {
    label: "Acknowledge",
    text: `Hi ${customer},\n\nThanks for getting in touch. We have logged this as ticket ${ticketNo} and will come back to you shortly.`,
  },
  {
    label: "Checking warranty",
    text: `Hi ${customer},\n\nThanks for your message. We are checking your warranty and will confirm the next steps shortly.`,
  },
  {
    label: "Part dispatched",
    text: `Hi ${customer},\n\nThe replacement part has been dispatched. We will share the tracking details as soon as we have them.`,
  },
  {
    label: "Resolved",
    text: `Hi ${customer},\n\nWe believe this is now resolved. Please reply if anything is still not right and we will pick it up again.`,
  },
];

function Composer({
  ticket,
  initial,
  onSaved,
}: {
  ticket: SupportTicketDetail;
  initial: CommChannel;
  onSaved: () => Promise<void>;
}) {
  const [channel, setChannel] = useState<CommChannel>(initial);
  const [direction, setDirection] = useState<"Inbound" | "Outbound">("Outbound");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [minutes, setMinutes] = useState("");
  const [saving, setSaving] = useState(false);
  const boxRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (initial === "Note") boxRef.current?.focus();
  }, [initial]);

  const firstName = ticket.customer_name.split(/\s+/)[0] ?? ticket.customer_name;

  const save = async () => {
    if (!body.trim()) {
      toast.error("Write the message first");
      boxRef.current?.focus();
      return;
    }
    setSaving(true);
    try {
      const payload =
        channel === "Note"
          ? { channel, body }
          : channel === "Email"
            ? { channel, direction, subject, body }
            : channel === "Call"
              ? { channel, direction, call_minutes: minutes || "0", body }
              : { channel, direction, body };
      await postJson(`/api/support/tickets/${ticket.id}/communications`, payload);
      setBody("");
      setSubject("");
      setMinutes("");
      toast.success(channel === "Note" ? "Note added" : `${COMPOSER_TABS.find((c) => c.channel === channel)?.label} recorded`);
      await onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the message");
    } finally {
      setSaving(false);
    }
  };

  const directionLabels =
    channel === "Call" ? (["Incoming", "Outgoing"] as const) : (["Received from customer", "Sent to customer"] as const);

  const action = { Email: "Log Email", Note: "Add Note", Call: "Log Call", WhatsApp: "Log Message" }[channel];

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-700">
      <div role="tablist" className="flex gap-1 border-b border-slate-100 px-3 dark:border-slate-800">
        {COMPOSER_TABS.map((c) => (
          <button
            key={c.channel}
            type="button"
            role="tab"
            aria-selected={channel === c.channel}
            onClick={() => setChannel(c.channel)}
            className={`relative flex items-center gap-1.5 px-3 py-3 text-sm font-semibold ${
              channel === c.channel ? "text-emerald-800 dark:text-emerald-300" : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
            }`}
          >
            <Icon icon={c.icon} className="text-base" />
            {c.label}
            {channel === c.channel && <span className="absolute inset-x-1 bottom-0 h-[3px] rounded-t bg-emerald-700" />}
          </button>
        ))}
      </div>

      <div className="space-y-3 p-4">
        {channel !== "Note" && (
          <div className="flex flex-wrap items-center gap-2">
            {(["Inbound", "Outbound"] as const).map((d, i) => (
              <button
                key={d}
                type="button"
                onClick={() => setDirection(d)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  direction === d
                    ? "border-emerald-600 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                }`}
              >
                {directionLabels[i]}
              </button>
            ))}
            {channel === "Call" && (
              <label className="ml-auto flex items-center gap-2 text-xs font-semibold text-slate-600">
                Minutes
                <input
                  type="number"
                  min={0}
                  max={1440}
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value)}
                  className={`${inputClass} h-8 w-20 py-1 text-sm`}
                />
              </label>
            )}
          </div>
        )}

        {channel === "Email" && (
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            maxLength={255}
            placeholder={`Subject (e.g. Re: ${ticket.subject})`}
            className={inputClass}
          />
        )}

        <textarea
          ref={boxRef}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={4}
          maxLength={10000}
          placeholder={
            channel === "Note"
              ? "Write an internal note…"
              : channel === "Call"
                ? "What was discussed on the call?"
                : "Type your message…"
          }
          className={`${inputClass} resize-y`}
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex items-center gap-1.5 text-xs text-slate-500">
            <Icon icon="tabler:info-circle" className="text-sm" />
            {channel === "Note"
              ? "Notes are only seen by your team."
              : "Recorded on the ticket. Sending from Silvin comes with Connect Email."}
          </p>
          <div className="flex items-center gap-2">
            {channel !== "Note" && channel !== "Call" && (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <button type="button" className={`${outlineButtonClass} border-slate-200 text-slate-700`}>
                    Templates
                    <Icon icon="tabler:chevron-down" className="text-base" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56 border border-slate-200 dark:border-slate-700">
                  {templates(firstName, ticket.ticket_no).map((tpl) => (
                    <DropdownMenuItem
                      key={tpl.label}
                      className="text-sm"
                      onSelect={() => {
                        setDirection("Outbound");
                        setBody(tpl.text);
                      }}
                    >
                      {tpl.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <button type="button" onClick={save} disabled={saving} className={primaryButtonClass}>
              <Icon icon={saving ? "tabler:loader-2" : "tabler:send"} className={`text-base ${saving ? "animate-spin" : ""}`} />
              {action}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

function AddParticipant({ ticket, taken, onAdded }: { ticket: SupportTicketDetail; taken: string[]; onAdded: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [userId, setUserId] = useState("");
  const [saving, setSaving] = useState(false);
  const { data: options } = useSWR<SupportTicketOptions>(
    open ? "/api/support/tickets/options" : null,
    fetchData<SupportTicketOptions>,
  );

  const available = options?.users.filter((u) => !taken.includes(u.id)) ?? [];

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${outlineButtonClass} h-8 px-3 py-1 text-sm`}>
        <Icon icon="tabler:plus" className="text-base" />
        Add
      </button>
    );
  }

  const add = async () => {
    if (!userId) return;
    setSaving(true);
    try {
      await postJson(`/api/support/tickets/${ticket.id}/participants`, { user_id: userId });
      toast.success("Participant added");
      setOpen(false);
      setUserId("");
      await onAdded();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add the participant");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex items-center gap-1.5">
      <select value={userId} onChange={(e) => setUserId(e.target.value)} className={`${selectClass} h-8 w-40 py-1 text-sm`} autoFocus>
        <option value="">{options ? (available.length ? "Choose someone" : "Everyone is added") : "Loading…"}</option>
        {available.map((u) => (
          <option key={u.id} value={u.id}>
            {u.name}
          </option>
        ))}
      </select>
      <button type="button" onClick={add} disabled={!userId || saving} className={`${primaryButtonClass} h-8 px-2.5 py-1`} aria-label="Add participant">
        <Icon icon="tabler:check" className="text-base" />
      </button>
      <button
        type="button"
        onClick={() => setOpen(false)}
        className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
        aria-label="Cancel"
      >
        <Icon icon="tabler:x" className="text-base" />
      </button>
    </div>
  );
}

const ROLE_BADGE = {
  Primary: "bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300",
  Owner: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
  Follower: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
};

function FollowUp({ ticket, canEdit }: { ticket: SupportTicketDetail; canEdit: boolean }) {
  const { mutate } = useSWRConfig();

  const save = async (date: string, reminder: FollowUpReminder) => {
    try {
      await sendJson(`/api/support/tickets/${ticket.id}/follow-up`, "PUT", {
        follow_up_date: date,
        follow_up_reminder: reminder,
      });
      await mutate(`/api/support/tickets/${ticket.id}`);
      toast.success(date ? `Follow-up set for ${format(parseISO(date), "d MMM yyyy")}` : "Follow-up cleared");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the follow-up");
    }
  };

  const date = ticket.follow_up_date ?? "";
  const reminder = ticket.follow_up_reminder ?? "On the day";

  return (
    <Card title="Next Follow-up" icon="solar:calendar-linear">
      <div className="space-y-3 text-sm">
        <div>
          <span className="mb-1 block font-medium text-slate-600 dark:text-slate-400">Follow-up Date</span>
          <DatePicker
            id="ticket-follow-up"
            value={date ? parseISO(date) : undefined}
            onChange={(d) => void save(d ? format(d, "yyyy-MM-dd") : "", reminder)}
            minDate={new Date()}
            disabled={!canEdit}
            placeholder="No follow-up"
          />
        </div>
        <label className="block">
          <span className="mb-1 block font-medium text-slate-600 dark:text-slate-400">Reminder</span>
          <select
            value={reminder}
            onChange={(e) => void save(date, e.target.value as FollowUpReminder)}
            disabled={!canEdit || !date}
            className={selectClass}
          >
            {FOLLOW_UP_REMINDERS.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
      </div>
    </Card>
  );
}

export default function CommunicationTab({
  ticket,
  canEdit,
  compose,
}: {
  ticket: SupportTicketDetail;
  canEdit: boolean;
  compose: string | null;
}) {
  const { mutate } = useSWRConfig();
  const [channel, setChannel] = useState<CommChannel | "">("");

  const key = `/api/support/tickets/${ticket.id}/communications?channel=${channel}`;
  const { data, error } = useSWR<SupportTicketCommunicationPage, Error>(key, fetchData<SupportTicketCommunicationPage>, {
    keepPreviousData: true,
  });

  const refresh = async () => {
    await mutate((k) => typeof k === "string" && k.startsWith(`/api/support/tickets/${ticket.id}`));
  };

  if (error && !data) return <TabError message={error.message} />;
  if (!data) return <TabSkeleton />;

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      <Card
        title="Communication"
        icon="solar:chat-round-line-linear"
        className="xl:col-span-8"
        action={
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value as CommChannel | "")}
            className={`${selectClass} h-9 w-48 py-1.5 text-sm`}
            aria-label="Show"
          >
            <option value="">All Communication</option>
            {COMM_CHANNELS.map((c) => (
              <option key={c} value={c}>
                {CHANNEL_LABEL[c]}
              </option>
            ))}
          </select>
        }
      >
        <div className="space-y-4">
          {data.items.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              {channel ? `No ${CHANNEL_LABEL[channel].toLowerCase()} yet.` : "No communication yet. Record the first message below."}
            </p>
          ) : (
            <ol className="space-y-3">
              {data.items.map((m) => {
                const reply = m.direction === "Outbound";
                return (
                  <li key={m.id} className="grid grid-cols-[44px_1fr] gap-3">
                    <span
                      className={`flex h-11 w-11 items-center justify-center rounded-full ${
                        reply ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-emerald-700 dark:bg-slate-800"
                      }`}
                    >
                      <Icon icon={entryIcon(m)} className="text-xl" />
                    </span>
                    <article
                      className={`rounded-lg border px-4 py-3 text-sm ${
                        reply
                          ? "border-emerald-100 bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/20"
                          : "border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      <header className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-slate-900 dark:text-slate-100">{entryTitle(m)}</p>
                          <p className="text-xs text-slate-500">
                            {m.direction === "Inbound" ? (
                              <>
                                {m.contact_name}
                                {m.contact_address && ` (${m.contact_address})`}
                              </>
                            ) : (
                              (m.created_by_name ?? "—")
                            )}
                            {m.channel === "Call" && m.call_minutes !== null && (
                              <>
                                {" "}
                                • <span className="text-emerald-700">●</span> {m.call_minutes} min
                              </>
                            )}
                          </p>
                        </div>
                        <time className="whitespace-nowrap text-xs text-slate-500">
                          {format(parseISO(m.occurred_at), "d MMM yyyy, HH:mm")}
                        </time>
                      </header>
                      {m.subject && <p className="mt-1.5 font-medium text-slate-800 dark:text-slate-200">{m.subject}</p>}
                      <p className="mt-1.5 whitespace-pre-line break-words text-slate-700 dark:text-slate-300">{m.body}</p>
                    </article>
                  </li>
                );
              })}
            </ol>
          )}

          {canEdit && <Composer ticket={ticket} initial={compose === "note" ? "Note" : "Email"} onSaved={refresh} />}
        </div>
      </Card>

      <div className="space-y-4 xl:col-span-4">
        <Card title="Communication Summary" icon="solar:letter-linear" bodyClassName="p-2">
          <ul className="text-sm">
            {COMM_CHANNELS.map((c) => (
              <li key={c}>
                <button
                  type="button"
                  onClick={() => setChannel(c)}
                  className="flex w-full items-center justify-between rounded-lg px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                >
                  <span className="flex items-center gap-3 text-slate-700 dark:text-slate-300">
                    <Icon icon={CHANNEL_ICON[c]} className="text-lg text-slate-500" />
                    {CHANNEL_LABEL[c]}
                  </span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{data.counts[c]}</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>

        <Card
          title="Participants"
          icon="tabler:users"
          action={
            canEdit ? (
              <AddParticipant ticket={ticket} taken={data.participants.map((p) => p.key)} onAdded={refresh} />
            ) : undefined
          }
        >
          <ul className="space-y-3">
            {data.participants.map((p) => (
              <li key={`${p.role}-${p.key}`} className="flex items-center gap-3">
                <Avatar name={p.name} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{p.name}</p>
                  <p className="truncate text-xs text-slate-500">{p.subtitle}</p>
                </div>
                <span className={`rounded-md px-2.5 py-1 text-xs font-semibold ${ROLE_BADGE[p.role]}`}>{p.role}</span>
              </li>
            ))}
          </ul>
        </Card>

        <FollowUp ticket={ticket} canEdit={canEdit} />
      </div>
    </div>
  );
}
