// app/components/layout/sidebar/CompanySidebar.tsx

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { useState } from "react";
import { Icon } from "@iconify/react";
import SimpleBar from "simplebar-react";
import { useAllowedMenu } from "./useAllowedMenu";
import { getCompanySidebarItems } from "./company_sidebaritems";
import FullLogo from "../shared/logo/FullLogo";

import SidebarSvgIcon from "@/app/components/layout/sidebar/components/SidebarSvgIcon";

/** Set at build time from version.json (next.config.ts). */
const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || "1.0.0";

interface SidebarItemType {
  heading?: string;
  id?: number | string;
  name?: string;
  title?: string;
  icon?: string;
  url?: string;
  /** Also mark the item active on any path under this prefix (e.g. record pages). */
  activePrefix?: string;
  children?: SidebarItemType[];
}

/** A menu section (optional heading + items). */
export interface SidebarSection {
  heading?: string;
  children?: SidebarItemType[];
}

const matchesItem = (item: SidebarItemType, currentPath: string): boolean =>
  (item.url != null && currentPath === item.url) ||
  (item.activePrefix != null &&
    (currentPath === item.activePrefix ||
      currentPath.startsWith(`${item.activePrefix}/`)));

// interface CompanySidebarProps {
//   collapsed?: boolean;
// }

interface CompanySidebarProps {
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  /** Custom menu (e.g. super admin). Defaults to the company menu. */
  sections?: SidebarSection[];
}

const isItemActive = (item: SidebarItemType, currentPath: string): boolean => {
  if (matchesItem(item, currentPath)) {
    return true;
  }

  if (item.children) {
    return item.children.some((child) => isItemActive(child, currentPath));
  }

  return false;
};

const getActiveParentIds = (
  items: SidebarItemType[],
  currentPath: string,
): (string | number)[] => {
  let result: (string | number)[] = [];

  for (const item of items) {
    if (item.children) {
      const active = isItemActive(item, currentPath);
      if (active && item.id) {
        result.push(item.id);
      }
      result = [...result, ...getActiveParentIds(item.children, currentPath)];
    }
  }
  return result;
};

// const CompanySidebar = ({ collapsed = false }: CompanySidebarProps) => {

