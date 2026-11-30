// app/components/layout/header/CompanyBrand.tsx

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";

/** Fired by the company setup form after the logo or name changes. */
export const COMPANY_BRANDING_EVENT = "company-branding-updated";

export type CompanyBranding = { name: string; logo_url: string | null };

/** Tell the header that the company name / logo changed. */
export function notifyCompanyBrandingChanged(branding: Partial<CompanyBranding>) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<Partial<CompanyBranding>>(COMPANY_BRANDING_EVENT, {
      detail: branding,
    }),
  );
}

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("") || "C";

/**
 * Company logo for the top-right of the app header.
 * Falls back to the company name (with an initials badge) when no logo is set.
 */
export default function CompanyBrand({ compact = false }: { compact?: boolean }) {
  const { data: session } = useSession();
  const slug = session?.user?.company_slug;

  const [branding, setBranding] = useState<CompanyBranding | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    let alive = true;

    fetch("/api/setup/general/company/branding", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: CompanyBranding | null) => {
        if (alive && data) setBranding(data);
      })
      .catch(() => {
        /* header keeps the fallback */
      });

    const onChanged = (event: Event) => {
      const detail = (event as CustomEvent<Partial<CompanyBranding>>).detail || {};
      setLogoFailed(false);
      setBranding((prev) => ({
        name: detail.name ?? prev?.name ?? "",
        logo_url: detail.logo_url !== undefined ? detail.logo_url : (prev?.logo_url ?? null),
      }));
    };

    window.addEventListener(COMPANY_BRANDING_EVENT, onChanged);
    return () => {
      alive = false;
      window.removeEventListener(COMPANY_BRANDING_EVENT, onChanged);
    };
  }, []);

  if (!branding) {
    return <div className="h-9 w-28 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />;
  }

  const name = branding.name || "Company";
  const showLogo = Boolean(branding.logo_url) && !logoFailed;
  const href = slug ? `/${slug}/setup/system/company` : undefined;

  const content = showLogo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={branding.logo_url as string}
      alt={`${name} logo`}
      onError={() => setLogoFailed(true)}
      className={`${compact ? "max-h-8 max-w-[96px]" : "max-h-10 max-w-[150px]"} w-auto object-contain`}
    />
  ) : (
    <span className="flex items-center gap-2">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-800 text-xs font-bold text-white">
        {initialsOf(name)}
      </span>
      {!compact && (
        <span className="max-w-[160px] truncate text-sm font-semibold text-slate-900 dark:text-white">
          {name}
        </span>
      )}
    </span>
  );

  const className =
    "flex h-10 items-center rounded-lg px-1.5 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800";

  return href ? (
    <Link href={href} className={className} title={`${name} — company setup`}>
      {content}
    </Link>
  ) : (
    <div className={className} title={name}>
      {content}
    </div>
  );
}
