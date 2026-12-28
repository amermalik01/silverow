// app/components/portal/profile/profileFields.ts
// The tabs of My Profile, what each one shows, who keeps it up to date, and how complete the profile is.

import {
  CONTRACT_TYPE_OPTIONS,
  EMPLOYMENT_TYPE_OPTIONS,
  GENDER_OPTIONS,
  NATIONALITY_OPTIONS,
  type Option,
} from "@/app/components/hr/employees/profile/profileUi";
import { MY_EDITABLE_FIELDS, type MyDetails, type MyEditableField } from "@/types/profile";

export type ProfileTab = "personal" | "employment" | "contact" | "address" | "emergency";

type FieldKey = Exclude<keyof MyDetails, "photo_url" | "status" | "entitled_holidays">;

export interface ProfileField {
  key: FieldKey;
  label: string;
  type?: "email" | "date";
  /** Shown as a list to choose from. */
  options?: Option[];
  /** Counts towards a complete profile. */
  needed?: boolean;
}

const COUNTRY_OPTIONS: Option[] = ["United Kingdom", "Ireland", "United States", "Canada", "Australia"].map((c) => ({
  value: c,
  label: c,
}));

const MARITAL_OPTIONS: Option[] = [
  { value: "single", label: "Single" },
  { value: "married", label: "Married" },
  { value: "divorced", label: "Divorced" },
];

export const PROFILE_TABS: { id: ProfileTab; label: string; title: string; icon: string; fields: ProfileField[] }[] = [
  {
    id: "personal",
    label: "Personal Info",
    title: "Personal Information",
    icon: "tabler:user",
    fields: [
      { key: "first_name", label: "First Name", needed: true },
      { key: "last_name", label: "Last Name", needed: true },
      { key: "date_of_birth", label: "Date of Birth", type: "date", needed: true },
      { key: "marital_status", label: "Marital Status", options: MARITAL_OPTIONS, needed: true },
      { key: "gender", label: "Gender", options: GENDER_OPTIONS, needed: true },
      { key: "national_insurance_no", label: "NI Number", needed: true },
      { key: "nationality", label: "Nationality", options: NATIONALITY_OPTIONS, needed: true },
      { key: "passport_id_no", label: "Passport Number", needed: true },
    ],
  },
  {
    id: "employment",
    label: "Employment",
    title: "Employment Details",
    icon: "tabler:briefcase",
    fields: [
      { key: "employee_code", label: "Employee ID" },
      { key: "job_title", label: "Job Title" },
      { key: "department_name", label: "Department" },
      { key: "manager_name", label: "Manager" },
      { key: "job_status", label: "Employment Type", options: EMPLOYMENT_TYPE_OPTIONS },
      { key: "contract_type", label: "Contract Type", options: CONTRACT_TYPE_OPTIONS },
      { key: "hire_date", label: "Joining Date", type: "date" },
    ],
  },
  {
    id: "contact",
    label: "Contact",
    title: "Contact Details",
    icon: "tabler:phone",
    fields: [
      { key: "work_email", label: "Work Email", type: "email" },
      { key: "personal_email", label: "Personal Email", type: "email", needed: true },
      { key: "mobile", label: "Mobile", needed: true },
      { key: "phone", label: "Phone" },
      { key: "work_telephone", label: "Work Telephone" },
      { key: "home_telephone", label: "Home Telephone" },
      { key: "linkedin", label: "LinkedIn" },
    ],
  },
  {
    id: "address",
    label: "Address",
    title: "Home Address",
    icon: "tabler:map-pin",
    fields: [
      { key: "address_line_1", label: "Address Line 1", needed: true },
      { key: "address_line_2", label: "Address Line 2" },
      { key: "city", label: "City", needed: true },
      { key: "county", label: "County" },
      { key: "postcode", label: "Postcode", needed: true },
      { key: "country", label: "Country", options: COUNTRY_OPTIONS, needed: true },
    ],
  },
  {
    id: "emergency",
    label: "Emergency Contact",
    title: "Emergency Contact",
    icon: "tabler:heart-handshake",
    fields: [
      { key: "emergency_contact_name", label: "Contact Name", needed: true },
      { key: "emergency_contact_relation", label: "Relationship", needed: true },
      { key: "emergency_contact_mobile", label: "Mobile", needed: true },
      { key: "emergency_contact_telephone", label: "Telephone" },
      { key: "emergency_contact_email", label: "Email", type: "email" },
    ],
  },
];

export function isMine(key: FieldKey): key is MyEditableField {
  return MY_EDITABLE_FIELDS.some((f) => f === key);
}

export interface ProfileCompletion {
  percent: number;
  missing: { label: string; tab: ProfileTab; mine: boolean }[];
}

export function profileCompletion(details: MyDetails): ProfileCompletion {
  const needed = PROFILE_TABS.flatMap((t) => t.fields.filter((f) => f.needed).map((f) => ({ ...f, tab: t.id })));
  const missing = needed
    .filter((f) => !details[f.key])
    .map((f) => ({
      label: f.tab === "emergency" ? `Emergency ${f.label.toLowerCase()}` : f.label,
      tab: f.tab,
      mine: isMine(f.key),
    }));

  return { percent: Math.floor(((needed.length - missing.length) / needed.length) * 100), missing };
}
