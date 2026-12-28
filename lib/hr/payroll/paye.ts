// lib/hr/payroll/paye.ts
//
// UK PAYE for one payslip: income tax (cumulative or week 1 / month 1, England-Wales-NI and
// Scottish bands, K codes and the 50% limit, BR / D0 / D1 / NT / 0T), Class 1 NI by category
// letter (exact percentage method), pension (relief at source, net pay, salary sacrifice;
// qualifying earnings or total pay) and student / postgraduate loans.
//
// Pure functions: no database. The pay run service gathers the inputs (rates for the tax
// year, the employee's profile, year-to-date figures) and stores the result.

export type PayFrequency = "monthly" | "weekly";

export type PensionScheme = "none" | "relief_at_source" | "net_pay" | "salary_sacrifice";
export type PensionBasis = "qualifying" | "total";
export type StudentLoanPlan = "none" | "plan1" | "plan2" | "plan4" | "plan5";

export const NI_CATEGORIES = ["A", "B", "C", "D", "E", "F", "H", "I", "J", "K", "L", "M", "N", "S", "V", "X", "Z"] as const;
export type NiCategory = (typeof NI_CATEGORIES)[number];

export type TaxBand = { upTo: number | null; rate: number };

export type TaxYearRates = {
  tax_year: string;
  personal_allowance: number;
  basic_rate_limit: number;
  higher_rate_limit: number;
  basic_rate: number;
  higher_rate: number;
  additional_rate: number;
  scottish_bands: TaxBand[];
  ni_lower_earnings_limit: number;
  ni_primary_threshold: number;
  ni_secondary_threshold: number;
  ni_upper_earnings_limit: number;
  ni_upper_secondary_threshold: number;
  ni_freeport_upper_threshold: number;
  ni_employee_main_rate: number;
  ni_employee_reduced_rate: number;
  ni_employee_deferred_rate: number;
  ni_employee_upper_rate: number;
  ni_employer_rate: number;
  student_loan_thresholds: Partial<Record<Exclude<StudentLoanPlan, "none">, number>>;
  student_loan_rate: number;
  postgrad_loan_threshold: number;
  postgrad_loan_rate: number;
  pension_lower_limit: number;
  pension_upper_limit: number;
};

/* ------------------------------------------------------------------ */
/* Money                                                                */
/* ------------------------------------------------------------------ */

const EPS = 1e-9;

export const round2 = (n: number): number => Math.round((n + Math.sign(n) * EPS) * 100) / 100;

/** Pence, rounding down (HMRC: tax is rounded down to the penny). */
const floorPence = (n: number): number => Math.floor(n * 100 + EPS) / 100;

/** NI exact percentage method: nearest penny, ½p rounded down. */
const roundNi = (n: number): number => Math.ceil(n * 100 - 0.5 - EPS) / 100;

const periodsIn = (f: PayFrequency) => (f === "weekly" ? 52 : 12);

/** An annual threshold for one pay period, to the nearest pound (as HMRC publishes them). */
export const periodThreshold = (annual: number, f: PayFrequency): number => Math.round(annual / periodsIn(f));

/* ------------------------------------------------------------------ */
/* Tax year and period                                                  */
/* ------------------------------------------------------------------ */

/** "2026-27" for a date between 6 April 2026 and 5 April 2027. */
export function taxYearOf(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const start = m > 4 || (m === 4 && d >= 6) ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

export const taxYearStart = (taxYear: string): string => `${taxYear.slice(0, 4)}-04-06`;
export const taxYearEnd = (taxYear: string): string => `${Number(taxYear.slice(0, 4)) + 1}-04-05`;

/** Tax month (1 = 6 Apr – 5 May) or tax week (1 = first 7 days from 6 Apr) of a pay date. */
export function taxPeriodOf(isoDate: string, f: PayFrequency): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (f === "monthly") {
    let months = m - 4;
    if (d < 6) months -= 1;
    return ((months % 12) + 12) % 12 + 1;
  }
  const start = Number(taxYearOf(isoDate).slice(0, 4));
  const days = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(start, 3, 6)) / 86_400_000);
  return Math.min(53, Math.floor(days / 7) + 1);
}

