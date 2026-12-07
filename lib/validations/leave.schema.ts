// lib/validations/leave.schema.ts

import { z } from "zod";

import { LEAVE_COLORS, LEAVE_DURATIONS, LEAVE_STATUSES } from "@/types/hr/leave";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a valid date");
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a valid time");

export const leaveRequestSchema = z
  .object({
    employee_id: z.guid("Choose who the leave is for"),
    leave_type_id: z.guid("Choose a leave type"),
    start_date: isoDate,
    end_date: isoDate,
    duration_type: z.enum(LEAVE_DURATIONS).default("full"),
    start_time: clock.nullable().optional(),
    end_time: clock.nullable().optional(),
    counted_off_days: z.array(isoDate).max(366).optional().default([]),
    reason: z.string().trim().max(1000).optional().default(""),
  })
  .refine((v) => v.end_date >= v.start_date, {
    message: "The last day can't be before the first day",
    path: ["end_date"],
  })
  .refine((v) => v.duration_type === "full" || v.start_date === v.end_date, {
    message: "Half days and short leave must be on a single date",
    path: ["end_date"],
  })
  .refine((v) => v.duration_type !== "hours" || (v.start_time && v.end_time && v.end_time > v.start_time), {
    message: "Pick a start time and an end time after it",
    path: ["end_time"],
  });

export const leaveSettingsSchema = z
  .object({
    work_start: clock,
    work_end: clock,
    working_days: z
      .array(z.number().int().min(1).max(7))
      .min(1, "Pick at least one working day")
      .max(7)
      .refine((days) => new Set(days).size === days.length, "Each day can only be picked once"),
  })
  .refine((v) => v.work_end > v.work_start, {
    message: "The day has to end after it starts",
    path: ["work_end"],
  });

export const leaveDecisionSchema = z.object({
  action: z.enum(["approve", "reject", "cancel"]),
  note: z.string().trim().max(500).optional().default(""),
  /** Approve even though the person was marked present on some of these days; those days become "on leave". */
  convert_attendance: z.boolean().optional().default(false),
});

export const leaveFilterSchema = z.object({
  status: z.enum(LEAVE_STATUSES).optional(),
  employee_id: z.guid().optional(),
  leave_type_id: z.guid().optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  search: z.string().trim().max(100).optional(),
});

export const leaveTypeSchema = z.object({
  name: z.string().trim().min(2, "Give the leave type a name").max(100),
  days_allowed: z.coerce
    .number()
    .int("Use whole days")
    .min(0, "Days can't be negative")
    .max(366, "That's more than a year"),
  is_paid: z.boolean(),
  color: z.enum(LEAVE_COLORS),
  description: z.string().trim().max(300).optional().default(""),
  status: z.enum(["active", "inactive"]).default("active"),
});

export type LeaveRequestInput = z.infer<typeof leaveRequestSchema>;
export type LeaveDecisionInput = z.infer<typeof leaveDecisionSchema>;
export type LeaveFilter = z.infer<typeof leaveFilterSchema>;
export type LeaveTypeInput = z.infer<typeof leaveTypeSchema>;
export type LeaveSettingsInput = z.infer<typeof leaveSettingsSchema>;