const CompanySidebar = ({
  collapsed = false,
  onToggleCollapse,
  sections,
}: CompanySidebarProps) => {
  const pathname = usePathname();
  const { data: session } = useSession();

  /* Menus opened / closed by clicking. Several levels stay open together (HR › Payroll ›
     Pay Runs); opening a menu closes its siblings at the same level only. */
  const [manualOpen, setManualOpen] = useState<Set<string | number>>(
    () => new Set(),
  );
  const [manualClosed, setManualClosed] = useState<Set<string | number>>(
    () => new Set(),
  );

  const slug = session?.user?.company_slug;

  /* Company users: their company menu, filtered by role. The platform admin area passes its
     own menu (Dashboard, Companies) in `sections`; platform admins have no company. */
  const companyMenuItems = useAllowedMenu(slug);
  const allMenuItems: SidebarSection[] = sections ?? companyMenuItems;

  const menuItems = allMenuItems.filter(
    (section) => section.heading !== "Management",
  );

  const autoOpenMenus = menuItems.length
    ? getActiveParentIds(
        menuItems.flatMap((section) => section.children || []),
        pathname,
      )
    : [];

  /* Open = the menus of the current page (unless closed by hand) + the ones opened by hand */
  const openMenus = Array.from(
    new Set([
      ...autoOpenMenus.filter((id) => !manualClosed.has(id)),
      ...manualOpen,
    ]),
  );

  const toggleMenu = (
    id: string | number,
    siblingIds: (string | number)[] = [],
  ) => {
    const isOpenNow = openMenus.includes(id);

    setManualOpen((prev) => {
      const next = new Set(prev);
      if (isOpenNow) {
        next.delete(id);
      } else {
        // Accordion per level: siblings close, parents and children are left alone
        siblingIds.forEach((s) => s !== id && next.delete(s));
        next.add(id);
      }
      return next;
    });

    setManualClosed((prev) => {
      const next = new Set(prev);
      if (isOpenNow) {
        next.add(id);
      } else {
        next.delete(id);
        siblingIds.forEach((s) => s !== id && autoOpenMenus.includes(s) && next.add(s));
      }
      return next;
    });
  };

  const renderItems = (
    items: SidebarItemType[],
    level = 0,
  ): React.ReactNode => {
    /* Menus at this level, so opening one can close the others */
    const siblingIds = items
      .filter((i) => i.children?.length && i.id != null)
      .map((i) => i.id as string | number);

    return items.map((item) => {
      if (item.heading) {
        if (collapsed) {
          return null;
        }

        return (
          <div
            key={item.heading}
            className="mt-4 mb-2 px-3 text-[12px] tracking-[0.14em] text-emerald-100/50"
          >
            {item.heading}
          </div>
        );
      }

      const isActive = isItemActive(item, pathname);
      const isSelected = matchesItem(item, pathname);
      const hasChildren = Boolean(item.children?.length);
      const isOpen = item.id != null && openMenus.includes(item.id);

      /* Row styles (screenshot design):
         - top level: icon + bold label, soft pill when its group is open
         - nested: no icon, lighter text, tree guide line on the left,
           selected item = green pill with a mint accent bar */
      let rowState: string;
      if (collapsed) {
        rowState = isSelected
          ? "bg-emerald-600 text-white"
          : isActive
            ? "bg-white/10 text-white"
            : "text-emerald-50/85 hover:bg-white/10 hover:text-white";
      } else if (isSelected) {
        rowState =
          "bg-[#1f5a3d] font-bold text-white shadow-[0_1px_0_rgba(255,255,255,0.06)_inset]";
      } else if (level === 0 && (isActive || isOpen)) {
        rowState = "bg-white/[0.06] font-semibold text-white";
      } else if (isActive) {
        rowState = "font-semibold text-white hover:bg-white/[0.06]";
      } else {
        rowState =
          level === 0
            ? "font-semibold text-emerald-50/85 hover:bg-white/[0.06] hover:text-white"
            : "text-emerald-50/75 hover:bg-white/[0.06] hover:text-white";
      }

      const rowSize = collapsed
        ? "justify-center px-0 py-2.5"
        : level === 0
          ? "gap-3 px-3 py-2.5 text-[15px]"
          : level === 1
            ? "gap-2.5 px-3 py-2 text-[14.5px] tracking-[0.01em]"
            : "gap-2.5 px-3 py-1.5 text-[13.5px] tracking-[0.01em]";

      const rowClassName = `relative flex w-full items-center rounded-lg transition-all duration-150 group ${rowSize} ${rowState}`;

      // const iconName = item.icon || "solar:widget-2-linear"; bg-slate-900/50 font-semibold text-emerald-400
      /* const icon =
        level === 0 && item.icon ? (
          <SidebarSvgIcon
            src={item.icon}
            size={level === 0 ? 20 : 18}
            collapsed={collapsed}
            className={`shrink-0 ${
              isSelected
                ? "text-emerald-400"
                : "text-slate-400 group-hover:text-slate-200"
            }`}
          />
        ) : null; */
      /* const iconName =
        item.icon ||
        (hasChildren
          ? "solar:folder-with-files-linear"
          : "solar:record-circle-linear");

      const icon = (
        <SidebarSvgIcon
          src={iconName}
          size={level === 0 ? 20 : 18}
          collapsed={collapsed}
          className={` shrink-0 ${isSelected ? "text-emerald-400" : "text-slate-400 group-hover:text-slate-200"}`}
        />
      ); */

      const iconName =
        item.icon ||
        (hasChildren
          ? "solar:folder-with-files-linear"
          : "");
          // solar:record-circle-linear

      /* Icons only on top-level rows (and always when collapsed). */
      const showIcon = Boolean(iconName) && (collapsed || level === 0);
      const icon = showIcon ? (
        <Icon
          icon={iconName}
          width={20}
          height={20}
          className={`shrink-0 transition-colors ${
            isSelected || isActive || isOpen
              ? "text-white"
              : "text-emerald-50/80 group-hover:text-white"
          }`}
        />
      ) : null;

      const label = (
        <span
          className={`min-w-0 flex-1 truncate text-left transition-all duration-150 ${collapsed ? "hidden" : "block"}`}
        >
          {item.title || item.name}
        </span>
      );

      const arrow = hasChildren && !collapsed && (
        <Icon
          icon="tabler:chevron-down"
          width={16}
          className={`shrink-0 transition-transform duration-200 ${
            isOpen ? "rotate-180 text-white" : "text-emerald-50/60"
          }`}
        />
      );

      /* Mint accent bar on the selected item */
      const accent = isSelected && !collapsed && (
        <span className="pointer-events-none absolute left-0 top-1/2 h-[55%] w-[3px] -translate-y-1/2 rounded-full bg-emerald-300 shadow-[0_0_8px_rgba(110,231,183,0.6)]" />
      );

      const content = (
        <>
          {accent}
          {icon}
          {label}
          {arrow}

          {/* Tooltip when collapsed */}
          {collapsed && (
            <span className=" pointer-events-none absolute left-full z-50 ml-2 whitespace-nowrap rounded-md bg-slate-900 px-2.5 py-1.5 text-md text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
              {item.title || item.name}
            </span>
          )}
        </>
      );

      if (collapsed && hasChildren) {
        return (
          <div key={item.id ?? item.name} className="group relative mb-0.5">
            <button
              type="button"
              title={item.title || item.name}
              onClick={() => {
                if (item.id != null) {
                  toggleMenu(item.id, siblingIds);
                }
              }}
              className={rowClassName}
            >
              {content}
            </button>

            {isOpen && (
              <div className=" absolute left-full top-0 z-50 ml-2 min-w-[220px] rounded-lg border border-slate-700 bg-[#11161D] p-2 shadow-2xl ">
                <div className="mb-1 px-2 py-1.5 text-md font-semibold text-white">
                  {item.title || item.name}
                </div>

                <div className="space-y-0.5">
                  {renderItems(item.children!, level + 1)}
                </div>
              </div>
            )}
          </div>
        );
      }

      return (
        <div key={item.id ?? item.name} className="w-full">
          {item.url ? (
            <Link
              href={item.url}
              title={collapsed ? item.title || item.name : undefined}
              className={rowClassName}
            >
              {content}
            </Link>
          ) : (
            <button
              type="button"
              title={collapsed ? item.title || item.name : undefined}
              onClick={() => {
                if (item.id != null) {
                  toggleMenu(item.id, siblingIds);
                }
              }}
              className={`${rowClassName} cursor-pointer`}
            >
              {content}
            </button>
          )}

          {hasChildren && !collapsed && (
            <div
              className={`overflow-hidden transition-[max-height,opacity] duration-200 ease-in-out ${isOpen ? "max-h-[2400px] opacity-100" : "pointer-events-none max-h-0 opacity-0"}`}
            >
              {/* Tree guide line under the parent */}
              <div
                className={`my-1.5 space-y-1 border-l border-white/15 pl-2.5 ${
                  level === 0 ? "ml-[21px]" : "ml-6"
                }`}
              >
                {renderItems(item.children!, level + 1)}
              </div>
            </div>
          )}
        </div>
      );
    });
  };

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden">
      {/* =========================================
        Sidebar Background Image
    ========================================= */}
      <div
        className="absolute inset-0 bg-no-repeat"
        style={{
          backgroundImage: "url('/images/logos/Silvin_sidebar_bg-1.png')",
          backgroundSize: collapsed ? "auto 100%" : "cover",
          backgroundPosition: "center top",
        }}
      />

      {/* Background Overlay */}
      {/* <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(180deg, rgba(5, 20, 12, 0.78) 0%, rgba(5, 20, 12, 0.88) 100%)",
        }}
      /> */}

      {/* =========================================
        Sidebar Brand / Logo Section
    ========================================= */}
      <div
        className={`
        relative z-20
        flex h-16 shrink-0 items-center
        border-b border-white/10
        transition-all duration-200
        ${collapsed ? "justify-center px-1" : "justify-between px-3"}
      `}
      >
        {/* Logo */}
        {!collapsed && (
          <div className="min-w-0 flex-1 overflow-hidden">
            <FullLogo />
          </div>
        )}

        {/* Collapse / Expand Button */}
        <button
          type="button"
          onClick={onToggleCollapse}
          className="
          flex h-9 w-9 shrink-0
          items-center justify-center
          rounded-md
          text-white/80
          transition-colors
          hover:bg-white/10
          hover:text-white
        "
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          <Icon
            icon={
              collapsed
                ? "solar:sidebar-minimalistic-outline"
                : "solar:sidebar-minimalistic-outline"
            }
            width={20}
            height={20}
          />
        </button>
      </div>

      {/* =========================================
        Sidebar Navigation
    ========================================= */}
      <SimpleBar
        className="
        relative z-10
        min-h-0 flex-1
        overflow-x-visible
        bg-transparent
        text-[14px] text-white
      "
        style={{ height: "auto" }}
      >
        <div
          className={`py-3 transition-all duration-200 ${
            collapsed ? "px-1.5" : "px-3"
          }`}
        >
          {menuItems.map((section, index) => (
            <div key={index} className="mb-4 space-y-1">
              {renderItems([
                ...(section.heading ? [{ heading: section.heading }] : []),
                ...(section.children || []),
              ])}
            </div>
          ))}
        </div>
      </SimpleBar>

      {/* =========================================
        App version (raised on every build, see scripts/bump-version.mjs)
    ========================================= */}
      <div
        className={`relative z-10 shrink-0 border-t border-white/10 py-2.5 ${
          collapsed ? "px-1.5 text-center" : "px-4"
        }`}
        title={`Version ${APP_VERSION}`}
      >
        {collapsed ? (
          <span className="block text-[10px] font-semibold tracking-wide text-white/60">v{APP_VERSION}</span>
        ) : (
          <div className="flex items-center gap-2 text-[11px] text-white/60">
            <Icon icon="tabler:git-commit" width={16} height={16} className="shrink-0 text-white/50" />
            <span>Version</span>
            <span className="ml-auto rounded-md bg-white/10 px-2 py-0.5 font-semibold tabular-nums tracking-wide text-white/90 ring-1 ring-white/15">
              {APP_VERSION}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

export default CompanySidebar;

