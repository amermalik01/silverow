// lib/support/ticket-options.ts

/** Fixed choices for support tickets, shared by the form, the filters and the API checks. */

export const TICKET_TYPES = ["Warranty", "Service", "General"] as const;
export type TicketType = (typeof TICKET_TYPES)[number];

export const TICKET_PRIORITIES = ["High", "Medium", "Low"] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

/** Matches support_tickets_status_check. Waiting Return and Repair come from the old ticket screen. */
export const TICKET_STATUSES = [
  "Open",
  "In Progress",
  "Awaiting Parts",
  "Waiting",
  "Waiting Return",
  "Repair",
  "Resolved",
  "Closed",
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

/** Statuses a new ticket can start in. */
export const NEW_TICKET_STATUSES = ["Open", "In Progress", "Awaiting Parts", "Waiting"] as const;

/** Counted as done on the dashboard (Resolved card and tab). */
export const DONE_STATUSES: readonly TicketStatus[] = ["Resolved", "Closed"];

export const TICKET_CATEGORIES = [
  "Technical Issue",
  "Error Code",
  "Battery & Charging",
  "Mechanical",
  "Parts Request",
  "Order & Delivery",
  "Billing",
  "Other",
] as const;

/** Suggestions for a ticket's next action; any other text is allowed too. */
export const TICKET_NEXT_ACTIONS = [
  "Call the customer",
  "Reply to the customer",
  "Check warranty",
  "Order parts",
  "Dispatch replacement part",
  "Book a service",
  "Collect the bike",
] as const;

export const TICKET_DEPARTMENTS = ["After-Sales", "Customer Support", "Technical", "Warranty", "Sales", "Accounts"] as const;

export const TICKET_SOURCES = ["Email", "Phone", "WhatsApp", "Website", "Walk-in", "Dealer", "Manual"] as const;
export type TicketSource = (typeof TICKET_SOURCES)[number];

export const TICKET_TABS = ["all", "mine", "warranty", "service", "open", "resolved"] as const;
export type TicketTab = (typeof TICKET_TABS)[number];

export const TICKET_RANGES = ["7d", "30d", "90d", "year", "all"] as const;
export type TicketRange = (typeof TICKET_RANGES)[number];

export const TICKET_RANGE_LABELS: Record<TicketRange, string> = {
  "7d": "Last 7 Days",
  "30d": "Last 30 Days",
  "90d": "Last 90 Days",
  year: "This Year",
  all: "All Time",
};

export const TICKET_PAGE_SIZE = 10;

/* ── Ticket page tabs ─────────────────────────────────────────────────────── */

export const TICKET_PAGE_TABS = ["details", "communication", "parts", "warranty", "attachments", "history"] as const;
export type TicketPageTab = (typeof TICKET_PAGE_TABS)[number];

/** Ways a ticket's communication is recorded. */
export const COMM_CHANNELS = ["Email", "Note", "Call", "WhatsApp"] as const;
export type CommChannel = (typeof COMM_CHANNELS)[number];

export const COMM_DIRECTIONS = ["Inbound", "Outbound", "Internal"] as const;
export type CommDirection = (typeof COMM_DIRECTIONS)[number];

export const FOLLOW_UP_REMINDERS = ["None", "On the day", "1 day before", "2 days before", "1 week before"] as const;
export type FollowUpReminder = (typeof FOLLOW_UP_REMINDERS)[number];

/** Who pays for a part or a service line. */
export const COST_ALLOCATIONS = ["Warranty", "Customer Charge", "Goodwill", "Other"] as const;
export type CostAllocation = (typeof COST_ALLOCATIONS)[number];

export const CLAIM_TYPES = ["Parts Replacement", "Repair", "Full Replacement", "Refund"] as const;
export type ClaimType = (typeof CLAIM_TYPES)[number];

export const CLAIM_STATUSES = ["Draft", "Submitted", "Approved", "Rejected", "Credited"] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

/** Groups on the History tab. */
export const HISTORY_KINDS = ["created", "status", "communication", "parts", "warranty", "attachment", "edit", "other"] as const;
export type HistoryKind = (typeof HISTORY_KINDS)[number];

export const HISTORY_FILTERS = ["all", "communication", "parts", "warranty", "status", "other"] as const;
export type HistoryFilter = (typeof HISTORY_FILTERS)[number];

export const HISTORY_FILTER_LABELS: Record<HistoryFilter, string> = {
  all: "All Activities",
  communication: "Communications",
  parts: "Parts & Service",
  warranty: "Warranty",
  status: "Status Changes",
  other: "Other Activities",
};
