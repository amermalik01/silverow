// types/support/ticket.ts

import type {
  ClaimStatus,
  ClaimType,
  CommChannel,
  CommDirection,
  CostAllocation,
  FollowUpReminder,
  HistoryFilter,
  HistoryKind,
  TicketPriority,
  TicketStatus,
  TicketType,
} from "@/lib/support/ticket-options";

export interface SupportTicketRow {
  id: string;
  ticket_no: string;
  subject: string;
  customer_name: string;
  email: string | null;
  product_name: string | null;
  serial_no: string | null;
  ticket_type: TicketType;
  priority: TicketPriority;
  status: TicketStatus;
  source: string;
  assigned_to_id: string | null;
  assigned_to_name: string | null;
  created_at: string;
}

export interface SupportTicketPage {
  rows: SupportTicketRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface SupportTicketSummary {
  total: number;
  open: number;
  inProgress: number;
  resolved: number;
}

export interface SupportTicketUserOption {
  id: string;
  name: string;
  email: string;
}

export interface SupportTicketCustomerOption {
  id: string;
  name: string;
  code: string | null;
  email: string | null;
  phone: string | null;
}

/** A product (item) a ticket can be about. */
export interface SupportTicketProductOption {
  id: string;
  code: string;
  name: string;
  /** Standard cost, used as the unit cost when the item is added as a part. */
  cost: number;
}

/** A sales order a ticket can be about. */
export interface SupportTicketOrderOption {
  id: string;
  order_no: string;
  customer_name: string | null;
  order_date: string;
  status: string;
}

export interface SupportTicketOptions {
  users: SupportTicketUserOption[];
  myUserId: string;
}

export interface CreatedSupportTicket {
  id: string;
  ticket_no: string;
}

export interface SupportTicketActivity {
  id: string;
  previous_status: string | null;
  new_status: string;
  changed_by_name: string | null;
  changed_at: string;
  remarks: string | null;
}

/** One ticket with everything the view and edit screens show. */
export interface SupportTicketDetail {
  id: string;
  ticket_no: string;
  subject: string;
  customer_id: string | null;
  customer_name: string;
  email: string | null;
  phone: string | null;
  item_id: string | null;
  item_code: string | null;
  product_name: string | null;
  /** The linked item's picture, if it has one. */
  item_image: string | null;
  serial_no: string | null;
  sales_order_id: string | null;
  order_no: string | null;
  ticket_type: TicketType;
  category: string | null;
  priority: TicketPriority;
  status: TicketStatus;
  assigned_to_id: string | null;
  assigned_to_name: string | null;
  department: string | null;
  source: string;
  description: string;
  next_action: string | null;
  due_date: string | null;
  open_date: string;
  close_date: string | null;
  created_at: string;
  created_by_name: string | null;
  updated_at: string;
  activity: SupportTicketActivity[];
  /** Date the order was placed, when the ticket is linked to a sales order. */
  order_date: string | null;
  purchase_date: string | null;
  warranty_until: string | null;
  follow_up_date: string | null;
  follow_up_reminder: FollowUpReminder | null;
  communication_count: number;
  attachment_count: number;
}

/* ── Ticket page tabs ─────────────────────────────────────────────────────── */

export interface SupportTicketCommunication {
  id: string;
  channel: CommChannel;
  direction: CommDirection;
  subject: string | null;
  body: string;
  contact_name: string | null;
  contact_address: string | null;
  call_minutes: number | null;
  occurred_at: string;
  created_by_name: string | null;
}

export interface SupportTicketParticipant {
  /** user id, or "customer" for the ticket's customer. */
  key: string;
  name: string;
  subtitle: string;
  role: "Primary" | "Owner" | "Follower";
}

export interface SupportTicketCommunicationPage {
  items: SupportTicketCommunication[];
  counts: Record<CommChannel, number>;
  participants: SupportTicketParticipant[];
}

export interface SupportTicketPartLine {
  id: string;
  item_id: string | null;
  item_code: string;
  description: string;
  quantity: number;
  unit_cost: number;
  allocation: CostAllocation;
}

export interface SupportTicketServiceLine {
  id: string;
  service_name: string;
  description: string | null;
  hours: number;
  rate: number;
  allocation: CostAllocation;
}

export interface SupportTicketCosts {
  parts: SupportTicketPartLine[];
  services: SupportTicketServiceLine[];
  notes: string;
  /** The company's Standard VAT rate, in percent. */
  vat_rate: number;
  currency: string;
}

export interface SupportWarrantyClaim {
  id: string;
  claim_no: string;
  supplier_id: string | null;
  supplier_name: string;
  claim_type: ClaimType;
  status: ClaimStatus;
  amount: number;
  submitted_date: string | null;
  reference: string | null;
  notes: string | null;
  created_at: string;
  created_by_name: string | null;
}

export interface SupportTicketWarranty {
  purchase_date: string | null;
  warranty_until: string | null;
  order_no: string | null;
  order_date: string | null;
  product_name: string | null;
  serial_no: string | null;
  /** Parts and services allocated to warranty on this ticket. */
  warranty_cost: number;
  claims: SupportWarrantyClaim[];
}

export interface SupportTicketSupplierOption {
  id: string;
  name: string;
  code: string | null;
}

export interface SupportTicketHistoryEntry {
  id: string;
  kind: HistoryKind;
  title: string;
  detail: string | null;
  user_id: string | null;
  user_name: string | null;
  at: string;
}

export interface SupportTicketHistory {
  entries: SupportTicketHistoryEntry[];
  counts: Record<Exclude<HistoryFilter, "all">, number>;
  users: { id: string; name: string }[];
}

/** What a quick change replaced, so it can be undone. */
export interface SupportTicketQuickChangeResult {
  ticket_no: string;
  previous: { status: TicketStatus; priority: TicketPriority };
  current: { status: TicketStatus; priority: TicketPriority };
}
