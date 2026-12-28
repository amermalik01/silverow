// app/[slug]/hr/payroll/employees/[id]/page.tsx

import PayrollEmployeeRecord from "@/app/components/hr/payroll/PayrollEmployeeRecord";

export default async function PayrollEmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PayrollEmployeeRecord id={id} />;
}
