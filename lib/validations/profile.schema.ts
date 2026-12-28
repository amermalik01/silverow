// lib/validations/profile.schema.ts
// What people send when they change their own details on My Profile. Lengths match the employees table.

import { z } from "zod";

import type { MyDetailsUpdate, MyEditableField } from "@/types/profile";

/** Trimmed text; an empty box clears the field. */
const text = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} is too long`)
    .nullable()
    .transform((v) => v || null)
    .optional();

const phone = (label: string) =>
  text(50, label).refine((v) => !v || /^[+\d][\d\s()./-]{4,}$/.test(v), `${label} isn't a valid number`);

const email = (label: string) =>
  text(255, label).refine((v) => !v || z.email().safeParse(v).success, `${label} isn't a valid email`);

const fields = {
  marital_status: text(20, "Marital status"),
  gender: text(20, "Gender"),
  nationality: text(60, "Nationality"),
  passport_id_no: text(100, "Passport number"),
  personal_email: email("Personal email"),
  phone: phone("Phone"),
  mobile: phone("Mobile"),
  home_telephone: phone("Home telephone"),
  linkedin: text(255, "LinkedIn"),
  address_line_1: text(255, "Address line 1"),
  address_line_2: text(255, "Address line 2"),
  city: text(100, "City"),
  county: text(100, "County"),
  postcode: text(20, "Postcode"),
  country: text(100, "Country"),
  emergency_contact_name: text(255, "Contact name"),
  emergency_contact_relation: text(100, "Relationship"),
  emergency_contact_mobile: phone("Contact mobile"),
  emergency_contact_telephone: phone("Contact telephone"),
  emergency_contact_email: email("Contact email"),
} satisfies Record<MyEditableField, z.ZodType>;

export const myDetailsUpdateSchema: z.ZodType<MyDetailsUpdate> = z
  .strictObject(fields)
  .refine((v) => Object.values(v).some((x) => x !== undefined), "Nothing to change");