/* ------------------------------------------------------------------ */
/* Tax codes                                                            */
/* ------------------------------------------------------------------ */

export type ParsedTaxCode = {
  code: string;
  region: "rUK" | "scotland" | "wales";
  /** Annual tax-free pay; negative for K codes. */
  allowance: number;
  kind: "standard" | "K" | "BR" | "D0" | "D1" | "D2" | "D3" | "NT" | "0T";
  /** W1 / M1 / X on the code. */
  nonCumulative: boolean;
};

export function parseTaxCode(input: string): ParsedTaxCode | null {
  let code = String(input || "").toUpperCase().replace(/\s+/g, "");
  let nonCumulative = false;
  const basis = /(W1|M1|X)$/.exec(code);
  if (basis && code.length > basis[0].length) {
    nonCumulative = true;
    code = code.slice(0, -basis[0].length);
  }
  let region: ParsedTaxCode["region"] = "rUK";
  if (/^S/.test(code)) {
    region = "scotland";
    code = code.slice(1);
  } else if (/^C/.test(code)) {
    region = "wales";
    code = code.slice(1);
  }

  const shown = `${region === "scotland" ? "S" : region === "wales" ? "C" : ""}${code}`;
  const base = { code: shown, region, nonCumulative };

  if (code === "BR" || code === "NT" || code === "0T") return { ...base, allowance: 0, kind: code };
  if (/^D[0-3]$/.test(code)) {
    if (region !== "scotland" && Number(code[1]) > 1) return null;
    return { ...base, allowance: 0, kind: code as ParsedTaxCode["kind"] };
  }
  const k = /^K(\d{1,5})$/.exec(code);
  if (k) return { ...base, allowance: -(Number(k[1]) * 10 + 9), kind: "K" };
  const std = /^(\d{1,5})[LMNT]$/.exec(code);
  if (std) return { ...base, allowance: Number(std[1]) * 10 + 9, kind: "standard" };
  return null;
}

/* ------------------------------------------------------------------ */
/* Income tax                                                           */
/* ------------------------------------------------------------------ */

function bandsFor(code: ParsedTaxCode, r: TaxYearRates): TaxBand[] {
  if (code.region === "scotland") return r.scottish_bands;
  return [
    { upTo: r.basic_rate_limit, rate: r.basic_rate },
    { upTo: r.higher_rate_limit, rate: r.higher_rate },
    { upTo: null, rate: r.additional_rate },
  ];
}

function taxOnBands(taxable: number, bands: TaxBand[], scale: number): number {
  let tax = 0;
  let lower = 0;
  for (const band of bands) {
    const upper = band.upTo === null ? Infinity : band.upTo * scale;
    if (taxable > lower) tax += ((Math.min(taxable, upper) - lower) * band.rate) / 100;
    lower = upper;
    if (taxable <= upper) break;
  }
  return tax;
}

export type TaxInput = {
  taxCode: string;
  week1Month1: boolean;
  frequency: PayFrequency;
  period: number;
  /** Taxable pay this period (after net-pay pension and pre-tax deductions). */
  taxablePay: number;
  /** Taxable pay and tax in earlier periods of the tax year (incl. a previous job). */
  taxablePayToDate: number;
  taxPaidToDate: number;
};

