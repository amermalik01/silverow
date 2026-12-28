// app/[slug]/hr/payroll/runs/[id]/page.tsx

import PayRunRecord from "@/app/components/hr/payroll/PayRunRecord";

export default async function PayRunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PayRunRecord id={id} />;
}
