// app/[slug]/hr/payroll/elements/[id]/page.tsx

import PayElementRecord from "@/app/components/hr/payroll/PayElementRecord";

export default async function PayElementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PayElementRecord id={id} />;
}
