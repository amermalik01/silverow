// app/components/layout/shared/breadcrumb/BreadcrumbComp.tsx

"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { ChevronRight, Home } from "lucide-react";

export interface BreadcrumbItem {
  label: string;
  href?: string;
  active?: boolean;
}

interface BreadcrumbsProps {
  items: BreadcrumbItem[];
}

/* Top-level sidebar sections. The section is added automatically after
   "Home" (taken from the URL) so every page shows its full hierarchy,
   e.g. Home > Purchases > Purchase Orders > PO-0001. */
const SECTION_LABELS: Record<string, string> = {
  sales: "Sales",
  purchases: "Purchases",
  finance: "Finance",
  inventory: "Inventory",
  hr: "HR",
  reports: "Reports",
  setup: "Setup",
  energy: "Energy",
  crm: "CRM",
};

/**
 * Full-width breadcrumb bar shown at the top of every module page.
 * Colours follow the sidebar (deep emerald) so the bar reads as part of
 * the navigation rather than page content.
 */
export default function Breadcrumbs({ items }: BreadcrumbsProps) {
  const params = useParams<{ slug: string }>();
  const pathname = usePathname() ?? "";
  const slug = params.slug;

  const segments = pathname.split("/").filter(Boolean);
  /* Super admin pages live under /admin (no company slug). */
  const isAdminArea = segments[0]?.toLowerCase() === "admin";
  const sectionKey = segments[1]?.toLowerCase();
  const sectionLabel = isAdminArea
    ? "Super Admin"
    : sectionKey
      ? SECTION_LABELS[sectionKey]
      : undefined;
  const homeHref = slug ? `/${slug}/dashboard` : isAdminArea ? "/admin/dashboard" : "/";

  const firstLabel = items[0]?.label?.trim().toLowerCase();
  const trail: BreadcrumbItem[] =
    sectionLabel && firstLabel !== sectionLabel.toLowerCase()
      ? [{ label: sectionLabel }, ...items]
      : items;

  return (
    <div
      className="
        relative
        mb-4
        w-full
        overflow-hidden
        rounded-xl
        border
        border-emerald-950/40
        bg-gradient-to-r
        from-[#0a3d22]
        via-[#0f5130]
        to-[#14663c]
        px-3
        py-2
        shadow-sm
      "
    >
      {/* soft highlight, echoing the sidebar's active item */}
      <span
        aria-hidden
        className="pointer-events-none absolute -right-10 -top-12 h-32 w-56 rounded-full bg-emerald-400/10 blur-2xl"
      />

      <nav
        aria-label="Breadcrumb"
        className="relative flex flex-wrap items-center gap-y-1 text-xs text-emerald-100/80"
      >
        {/* Home */}
        <Link
          href={homeHref}
          className="
            flex
            items-center
            gap-1.5
            rounded-md
            px-2
            py-1
            font-medium
            transition-colors
            duration-150
            hover:bg-white/10
            hover:text-white
          "
        >
          <Home className="h-3.5 w-3.5 text-emerald-300" />
          Home
        </Link>

        {trail.map((item, index) => {
          const isLast = index === trail.length - 1;

          return (
            <div key={`${item.label}-${index}`} className="flex min-w-0 items-center">
              {/* Separator */}
              <ChevronRight className="mx-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400/60" />

              {item.href && !isLast ? (
                /* Intermediate breadcrumb (link) */
                <Link
                  href={item.href}
                  className="
                    max-w-[220px]
                    truncate
                    rounded-md
                    px-2
                    py-1
                    font-medium
                    text-emerald-50
                    transition-colors
                    duration-150
                    hover:bg-white/10
                    hover:text-white
                  "
                >
                  {item.label}
                </Link>
              ) : isLast ? (
                /* Current page */
                item.label && (
                  <span
                    aria-current="page"
                    className="
                      max-w-[280px]
                      truncate
                      rounded-md
                      bg-emerald-500
                      px-2.5
                      py-1
                      font-semibold
                      text-white
                      shadow-sm
                      ring-1
                      ring-white/20
                    "
                  >
                    {item.label}
                  </span>
                )
              ) : (
                /* Intermediate breadcrumb (no link) */
                item.label && (
                  <span className="max-w-[220px] truncate px-2 py-1 font-medium text-emerald-100/80">
                    {item.label}
                  </span>
                )
              )}
            </div>
          );
        })}
      </nav>
    </div>
  );
}

/* "use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ChevronRight, Home } from "lucide-react";
import CardBox from "@/app/components/shared/CardBox";

export interface BreadcrumbItem {
  label: string;
  href?: string;
  active?: boolean;
}

interface BreadcrumbsProps {
  items: BreadcrumbItem[];
}

export default function Breadcrumbs({ items }: BreadcrumbsProps) {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  return (
    <CardBox
      className="
        mb-4
        py-2
        px-2
        bg-[#F2F7F3]
        overflow-hidden
        rounded-md
        border
        border-[#D8E7DC]
        shadow-none
        relative
      "
    >
      <nav
        aria-label="Breadcrumb"
        className="flex items-center text-xs text-[#6B7F75]"
      >

        <Link
          href={`/${slug}/dashboard`}
          className="
            flex
            items-center
            gap-1
            px-2
            py-0.5
            rounded
            transition-colors
            hover:bg-[#E2EFE5]
            hover:text-[#0B4A0A]
          "
        >
          <Home className="h-3.5 w-3.5" />
          Home
        </Link>

        {items.map((item, index) => {
          const isLast = index === items.length - 1;

          return (
            <div key={`${item.label}-${index}`} className="flex items-center">
      
              <ChevronRight className="h-3 w-3 mx-0.5 text-[#A7B8AE]" />


              {item.href && !isLast ? (
                <Link
                  href={item.href}
                  className="
                    flex
                    items-center
                    px-2
                    py-0.5
                    rounded
                    transition-colors
                    hover:bg-[#E2EFE5]
                    hover:text-[#0B4A0A]
                  "
                >
                  {item.label}
                </Link>
              ) : (

                item.label && (
                  <span
                    className={
                      isLast
                        ? `
                        bg-[#0B4A0A]
                        text-white
                        px-2.5
                        py-0.5
                        rounded
                        font-medium
                      `
                        : ""
                    }
                  >
                    {item.label}
                  </span>
                )
              )}
            </div>
          );
        })}
      </nav>
    </CardBox>
  );
} */

/* "use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ChevronRight, Home } from "lucide-react";
import CardBox from "@/app/components/shared/CardBox";

export interface BreadcrumbItem {
  label: string;
  href?: string;
  active?: boolean;
}

interface BreadcrumbsProps {
  items: BreadcrumbItem[];
}

export default function Breadcrumbs({ items }: BreadcrumbsProps) {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  return (
    <CardBox className="mb-4 py-2 px-2 bg-lightsecondary overflow-hidden rounded-md border-none shadow-none relative">
      <nav
        aria-label="Breadcrumb"
        className="flex items-center  text-xs text-slate-500"
      >
        <Link
          href= {`/${slug}/dashboard`} 
          className="flex items-center gap-1 px-2 py-0.5 transition-colors hover:bg-[#0b3310] hover:text-white hover:rounded "
        >
          <Home className="h-3.5 w-3.5" />
          Home
        </Link>

        {items.map((item, index) => {
          const isLast = index === items.length - 1;

          return (
            <div
              key={`${item.label}-${index}`}
              className="flex items-center"
            >
              <ChevronRight className="h-3 w-3 text-slate-400" />

              {item.href && !isLast ? (
                <Link
                  href={item.href}
                  className="flex items-center hover:bg-[#0b3310] hover:text-white hover:rounded transition-colors px-2 py-0.5"
                >
                  {item.label}
                </Link>
              ) : (
                <span
                  className={
                    isLast
                      ? "bg-[#0b3310] text-white px-2 py-0.5 rounded"
                      : ""
                  }
                >
                  {item.label}
                </span>
              )}
            </div>
          );
        })}
      </nav>
    </CardBox>
  );
} */
/* text-emerald-800 bg-emerald-50 */
/* 'use client'

import CardBox from '@/app/components/shared/CardBox'
import Image from 'next/image'
import Link from 'next/link'

interface BreadcrumbItem {
  title: string
  to?: string
}

interface BreadCrumbType {
  title: string
  items?: BreadcrumbItem[]
}

const BreadcrumbComp = ({ items = [], title }: BreadCrumbType) => {
  return (
    <CardBox className="mb-6 py-4 bg-lightsecondary overflow-hidden rounded-md border-none shadow-none relative">
      <div className="grid grid-cols-12 gap-6 items-center">
        <div className="col-span-10">
          <h4 className="font-semibold text-xl mb-3">{title}</h4>

          <ol className="flex items-center whitespace-nowrap" aria-label="Breadcrumb">
            {items.map((item, index) => {
              const isLast = index === items.length - 1

              return (
                <li key={index} className="flex items-center">
                  {item.to && !isLast ? (
                    <Link
                      href={item.to}
                      className="text-xs text-muted-foreground opacity-80 leading-none hover:underline"
                    >
                      {item.title}
                    </Link>
                  ) : (
                    <span
                      className="text-xs text-muted-foreground leading-none"
                      aria-current={isLast ? 'page' : undefined}
                    >
                      {item.title}
                    </span>
                  )}

                  {!isLast && (
                    <span className="mx-2.5 h-1 w-1 rounded-full bg-muted-foreground" />
                  )}
                </li>
              )
            })}
          </ol>
        </div>

        <div className="col-span-2 flex justify-center -mb-7 max-h-[120px] max-w-[140px]">
          <div className="hidden sm:block absolute right-7 bottom-0">
            <Image
              src="/images/dashboard/customer-support-img.png"
              alt="support-img"
              width={145}
              height={95}
            />
          </div>
        </div>
      </div>
    </CardBox>
  )
}

export default BreadcrumbComp */