export function incomeTax(input: TaxInput, rates: TaxYearRates): { tax: number; warnings: string[] } {
  const warnings: string[] = [];
  const parsed = parseTaxCode(input.taxCode);
  const code =
    parsed ??
    (warnings.push(`Tax code "${input.taxCode}" isn't valid: the emergency code 1257L (month 1 / week 1) was used.`),
    parseTaxCode("1257LX") as ParsedTaxCode);

  if (code.kind === "NT") return { tax: 0, warnings };

  const n = periodsIn(input.frequency);
  const cumulative = !(input.week1Month1 || code.nonCumulative);
  const p = cumulative ? Math.max(1, Math.min(input.period, n + 1)) : 1;
  const payToDate = cumulative ? input.taxablePayToDate + input.taxablePay : input.taxablePay;
  const paidToDate = cumulative ? input.taxPaidToDate : 0;
  const bands = bandsFor(code, rates);

  let taxToDate: number;
  if (code.kind === "BR" || code.kind.startsWith("D")) {
    const flat =
      code.kind === "BR"
        ? code.region === "scotland"
          ? (bands[1]?.rate ?? rates.basic_rate)
          : rates.basic_rate
        : code.region === "scotland"
          ? (bands[Number(code.kind[1]) + 2]?.rate ?? bands[bands.length - 1].rate)
          : code.kind === "D0"
            ? rates.higher_rate
            : rates.additional_rate;
    taxToDate = (Math.floor(Math.max(0, payToDate) + EPS) * flat) / 100;
  } else {
    const freePay = (code.allowance * p) / n;
    const taxable = Math.floor(Math.max(0, payToDate - freePay) + EPS);
    taxToDate = taxOnBands(taxable, bands, p / n);
  }

  let tax = floorPence(taxToDate) - paidToDate;

  // K codes: no more than half the pay of the period
  if (code.kind === "K") {
    const limit = floorPence(Math.max(0, input.taxablePay) / 2);
    if (tax > limit) {
      warnings.push("Tax was limited to half of this period's pay (K code regulatory limit).");
      tax = limit;
    }
  }

  return { tax: round2(tax), warnings };
}

/* ------------------------------------------------------------------ */
/* National Insurance (Class 1)                                         */
/* ------------------------------------------------------------------ */

function employeeNiRate(cat: NiCategory, r: TaxYearRates): number {
  if (cat === "C" || cat === "K" || cat === "S" || cat === "X") return 0;
  if (cat === "B" || cat === "E" || cat === "I") return r.ni_employee_reduced_rate;
  if (cat === "D" || cat === "J" || cat === "L" || cat === "Z") return r.ni_employee_deferred_rate;
  return r.ni_employee_main_rate;
}

/** Employer NI is 0% up to this annual limit for some categories (under 21, apprentices, veterans, freeports). */
function employerZeroUpTo(cat: NiCategory, r: TaxYearRates): number | null {
  if (cat === "H" || cat === "M" || cat === "V" || cat === "Z") return r.ni_upper_secondary_threshold;
  if (["D", "E", "F", "I", "K", "L", "N", "S"].includes(cat)) return r.ni_freeport_upper_threshold;
  return null;
}

export function nationalInsurance(
  niablePay: number,
  category: NiCategory,
  frequency: PayFrequency,
  r: TaxYearRates,
): { employee: number; employer: number } {
  if (category === "X" || niablePay <= 0) return { employee: 0, employer: 0 };

  const pt = periodThreshold(r.ni_primary_threshold, frequency);
  const uel = periodThreshold(r.ni_upper_earnings_limit, frequency);
  const st = periodThreshold(r.ni_secondary_threshold, frequency);

  const mainRate = employeeNiRate(category, r);
  const upperRate = mainRate === 0 ? 0 : r.ni_employee_upper_rate;
  const employee =
    (Math.max(0, Math.min(niablePay, uel) - pt) * mainRate) / 100 + (Math.max(0, niablePay - uel) * upperRate) / 100;

  const zeroUpTo = employerZeroUpTo(category, r);
  const from = zeroUpTo === null ? st : Math.max(st, periodThreshold(zeroUpTo, frequency));
  const employer = (Math.max(0, niablePay - from) * r.ni_employer_rate) / 100;

  return { employee: roundNi(employee), employer: roundNi(employer) };
}

/* ------------------------------------------------------------------ */
/* Pension                                                              */
/* ------------------------------------------------------------------ */

