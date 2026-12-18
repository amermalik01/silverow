// lib/validations/energy-site.schema.ts

import { z } from "zod";

const uuid = z.string().uuid();
const text = z.string().trim().default("");
const optionalId = uuid.optional();

const numberOrNull = z
  .union([
    z.number().finite(),
    z
      .string()
      .trim()
      .transform((value, ctx) => {
        if (value === "") return null;
        const parsed = Number(value);
        if (!Number.isFinite(parsed)) {
          ctx.addIssue({
            code: "custom",
            message: "Invalid number",
          });
          return z.NEVER;
        }
        return parsed;
      }),
    z.null(),
  ])
  .optional()
  .transform((value) => value ?? null);

const dateOrEmpty = z.union([z.iso.date(), z.literal("")]).default("");

export const EnergyMeterSchema = z.object({
  id: optionalId,
  mpan_no: z.string().regex(/^\d{13}$/, "MPAN must be 13 digits"),
  meter_serial_no: text,
  meter_type: z.enum([
    "IMPORT",
    "EXPORT",
    "IMPORT_EXPORT",
    "GENERATION",
    "OTHER",
  ]),
  is_primary: z.boolean().default(false),
});

export const EnergyBessSchema = z.object({
  id: optionalId,
  brand: text,
  model: text,
  serial_no: z.string().trim().min(1),
  capacity_kw: numberOrNull,
  capacity_kwh: numberOrNull,
  allocation_date: dateOrEmpty,
  notes: text,
  item_id: z.string().uuid().nullable().optional().or(z.literal("")),
  item_code: z.string().nullable().optional(),
  item_name: z.string().nullable().optional(),
});

export const EnergyServiceSchema = z.object({
  id: optionalId,
  service_type: z.enum([
    "PREVENTIVE",
    "MAINTENANCE",
    "REPAIR",
    "INSPECTION",
    "OTHER",
  ]),
  service_date: dateOrEmpty,
  next_service_date: dateOrEmpty,
  description: z.string().trim().min(1),
  documentation_url: text,
  performed_by: text,
  cost: numberOrNull,
  status: z.enum(["SCHEDULED", "IN_PROGRESS", "COMPLETED", "CANCELLED"]),
});

export const EnergyPaymentSchema = z
  .object({
    id: optionalId,
    description: text,
    due_date: z.iso.date(),
    amount: z.number().finite().positive(),
    paid_amount: z.number().finite().nonnegative(),
    status: z.enum(["PENDING", "PARTIAL", "PAID", "OVERDUE", "CANCELLED"]),
    reference_no: text,
    paid_date: dateOrEmpty,
    schedule_year: z.number().int().min(2000).max(2100).nullable().optional(),
    period_no: z.number().int().min(1).max(12).nullable().optional(),
    invoice_type: z.enum(["SALES", "PURCHASE", ""]).nullable().optional(),
    invoice_id: z.string().uuid().nullable().optional().or(z.literal("")),
    invoice_source: z.string().nullable().optional(),
    invoice_no: z.string().nullable().optional(),
  })
  .refine((value) => value.paid_amount <= value.amount, {
    path: ["paid_amount"],
    message: "Paid amount cannot exceed amount",
  });

