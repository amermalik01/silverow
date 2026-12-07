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
  /** Company admins get shortcuts to the HR screens; their own profile is still read-only. */
  is_company_admin: boolean;
  /** Null when the login isn't linked to an employee record. */
  employee: ProfileEmployee | null;
}
