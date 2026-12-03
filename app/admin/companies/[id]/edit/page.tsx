// app/admin/companies/[id]/edit/page.tsx

import CompanyRecord from "@/app/components/admin/companies/CompanyRecord";

export default async function EditCompanyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <CompanyRecord id={id} />;
}
