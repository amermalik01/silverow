// /app/[slug]/finance/chart-of-accounts/create/page.tsx

import AccountForm from "@/app/components/finance/AccountForm";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";

export default async function CreateAccountPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  return (
    <div className="space-y-5">
      <Breadcrumbs
        items={[
          {
            label: "Chart of Accounts",
            href: `/${slug}/finance/chart-of-accounts`,
          },
          { label: "New Account" },
        ]}
      />
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
          New G/L Account
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Add an account to the chart of accounts.
        </p>
      </div>
      <div className="max-w-5xl">
        <AccountForm slug={slug} />
      </div>
    </div>
  );
}
