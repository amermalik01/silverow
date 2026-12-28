// lib/validations/hr/attendance.schema.ts

import { z } from "zod";

import { ATTENDANCE_STATUSES } from "@/types/hr/attendance";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a valid date");
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a valid time");

const timesShape = {
  status: z.enum(ATTENDANCE_STATUSES, "Choose what happened that day"),
  check_in: clock.nullable().optional().default(null),
  check_out: clock.nullable().optional().default(null),
  break_minutes: z.coerce.number().int().min(0, "Break can't be negative").max(720).optional().default(0),
  remarks: z.string().trim().max(500).optional().default(""),
};

type Times = {
  status: (typeof ATTENDANCE_STATUSES)[number];
  check_in: string | null;
  check_out: string | null;
  break_minutes: number;
};

function checkTimes(v: Times, ctx: z.RefinementCtx) {
  const came = v.status === "present" || v.status === "half_day";

  if (!came) return;

  if (!v.check_in) {
    ctx.addIssue({ code: "custom", message: "Add the time they came in", path: ["check_in"] });
    return;
  }

  if (v.check_out && v.check_out <= v.check_in) {
    ctx.addIssue({ code: "custom", message: "Check-out has to be after check-in", path: ["check_out"] });
    return;
  }

  if (v.check_out) {
    const [ih, im] = v.check_in.split(":").map(Number);
    const [oh, om] = v.check_out.split(":").map(Number);

    if (v.break_minutes >= oh * 60 + om - (ih * 60 + im)) {
      ctx.addIssue({ code: "custom", message: "The break is longer than the time they were in", path: ["break_minutes"] });
    }
  }
}

export const attendanceSchema = z
  .object({
    employee_id: z.guid("Choose an employee"),
    attendance_date: isoDate,
    ...timesShape,
  })
  .superRefine(checkTimes);

export const attendanceUpdateSchema = z.object(timesShape).superRefine(checkTimes);

export const attendanceRestoreSchema = z.object({
  changes: z
    .array(
      z.discriminatedUnion("action", [
        /** Take a mark away (kept, so it can be brought back). */
        z.object({ action: z.literal("void"), id: z.guid(), version: z.string().regex(/^\d+$/, "Unknown change") }),
        /** Bring a taken-away mark back exactly as it was. */
        z.object({ action: z.literal("revive"), id: z.guid(), version: z.string().regex(/^\d+$/, "Unknown change") }),
        /** Put a record back to these details. */
        z.object({
          action: z.literal("set"),
          id: z.guid(),
          version: z.string().regex(/^\d+$/, "Unknown change"),
          state: attendanceUpdateSchema,
        }),
      ]),
    )
    .min(1)
    .max(1000),
});

export const attendanceBulkSchema = z.object({
  attendance_date: isoDate,
  employee_ids: z.array(z.guid()).min(1, "Pick at least one person").max(1000),
  status: z.enum(ATTENDANCE_STATUSES),
  /** Use the company's working hours as check-in / check-out (present and half day only). */
  use_work_hours: z.boolean().optional().default(true),
});

export const attendanceClockSchema = z.object({
  action: z.enum(["in", "out"]),
});

export const attendanceSettingsSchema = z.object({
  late_after_minutes: z.coerce.number().int().min(0).max(240, "Keep the grace period under 4 hours"),
  time_zone: z.string().trim().min(1, "Pick a time zone").max(64),
  allow_self_check_in: z.boolean(),
  approved_networks: z
    .array(
      z.object({
        name: z.string().trim().min(1, "Give each network a name").max(60),
        address: z
          .string()
          .trim()
          .pipe(
            z.union(
              [z.ipv4(), z.ipv6(), z.cidrv4(), z.cidrv6()],
              "Enter an IP address like 203.0.113.10, or a range like 203.0.113.0/24",
            ),
          ),
      }),
    )
    .max(50),
});

export const attendanceFilterSchema = z
  .object({
    from: isoDate,
    to: isoDate,
    employee_id: z.guid().optional(),
    status: z.enum(ATTENDANCE_STATUSES).optional(),
    search: z.string().trim().max(100).optional(),
  })
  .refine((v) => v.to >= v.from, { message: "The end date can't be before the start date", path: ["to"] })
  .refine((v) => Date.parse(v.to) - Date.parse(v.from) <= 366 * 86_400_000, {
    message: "Pick a range of a year or less",
    path: ["to"],
  });

export const attendanceDaySchema = z.object({ date: isoDate.optional() });

export const attendanceMonthSchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Pick a valid month"),
});

export type AttendanceInput = z.infer<typeof attendanceSchema>;
export type AttendanceUpdateInput = z.infer<typeof attendanceUpdateSchema>;
export type AttendanceRestoreInput = z.infer<typeof attendanceRestoreSchema>;
export type AttendanceBulkInput = z.infer<typeof attendanceBulkSchema>;
export type AttendanceClockInput = z.infer<typeof attendanceClockSchema>;
export type AttendanceSettingsInput = z.infer<typeof attendanceSettingsSchema>;
export type AttendanceFilter = z.infer<typeof attendanceFilterSchema>;

/** Someone asks HR to fix a day: they came in (full or half day) at these times. */
export const attendanceChangeRequestSchema = z
  .object({
    attendance_date: isoDate,
    requested_status: z.enum(["present", "half_day"], "Choose full day or half day"),
    requested_check_in: clock,
    requested_check_out: clock.nullable().optional().default(null),
    reason: z.string().trim().min(3, "Tell HR what happened").max(500),
  })
  .superRefine((v, ctx) => {
    if (v.requested_check_out && v.requested_check_out <= v.requested_check_in) {
      ctx.addIssue({ code: "custom", message: "Check-out has to be after check-in", path: ["requested_check_out"] });
    }
  });

export const attendanceRequestDecisionSchema = z.object({
  action: z.enum(["approve", "reject"], "Choose approve or reject"),
  note: z.string().trim().max(500).optional().default(""),
});

export const attendanceRequestFilterSchema = z.object({
  status: z.enum(["pending", "approved", "rejected", "cancelled"]).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});

export type AttendanceChangeRequestInput = z.infer<typeof attendanceChangeRequestSchema>;
export type AttendanceRequestDecisionInput = z.infer<typeof attendanceRequestDecisionSchema>;
export type AttendanceRequestFilter = z.infer<typeof attendanceRequestFilterSchema>;