export function pensionContributions(
  pensionablePay: number,
  scheme: PensionScheme,
  basis: PensionBasis,
  employeeRate: number,
  employerRate: number,
  frequency: PayFrequency,
  r: TaxYearRates,
): { base: number; employeeGross: number; employer: number } {
  if (scheme === "none" || pensionablePay <= 0) return { base: 0, employeeGross: 0, employer: 0 };
  const base =
    basis === "qualifying"
      ? Math.max(
          0,
          Math.min(pensionablePay, periodThreshold(r.pension_upper_limit, frequency)) -
            periodThreshold(r.pension_lower_limit, frequency),
        )
      : pensionablePay;
  return {
    base: round2(base),
    employeeGross: round2((base * employeeRate) / 100),
    employer: round2((base * employerRate) / 100),
  };
}

/* ------------------------------------------------------------------ */
/* Student and postgraduate loans                                      */
/* ------------------------------------------------------------------ */

export function studentLoans(
  niablePay: number,
  plan: StudentLoanPlan,
  postgrad: boolean,
  frequency: PayFrequency,
  r: TaxYearRates,
): { studentLoan: number; postgradLoan: number } {
  const n = periodsIn(frequency);
  const deduction = (threshold: number | undefined, rate: number) =>
    threshold === undefined ? 0 : Math.floor(Math.max(0, ((niablePay - threshold / n) * rate) / 100) + EPS);
  return {
    studentLoan: plan === "none" ? 0 : deduction(r.student_loan_thresholds[plan], r.student_loan_rate),
    postgradLoan: postgrad ? deduction(r.postgrad_loan_threshold, r.postgrad_loan_rate) : 0,
  };
}

/* ------------------------------------------------------------------ */
/* One payslip                                                          */
/* ------------------------------------------------------------------ */

export type PayslipLineInput = {
  kind: "earning" | "deduction";
  amount: number;
  /** Earning: subject to PAYE. Deduction: taken before tax. */
  taxable: boolean;
  /** Earning: subject to NI. Deduction: taken before NI. */
  niable: boolean;
  pensionable: boolean;
};

export type PayslipInput = {
  frequency: PayFrequency;
  period: number;
  taxCode: string;
  week1Month1: boolean;
  niCategory: NiCategory;
  studentLoanPlan: StudentLoanPlan;
  postgradLoan: boolean;
  pensionScheme: PensionScheme;
  pensionBasis: PensionBasis;
  employeePensionRate: number;
  employerPensionRate: number;
  lines: PayslipLineInput[];
  taxablePayToDate: number;
  taxPaidToDate: number;
};

export type PayslipResult = {
  grossPay: number;
  taxablePay: number;
  niablePay: number;
  pensionablePay: number;
  incomeTax: number;
  employeeNi: number;
  employerNi: number;
  employeePension: number;
  employerPension: number;
  salarySacrifice: number;
  studentLoan: number;
  postgradLoan: number;
  otherDeductions: number;
  netPay: number;
  employerCost: number;
  warnings: string[];
};