export const EnergySiteFieldsSchema = z.object({
  id: optionalId,
  // Generated from the number series on create; kept as is on update.
  site_no: z.string().trim().max(60).default(""),
  client_site_no: z.string().trim().max(60).default(""),
  site_name: text,
  site_latitude: numberOrNull.refine((v) => v === null || (v >= -90 && v <= 90), "Latitude must be between -90 and 90"),
  site_longitude: numberOrNull.refine((v) => v === null || (v >= -180 && v <= 180), "Longitude must be between -180 and 180"),
  lease_site_type: text,
  occupation_basis: text,
  go_live_date: dateOrEmpty,
  install_date: dateOrEmpty,
  commissioning_date: dateOrEmpty,
  optimizer: z.string().trim().max(150).default(""),
  gsp_uk: text,
  gsp_code: text,
  distributor_network_operator: text,
  segments: text,
  connection_size: numberOrNull,
  connection_size_approved: numberOrNull,
  // Always kWh for energy sites; older units still accepted when reading
  connection_size_unit: z.enum(["KWH", "KW", "KVA", "MW", "MVA"]).default("KWH"),
  bess_brand: z.string().trim().max(150).default(""),
  bess_model: z.string().trim().max(150).default(""),
  bess_brand_model: text,
  bess_function_trading: text,
  // Name from Setup › Energy › BESS Function
  bess_function: z.string().trim().max(150).default(""),
  ups_enabled: z.boolean(),
  status: z.union([z.literal(0), z.literal(1)]),
  service_interval_months: numberOrNull,
  service_start_date: dateOrEmpty,
  service_notes: text,
  payment_frequency: z.enum(["MONTHLY", "QUARTERLY", "ANNUALLY", "CUSTOM"]),
  payment_party_type: z.enum(["CUSTOMER", "SUPPLIER", ""]).default(""),
  payment_party_id: z.string().uuid().or(z.literal("")).default(""),
  payment_party_code: z.string().optional(),
  payment_party_name: z.string().optional(),
  allow_partial_payments: z.boolean(),
  payment_currency: z.string().trim().length(3),
  contract_amount: numberOrNull,
  payment_notes: text,
});

export const EnergySitePayloadSchema = z
  .object({
    site: EnergySiteFieldsSchema,
    meters: z.array(EnergyMeterSchema).max(5),
    bess_units: z.array(EnergyBessSchema),
    services: z.array(EnergyServiceSchema),
    payment_schedules: z.array(EnergyPaymentSchema),
  })
  .superRefine((data, ctx) => {
    const { site, meters, bess_units, services, payment_schedules } = data;

    const issue = (path: (string | number)[], message: string) => {
      ctx.addIssue({ code: "custom", path, message });
    };

    // Contract amount, payment notes / frequency, partial payments, service start date and
    // trading configuration are all stored now (they used to be refused here).

    if (site.contract_amount !== null && site.contract_amount < 0) {
      issue(["site", "contract_amount"], "Cannot be negative");
    }

    if (site.connection_size !== null && site.connection_size < 0) {
      issue(["site", "connection_size"], "Cannot be negative");
    }

    if (
      site.connection_size_approved !== null &&
      site.connection_size_approved < 0
    ) {
      issue(["site", "connection_size_approved"], "Cannot be negative");
    }

    if (
      site.service_interval_months !== null &&
      (!Number.isInteger(site.service_interval_months) ||
        site.service_interval_months <= 0)
    ) {
      issue(["site", "service_interval_months"], "Must be a positive integer");
    }

    if (
      meters.length > 0 &&
      meters.filter((meter) => meter.is_primary).length !== 1
    ) {
      issue(["meters"], "Exactly one meter must be primary");
    }

    const mpans = new Set<string>();
    meters.forEach((meter, index) => {
      if (mpans.has(meter.mpan_no)) {
        issue(["meters", index, "mpan_no"], "Duplicate MPAN");
      }
      mpans.add(meter.mpan_no);
    });

    const serials = new Set<string>();
    bess_units.forEach((unit, index) => {
      const serial = unit.serial_no.toUpperCase();

      if (serials.has(serial)) {
        issue(["bess_units", index, "serial_no"], "Duplicate serial number");
      }
      serials.add(serial);

      if (unit.capacity_kw !== null && unit.capacity_kw < 0) {
        issue(["bess_units", index, "capacity_kw"], "Cannot be negative");
      }
      if (unit.capacity_kwh !== null && unit.capacity_kwh < 0) {
        issue(["bess_units", index, "capacity_kwh"], "Cannot be negative");
      }
    });

    services.forEach((service, index) => {
      if (!service.service_date) {
        issue(["services", index, "service_date"], "Service date is required");
      }
      if (service.cost !== null && service.cost < 0) {
        issue(["services", index, "cost"], "Cannot be negative");
      }
      if (
        service.next_service_date &&
        service.service_date &&
        service.next_service_date < service.service_date
      ) {
        issue(
          ["services", index, "next_service_date"],
          "Date cannot precede service date",
        );
      }
    });

    // Payment description and status are stored as entered (Overdue / Cancelled can be chosen).
    void payment_schedules;
  });

export type EnergySitePayload = z.infer<typeof EnergySitePayloadSchema>;
