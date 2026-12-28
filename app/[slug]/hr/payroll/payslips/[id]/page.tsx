// app/[slug]/hr/payroll/payslips/[id]/page.tsx

import PayslipView from "@/app/components/hr/payroll/PayslipView";

export default async function PayslipPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PayslipView url={`/api/hr/payroll/payslips/${id}`} />;
}