export function calculatePayslip(input: PayslipInput, rates: TaxYearRates): PayslipResult {
  const warnings: string[] = [];
  let gross = 0;
  let taxable = 0;
  let niable = 0;
  let pensionable = 0;
  let otherDeductions = 0;

  for (const line of input.lines) {
    const amount = round2(Number(line.amount) || 0);
    if (line.kind === "earning") {
      gross += amount;
      if (line.taxable) taxable += amount;
      if (line.niable) niable += amount;
      if (line.pensionable) pensionable += amount;
    } else {
      otherDeductions += amount;
      if (line.taxable) taxable -= amount;
      if (line.niable) niable -= amount;
    }
  }

  const pension = pensionContributions(
    pensionable,
    input.pensionScheme,
    input.pensionBasis,
    input.employeePensionRate,
    input.employerPensionRate,
    input.frequency,
    rates,
  );

  let employeePension = 0;
  let employerPension = pension.employer;
  let sacrifice = 0;
  if (input.pensionScheme === "salary_sacrifice") {
    // The employee gives up this pay; the employer pays it into the pension instead
    sacrifice = pension.employeeGross;
    gross -= sacrifice;
    taxable -= sacrifice;
    niable -= sacrifice;
    employerPension = round2(employerPension + sacrifice);
  } else if (input.pensionScheme === "net_pay") {
    employeePension = pension.employeeGross;
    taxable -= employeePension;
  } else if (input.pensionScheme === "relief_at_source") {
    // Taken after tax; the provider claims basic-rate relief on top
    employeePension = round2((pension.employeeGross * (100 - rates.basic_rate)) / 100);
  }

  taxable = round2(Math.max(0, taxable));
  niable = round2(Math.max(0, niable));

  const tax = incomeTax(
    {
      taxCode: input.taxCode,
      week1Month1: input.week1Month1,
      frequency: input.frequency,
      period: input.period,
      taxablePay: taxable,
      taxablePayToDate: input.taxablePayToDate,
      taxPaidToDate: input.taxPaidToDate,
    },
    rates,
  );
  warnings.push(...tax.warnings);

  const ni = nationalInsurance(niable, input.niCategory, input.frequency, rates);
  const loans = studentLoans(niable, input.studentLoanPlan, input.postgradLoan, input.frequency, rates);

  gross = round2(gross);
  const net = round2(
    gross - tax.tax - ni.employee - employeePension - loans.studentLoan - loans.postgradLoan - otherDeductions,
  );
  if (net < 0) warnings.push("Net pay is below zero: check the deductions.");
  if (tax.tax < 0) warnings.push(`Tax refund of ${(-tax.tax).toFixed(2)} (cumulative code).`);

  return {
    grossPay: gross,
    taxablePay: taxable,
    niablePay: niable,
    pensionablePay: pension.base,
    incomeTax: tax.tax,
    employeeNi: ni.employee,
    employerNi: ni.employer,
    employeePension,
    employerPension,
    salarySacrifice: sacrifice,
    studentLoan: loans.studentLoan,
    postgradLoan: loans.postgradLoan,
    otherDeductions: round2(otherDeductions),
    netPay: net,
    employerCost: round2(gross + ni.employer + employerPension),
    warnings,
  };
}

/* ------------------------------------------------------------------ */
/* Basic pay for a period                                               */
/* ------------------------------------------------------------------ */

const DAY = 86_400_000;
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY) + 1;

/**
 * Basic pay of the period from the employee's salary and its frequency (Yearly, Monthly,
 * Weekly). Starters and leavers are paid for the calendar days they work in the period.
 */
export function basicPayForPeriod(input: {
  salary: number;
  salaryFrequency: string | null | undefined;
  frequency: PayFrequency;
  periodStart: string;
  periodEnd: string;
  hireDate?: string | null;
  leaveDate?: string | null;
}): { amount: number; daysWorked: number; daysInPeriod: number; warning?: string } {
  const salary = Number(input.salary) || 0;
  const per = (input.salaryFrequency || "Yearly").toLowerCase();
  let annual: number | null;
  if (per === "yearly" || per === "annually" || per === "annual") annual = salary;
  else if (per === "monthly") annual = salary * 12;
  else if (per === "weekly") annual = salary * 52;
  else annual = null;

  const daysInPeriod = days(input.periodStart, input.periodEnd);
  const from = input.hireDate && input.hireDate > input.periodStart ? input.hireDate : input.periodStart;
  const to = input.leaveDate && input.leaveDate < input.periodEnd ? input.leaveDate : input.periodEnd;
  const daysWorked = to < from ? 0 : days(from, to);

  if (annual === null) {
    return {
      amount: 0,
      daysWorked,
      daysInPeriod,
      warning: "Paid by the hour: enter the basic pay or add hours on this payslip.",
    };
  }
  const full = annual / periodsIn(input.frequency);
  const amount = daysWorked >= daysInPeriod ? full : (full * daysWorked) / daysInPeriod;
  return { amount: round2(amount), daysWorked, daysInPeriod };
}
