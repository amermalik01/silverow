// lib/validations/support-ticket.schema.ts

import { z } from "zod";

import {
  NEW_TICKET_STATUSES,
  TICKET_CATEGORIES,
  TICKET_DEPARTMENTS,
  TICKET_PRIORITIES,
  TICKET_RANGES,
  TICKET_SOURCES,
  TICKET_STATUSES,
  TICKET_TABS,
  TICKET_TYPES,
} from "@/lib/support/ticket-options";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a valid date");

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} can be at most ${max} characters`)
    .optional()
    .transform((value) => (value ? value : null));

/** "" or a known choice; "" is stored as no value. */
const optionalChoice = <T extends readonly [string, ...string[]]>(choices: T, message: string) =>
  z
    .union([z.enum(choices, message), z.literal("")])
    .optional()
    .transform((value) => (value ? value : null));

const ticketFields = {
  subject: z.string().trim().min(1, "Enter a subject").max(255, "The subject can be at most 255 characters"),

  customer_id: z
    .union([z.guid("Choose a customer from the list"), z.literal("")])
    .optional()
    .transform((value) => (value ? value : null)),
  customer_name: z.string().trim().min(1, "Enter the customer").max(255, "The customer name is too long"),
  email: z
    .union([z.email("Enter a valid email address").max(255), z.literal("")])
    .optional()
    .transform((value) => (value ? value : null)),
  phone: optionalText(50, "The phone number"),

  /* Product and order are picked from the system. The names only matter for an old
     ticket whose product or order was typed before they were linked. */
  item_id: z
    .union([z.guid("Choose a product from the list"), z.literal("")])
    .optional()
    .transform((value) => (value ? value : null)),
  product_name: optionalText(255, "The product"),
  sales_order_id: z
    .union([z.guid("Choose an order from the list"), z.literal("")])
    .optional()
    .transform((value) => (value ? value : null)),
  order_no: optionalText(100, "The order number"),
  serial_no: optionalText(100, "The serial number"),

  ticket_type: z.enum(TICKET_TYPES, "Choose a ticket type"),
  category: optionalChoice(TICKET_CATEGORIES, "Choose a category from the list"),
  priority: z.enum(TICKET_PRIORITIES, "Choose a priority"),
  assigned_to: z
    .union([z.guid("Choose who it is assigned to"), z.literal("")])
    .optional()
    .transform((value) => (value ? value : null)),
  department: optionalChoice(TICKET_DEPARTMENTS, "Choose a department from the list"),
  source: z.enum(TICKET_SOURCES, "Choose where the ticket came from"),

  description: z.string().trim().max(5000, "The description can be at most 5000 characters").optional().default(""),
  next_action: optionalText(255, "The next action"),
  due_date: z
    .union([isoDate, z.literal("")])
    .optional()
    .transform((value) => (value ? value : null)),
};

export const supportTicketCreateSchema = z.object({
  ...ticketFields,
  status: z.enum(NEW_TICKET_STATUSES, "Choose a status"),
});

/** Editing can use every status, including Resolved and Closed. */
export const supportTicketUpdateSchema = z.object({
  ...ticketFields,
  status: z.enum(TICKET_STATUSES, "Choose a status"),
});

/** Quick change from the ⋮ menu or the status button: one or both. */
export const supportTicketQuickChangeSchema = z
  .object({
    status: z.enum(TICKET_STATUSES, "Choose a status").optional(),
    priority: z.enum(TICKET_PRIORITIES, "Choose a priority").optional(),
  })
  .refine((v) => v.status !== undefined || v.priority !== undefined, "Choose a status or a priority");

export const supportTicketFilterSchema = z.object({
  tab: z.enum(TICKET_TABS).optional().default("all"),
  type: z.enum(TICKET_TYPES).optional(),
  priority: z.enum(TICKET_PRIORITIES).optional(),
  status: z.enum(TICKET_STATUSES).optional(),
  range: z.enum(TICKET_RANGES).optional().default("30d"),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(100000).optional().default(1),
});

export const supportTicketSummarySchema = z.object({
  range: z.enum(TICKET_RANGES).optional().default("30d"),
});

export type SupportTicketCreateInput = z.infer<typeof supportTicketCreateSchema>;
export type SupportTicketUpdateInput = z.infer<typeof supportTicketUpdateSchema>;
export type SupportTicketQuickChange = z.infer<typeof supportTicketQuickChangeSchema>;
export type SupportTicketFilter = z.infer<typeof supportTicketFilterSchema>;
