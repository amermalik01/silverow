// app/components/portal/benefits/benefitPdf.ts
// "Benefit Summary (PDF)": a one-look list of my benefits to keep or print.

import { format } from "date-fns";

import {
  BENEFIT_STATUS_OPTIONS,
  benefitDetailLines,
  benefitName,
  formatContribution,
} from "@/app/components/hr/employees/profile/benefitTypes";
import { formatMoney } from "@/app/components/hr/employees/profile/profileUi";
import type { EmployeeBenefit } from "@/types/hr/employee-profile";

import { benefitStatusOn, type BenefitTotals } from "./benefitSummary";

type Input = {
  employeeName: string;
  employeeCode: string;
  companyName: string;
  benefits: EmployeeBenefit[];
  totals: BenefitTotals;
  currency: string;
  today: string;
};

export async function downloadBenefitPdf(input: Input): Promise<void> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const allowed = new Set(regular.getCharacterSet());

  /** The built-in fonts only know Western letters; anything else would stop the download. */
  const clean = (text: string) => [...text].map((c) => (allowed.has(c.codePointAt(0) ?? 0) ? c : "?")).join("");
  const fit = (text: string, width: number, size: number) => {
    let out = clean(text);
    if (regular.widthOfTextAtSize(out, size) <= width) return out;
    while (out && regular.widthOfTextAtSize(`${out}...`, size) > width) out = out.slice(0, -1);
    return `${out}...`;
  };

  const LEFT = 48;
  const COLUMNS = [LEFT, 170, 372, 490];
  let page = pdf.addPage([595, 842]);
  let y = 780;

  const write = (text: string, x: number, options: { size?: number; strong?: boolean; width?: number; grey?: boolean } = {}) => {
    const size = options.size ?? 10;
    page.drawText(fit(text, options.width ?? 500, size), {
      x,
      y,
      size,
      font: options.strong ? bold : regular,
      color: options.grey ? rgb(0.4, 0.45, 0.5) : rgb(0.06, 0.09, 0.16),
    });
  };
  const next = (step: number) => {
    y -= step;
    if (y < 60) {
      page = pdf.addPage([595, 842]);
      y = 780;
    }
  };

  write("Benefit Summary", LEFT, { size: 20, strong: true });
  next(20);
  write(`${input.employeeName} (${input.employeeCode}) - ${input.companyName}`, LEFT);
  next(15);
  write(`As of ${format(new Date(`${input.today}T00:00:00`), "d MMM yyyy")}`, LEFT, { grey: true });
  next(32);

  ["Benefit", "Details", "Company pays", "Status"].forEach((h, i) => write(h, COLUMNS[i], { strong: true }));
  next(18);

  for (const b of input.benefits) {
    const lines = benefitDetailLines(b);
    write(benefitName(b), COLUMNS[0], { width: 115 });
    write(formatContribution(b.company_contribution, b.company_period, b.currency), COLUMNS[2], { width: 112 });
    const status = benefitStatusOn(b, input.today);
    write(BENEFIT_STATUS_OPTIONS.find((s) => s.value === status)?.label ?? status, COLUMNS[3], { width: 60 });
    for (const line of lines.length > 0 ? lines : ["-"]) {
      write(line, COLUMNS[1], { width: 195 });
      next(13);
    }
    next(6);
  }

  next(12);
  write(`Monthly benefit value: ${formatMoney(input.totals.monthly, input.currency)}`, LEFT, { strong: true });
  next(16);
  write(`Annual benefit value: ${formatMoney(input.totals.annual, input.currency)}`, LEFT, { strong: true });
  if (input.totals.oneOff > 0) {
    next(16);
    write(`One-off, not included above: ${formatMoney(input.totals.oneOff, input.currency)}`, LEFT);
  }

  const bytes = await pdf.save();
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `benefit-summary-${input.today}.pdf`;
  link.click();
  URL.revokeObjectURL(url);
}
