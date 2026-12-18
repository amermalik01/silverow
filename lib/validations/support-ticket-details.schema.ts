// lib/validations/support-ticket-details.schema.ts
// What the ticket page's tabs send: communication, follow-up, parts & services, warranty.

import { z } from "zod";

import {
  CLAIM_STATUSES,
  CLAIM_TYPES,
  COST_ALLOCATIONS,
  FOLLOW_UP_REMINDERS,
  HISTORY_FILTERS,
} from "@/lib/support/ticket-options";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a valid date");

const optionalDate = z
  .union([isoDate, z.literal("")])
  .optional()
  .transform((value) => (value ? value : null));

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} can be at most ${max} characters`)
    .optional()
    .transform((value) => (value ? value : null));

const optionalGuid = (message: string) =>
  z
    .union([z.guid(message), z.literal("")])
    .optional()
    .transform((value) => (value ? value : null));

const body = z.string().trim().min(1, "Write the message").max(10000, "The message can be at most 10000 characters");

/** One entry on the Communication tab. Email and WhatsApp are recorded here, not sent. */
export const supportCommunicationSchema = z.discriminatedUnion("channel", [
  z.object({
    channel: z.literal("Email"),
    direction: z.enum(["Inbound", "Outbound"], "Choose received or sent"),
    subject: optionalText(255, "The subject"),
    body,
  }),
  z.object({
    channel: z.literal("WhatsApp"),
    direction: z.enum(["Inbound", "Outbound"], "Choose received or sent"),
    body,
  }),
  z.object({
    channel: z.literal("Call"),
    direction: z.enum(["Inbound", "Outbound"], "Choose incoming or outgoing"),
    call_minutes: z.coerce
      .number("Enter the call length in minutes")
      .int("Enter whole minutes")
      .min(0, "Enter the call length in minutes")
      .max(1440, "A call can be at most 1440 minutes"),
    body,
  }),
  z.object({
    channel: z.literal("Note"),
    body,
  }),
]);

export const supportParticipantSchema = z.object({
  user_id: z.guid("Choose who to add"),
});

export const supportFollowUpSchema = z.object({
  follow_up_date: optionalDate,
  follow_up_reminder: z.enum(FOLLOW_UP_REMINDERS, "Choose a reminder"),
});

const money = (label: string) =>
  z.coerce.number(`Enter the ${label}`).min(0, `The ${label} can't be negative`).max(9_999_999, `The ${label} is too large`);

export const supportCostsSchema = z.object({
  parts: z
    .array(
      z.object({
        item_id: z.guid("Choose a part from the list"),
        description: z.string().trim().min(1, "Describe each part").max(255, "A part description is too long"),
        quantity: z.coerce.number("Enter a quantity").gt(0, "A part's quantity must be more than 0").max(100000),
        unit_cost: money("unit cost"),
        allocation: z.enum(COST_ALLOCATIONS, "Choose who pays for each part"),
      }),
    )
    .max(200, "A ticket can have at most 200 parts"),
  services: z
    .array(
      z.object({
        service_name: z.string().trim().min(1, "Name each service").max(150, "A service name is too long"),
        description: optionalText(255, "A service description"),
        hours: z.coerce.number("Enter the hours").gt(0, "A service's hours must be more than 0").max(1000),
        rate: money("rate"),
        allocation: z.enum(COST_ALLOCATIONS, "Choose who pays for each service"),
      }),
    )
    .max(200, "A ticket can have at most 200 services"),
  notes: z.string().trim().max(5000, "The notes can be at most 5000 characters").optional().default(""),
});

export const supportWarrantyDatesSchema = z
  .object({
    purchase_date: optionalDate,
    warranty_until: optionalDate,
  })
  .refine((v) => !v.purchase_date || !v.warranty_until || v.warranty_until >= v.purchase_date, {
    message: "The warranty can't end before the purchase date",
    path: ["warranty_until"],
  });

export const supportClaimCreateSchema = z.object({
  supplier_id: optionalGuid("Choose a supplier from the list"),
  supplier_name: z.string().trim().min(1, "Choose the supplier").max(255, "The supplier name is too long"),
  claim_type: z.enum(CLAIM_TYPES, "Choose the claim type"),
  status: z.enum(["Draft", "Submitted"], "Choose draft or submitted"),
  amount: money("amount"),
  reference: optionalText(100, "The reference"),
  notes: optionalText(2000, "The notes"),
});

export const supportClaimStatusSchema = z.object({
  status: z.enum(CLAIM_STATUSES, "Choose a status"),
});

export const supportHistoryFilterSchema = z.object({
  type: z.enum(HISTORY_FILTERS).optional().default("all"),
  user: optionalGuid("Unknown user"),
  from: optionalDate,
  to: optionalDate,
});

export type SupportCommunicationInput = z.infer<typeof supportCommunicationSchema>;
export type SupportFollowUpInput = z.infer<typeof supportFollowUpSchema>;
export type SupportCostsInput = z.infer<typeof supportCostsSchema>;
export type SupportWarrantyDatesInput = z.infer<typeof supportWarrantyDatesSchema>;
export type SupportClaimCreateInput = z.infer<typeof supportClaimCreateSchema>;
export type SupportHistoryFilterInput = z.infer<typeof supportHistoryFilterSchema>;
