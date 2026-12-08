// app/[slug]/finance/chart-of-accounts/[id]/edit/page.tsx

import AccountForm from "@/app/components/finance/AccountForm";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";

export default async function EditAccountPage({
  params,
}: {
  params: Promise<{ slug: string; id: string }>;
}) {
  const { slug, id } = await params;

  return (
    <div className="space-y-5">
      <Breadcrumbs
        items={[
          {
            label: "Chart of Accounts",
            href: `/${slug}/finance/chart-of-accounts`,
          },
          { label: "Edit Account" },
        ]}
      />
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
          Edit G/L Account
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Update the account&apos;s placement, details and status.
        </p>
      </div>
      <div className="max-w-5xl">
        <AccountForm slug={slug} id={id} />
      </div>
    </div>
  );
}
