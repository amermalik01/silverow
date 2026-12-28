// types/hr/employee-profile.ts
//
// Shapes the employee profile pages (General and Benefits tabs) read and send.
// Each endpoint answers { data } like the rest of HR,
// or { error } with a non-2xx status:
//
//   GET  /api/hr/employees/{id}/benefits                  -> EmployeeBenefit[]          (employees.view)
//   POST /api/hr/employees/{id}/benefits                  <- EmployeeBenefitInput -> EmployeeBenefit   (employees.edit)
//   PUT  /api/hr/employees/{id}/benefits/{benefitId}      <- EmployeeBenefitInput -> EmployeeBenefit   (employees.edit)
//   DELETE /api/hr/employees/{id}/benefits/{benefitId}    (employees.edit; the page offers Undo for a few seconds first)
//   GET  /api/hr/employees/{id}/benefit-notes             -> EmployeeBenefitNote[]      (employees.view)
//   POST /api/hr/employees/{id}/benefit-notes             <- { body } -> EmployeeBenefitNote   (employees.edit)
//   Photo: uploadthing route "employeePhoto" ({ employeeId }), saves employees.photo_url
//
// POST /api/hr/employees also takes "benefits": EmployeeBenefitInput[] for benefits added before the employee existed.
// Documents use the shared attachments API with module "employee".

export type BenefitType =
  | "mobile"
  | "company_car"
  | "health_insurance"
  | "fuel_allowance"
  | "meal_allowance"
  | "laptop"
  | "pension"
  | "other";

/** How often a contribution is paid. */
export type BenefitPeriod = "day" | "month" | "year" | "one_off";

export type BenefitStatus = "active" | "pending" | "ended";

export interface EmployeeBenefitInput {
  benefit_type: BenefitType;
  /** Free label, used for "other" (e.g. "Gym membership"). */
  name: string | null;
  /** Type-specific details, keyed by the field keys in BENEFIT_TYPES (e.g. phone_number, plan). */
  details: Record<string, string>;
  company_contribution: number;
  company_period: BenefitPeriod;
  employee_contribution: number;
  employee_period: BenefitPeriod;
  start_date: string;
  end_date: string | null;
  status: BenefitStatus;
}

export interface EmployeeBenefit extends EmployeeBenefitInput {
  id: string;
  currency: string;
  created_at: string;
  updated_at: string;
}

/** Employee Portal → My Benefits. GET /api/me/benefits */
export interface MyBenefits {
  benefits: EmployeeBenefit[];
  /** Turns daily allowances into a monthly value. */
  working_days_per_week: number;
  /** The company's email, for questions about benefits. */
  contact_email: string | null;
}

export interface EmployeeBenefitNote {
  id: string;
  body: string;
  author_name: string;
  created_at: string;
}

