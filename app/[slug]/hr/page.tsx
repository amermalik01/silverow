// app/[slug]/hr/page.tsx
// "HR" in the breadcrumbs leads here: send people to the HR Dashboard.

import { redirect } from "next/navigation";

export default async function HrPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  redirect(`/${slug}/hr/dashboard`);
}
