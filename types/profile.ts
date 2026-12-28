// types/profile.ts

export interface ProfileEmployee {
  id: string;
  employee_code: string;
  name: string;
  job_title: string | null;
  designation_name: string | null;
  department_name: string | null;
  manager_name: string | null;
  hire_date: string | null;
  status: string | null;
  work_email: string | null;
  personal_email: string | null;
  phone: string | null;
  mobile: string | null;
  work_telephone: string | null;
  city: string | null;
  country: string | null;
  entitled_holidays: number | null;
}

export interface MyProfile {
  user: {
    id: string;
    name: string | null;
    email: string;
    last_login_at: string | null;
  };
  company_name: string | null;
  roles: string[];
  /** Company admins get shortcuts to the HR screens; on their own profile they are like everyone else. */
  is_company_admin: boolean;
  /** Null when the login isn't linked to an employee record. */
  employee: ProfileEmployee | null;
}

/** What people may change on their own record. Everything else is kept by HR. */
export const MY_EDITABLE_FIELDS = [
  "marital_status",
  "gender",
  "nationality",
  "passport_id_no",
  "personal_email",
  "phone",
  "mobile",
  "home_telephone",
  "linkedin",
  "address_line_1",
  "address_line_2",
  "city",
  "county",
  "postcode",
  "country",
  "emergency_contact_name",
  "emergency_contact_relation",
  "emergency_contact_mobile",
  "emergency_contact_telephone",
  "emergency_contact_email",
] as const;

export type MyEditableField = (typeof MY_EDITABLE_FIELDS)[number];

/** Only the fields being changed; null empties one. */
export type MyDetailsUpdate = Partial<Record<MyEditableField, string | null>>;

/** My own record in full, for My Profile. */
export interface MyDetails extends Record<MyEditableField, string | null> {
  employee_code: string;
  first_name: string | null;
  last_name: string | null;
  date_of_birth: string | null;
  national_insurance_no: string | null;
  photo_url: string | null;
  work_email: string | null;
  work_telephone: string | null;
  job_title: string | null;
  department_name: string | null;
  manager_name: string | null;
  job_status: string | null;
  contract_type: string | null;
  hire_date: string | null;
  status: string | null;
  entitled_holidays: number | null;
}
