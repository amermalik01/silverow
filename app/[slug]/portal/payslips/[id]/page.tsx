// app/[slug]/portal/payslips/[id]/page.tsx

import PayslipView from "@/app/components/hr/payroll/PayslipView";

export default async function MyPayslipPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  return <PayslipView url={`/api/me/payslips/${id}/pdf`} backHref={`/${slug}/portal/payslips`} />;
}
