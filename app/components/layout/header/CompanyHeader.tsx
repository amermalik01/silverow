// app/components/layout/header/CompanyHeader.tsx

"use client";

import { useState, useEffect, useRef } from "react";
import { useTheme } from "next-themes";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { Icon } from "@iconify/react";

import Profile from "./Profile";
import Notifications from "./Notifications";
import SidebarLayout from "../sidebar/Sidebar";
import FullLogo from "../shared/logo/FullLogo";

import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";

import { getCompanySidebarItems } from "../sidebar/company_sidebaritems";
import { useAllowedMenu } from "../sidebar/useAllowedMenu";
import Search from "./Search";
import CompanyBrand from "./CompanyBrand";

// interface CompanyHeaderProps {
//   sidebarCollapsed?: boolean;
//   onToggleSidebar?: () => void;
// }

interface MenuItem {
  id?: number | string;
  name?: string;
  title?: string;
  icon?: string;
  url?: string;
  children?: MenuItem[];
}

const isItemActive = (item: MenuItem, pathname: string): boolean => {
  if (item.url && pathname === item.url) {
    return true;
  }

  if (item.children?.length) {
    return item.children.some((child) => isItemActive(child, pathname));
  }

  return false;
};

interface ManagementMenuItemProps {
  item: MenuItem;
  pathname: string;
  level?: number;
  defaultOpen?: boolean;
}

const ManagementMenuItem = ({
  item,
  pathname,
  level = 0,
  defaultOpen = false,
}: ManagementMenuItemProps) => {
  const hasChildren = Boolean(item.children?.length);
  const active = isItemActive(item, pathname);

  const [open, setOpen] = useState(defaultOpen || (active && hasChildren));

  if (item.url) {
    return (
      <Link
        href={item.url}
        className={` group flex items-center gap-2 rounded-md px-2.5 py-2 text-xs transition-colors ${active ? "bg-emerald-500/10 text-emerald-500" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"} `}
        style={{ marginLeft: level * 12 }}
      >
        {level > 0 && (
          <span
            className={` h-1.5 w-1.5 shrink-0 rounded-full ${active ? "bg-emerald-500" : "bg-slate-400 dark:bg-slate-600"} `}
          />
        )}
        {level === 0 && item.icon && (
          <Icon icon={item.icon} width={17} height={17} className="shrink-0" />
        )}
        <span className="min-w-0 flex-1 truncate">
          {" "}
          {item.title || item.name}{" "}
        </span>{" "}
      </Link>
    );
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors ${active ? "text-emerald-500" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"}`}
        style={{
          marginLeft: level * 12,
          width: `calc(100% - ${level * 12}px)`,
        }}
      >
        {level === 0 && item.icon && (
          <Icon icon={item.icon} width={17} height={17} className="shrink-0" />
        )}

        {level > 0 && (
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${active ? "bg-emerald-500" : "bg-slate-400 dark:bg-slate-600"}`}
          />
        )}

        <span className="min-w-0 flex-1 font-medium">
          {" "}
          {item.title || item.name}{" "}
        </span>
        <Icon
          icon={
            open ? "solar:alt-arrow-up-linear" : "solar:alt-arrow-down-linear"
          }
          width={14}
          height={14}
          className="shrink-0 text-slate-400"
        />
      </button>

      <div
        className={` overflow-hidden transition-[max-height,opacity] duration-200 ease-in-out ${open ? "max-h-[2000px] opacity-100" : "pointer-events-none max-h-0 opacity-0"} `}
      >
        {" "}
        <div className="mt-0.5 space-y-0.5">
          {" "}
          {item.children?.map((child) => (
            <ManagementMenuItem
              key={child.id ?? child.name}
              item={child}
              pathname={pathname}
              level={level + 1}
            />
          ))}{" "}
        </div>{" "}
      </div>
    </div>
  );
};

/* =========================================================
    Company Header
    ========================================================= */

// const CompanyHeader = ({
//   sidebarCollapsed = false,
//   onToggleSidebar,
// }: CompanyHeaderProps) => {

const CompanyHeader = () => {
  const { theme, setTheme } = useTheme();

  const pathname = usePathname();
  const { data: session } = useSession();

  const [isOpen, setIsOpen] = useState(false);
  const [managementOpen, setManagementOpen] = useState(false);

  const managementRef = useRef<HTMLDivElement>(null);

  setTheme("light");

  /* =======================================================
      Theme
      ======================================================= */

  const toggleMode = () => {
    setTheme(theme === "light" ? "dark" : "light");
  };

  /* =======================================================
      Company Menu
      ======================================================= */

  const slug = session?.user?.company_slug;

  // const allSections = slug ? getCompanySidebarItems(slug) : [];
  const allSections = useAllowedMenu(slug);

  const managementSection = allSections.find(
    (section) => section.heading === "Management",
  );

  const managementItems = (managementSection?.children || []) as MenuItem[];

  /* =======================================================
      Close Management Dropdown On Outside Click
      ======================================================= */

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        managementRef.current &&
        !managementRef.current.contains(event.target as Node)
      ) {
        setManagementOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  return (
    <>
      <header
        className=" h-16 shrink-0 border-b text-white"
        style={{
          backgroundColor: "#fff",
        }}
      >
        {/* #103701 0d2f19 */}
        {/* bg-erp-header-dark dark:bg-[#262F3C]  */}
        <nav className=" h-16 px-4 xl:px-6 flex items-center justify-between w-full ">
          {/* =================================================
              Mobile Toggle
              ================================================= */}
          <div className="flex items-center xl:hidden">
            <button
              type="button"
              onClick={() => setIsOpen(true)}
              className="
                  p-2
                  flex
                  justify-center
                  items-center
                  cursor-pointer
                  rounded-full
                  hover:bg-white/10
                  transition
                  "
              aria-label="Open sidebar"
            >
              <Icon icon="tabler:menu-2" height={20} width={20} />
            </button>
          </div>

          {/* =================================================
                  Mobile Logo
              ================================================= */}
          <div className="block xl:hidden">
            <FullLogo />
          </div>

          {/* =================================================
                  Mobile Actions
              ================================================= */}

          {/* Mobile Header */}

          <div className="flex w-full items-center gap-2 xl:hidden">
            <div className="flex shrink-0 items-center">
              <button
                type="button"
                onClick={() => setIsOpen(true)}
                className="rounded-full p-2 transition hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Open sidebar"
              >
                <Icon
                  icon="tabler:menu-2"
                  height={20}
                  width={20}
                  className="text-slate-700 dark:text-slate-200"
                />
              </button>
            </div>

            <div className="min-w-0 flex-1">
              <Search />
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <CompanyBrand compact />
              <Profile />
            </div>
          </div>
          {/* <div
            className="
              flex
              xl:hidden
              items-center
              gap-1
            "
          >

            <Profile />
          </div> */}

          {/* ===============================================
              Desktop Header
          ================================================= */}

          <div
            className="
              hidden xl:grid
              w-full
              grid-cols-[minmax(0,1fr)_minmax(360px,460px)_minmax(0,1fr)]
              items-center
              gap-4
            "
          >
            {/* Left Spacer */}

            <div />

            {/* Center Search */}

            <div className="flex w-full justify-center">
              <Search />
            </div>

            {/* Right Side Actions */}

            <div className="flex items-center justify-end gap-3">
              {/* Company logo (or name when no logo is uploaded) */}
              <CompanyBrand />

              <div className="mx-1 h-8 w-px bg-slate-200 dark:bg-slate-700" />

              <Notifications />

              {/* Management Settings */}

              <div ref={managementRef} className="relative">
                <button
                  type="button"
                  onClick={() => setManagementOpen((prev) => !prev)}
                  className={`
                    flex h-9 w-9 items-center justify-center
                    rounded-full transition-colors
                    ${
                      managementOpen
                        ? "bg-emerald-500/10 text-emerald-600"
                        : "text-slate-600 hover:bg-slate-100 hover:text-emerald-600"
                    }
                    dark:text-slate-300
                    dark:hover:bg-slate-800
                    dark:hover:text-emerald-400
                  `}
                  title="Management"
                  aria-label="Management"
                  aria-expanded={managementOpen}
                >
                  <Icon icon="solar:settings-linear" width={20} height={20} />
                </button>

                {/* Management Dropdown */}

                {managementOpen && (
                  <div
                    className="
                      absolute right-0 top-full z-[100]
                      mt-2 w-[300px]
                      max-w-[calc(100vw-2rem)]
                      overflow-hidden rounded-xl
                      border border-slate-200
                      bg-white shadow-2xl
                      dark:border-slate-700
                      dark:bg-[#11161D]
                    "
                  >
                    <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-700">
                      <div className="flex items-center gap-3">
                        <div
                          className="
                            flex h-9 w-9 shrink-0 items-center
                            justify-center rounded-lg
                            bg-emerald-500/10 text-emerald-500
                          "
                        >
                          <Icon
                            icon="solar:settings-linear"
                            width={19}
                            height={19}
                          />
                        </div>

                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 dark:text-white">
                            Management
                          </div>

                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            System configuration
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="max-h-[70vh] overflow-y-auto p-2">
                      {managementItems.length > 0 ? (
                        <div className="space-y-0.5">
                          {managementItems.map((item) => (
                            <ManagementMenuItem
                              key={item.id ?? item.name}
                              item={item}
                              pathname={pathname}
                              defaultOpen={item.id === "Settings"}
                            />
                          ))}
                        </div>
                      ) : (
                        <div className="px-3 py-5 text-center text-xs text-slate-500">
                          No management options available.
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Separator */}

              <div className="mx-1 h-8 w-px bg-slate-200 dark:bg-slate-700" />

              {/* Profile */}

              <Profile />
            </div>
          </div>
        </nav>
      </header>

      {/* =====================================================
              Mobile Sidebar
          ===================================================== */}
      <Sheet open={isOpen} onOpenChange={setIsOpen}>
        <SheetContent
          side="left"
          className="
              w-64
              p-0
              bg-slate-950
              border-r
              border-slate-800
              text-white
            "
        >
          <VisuallyHidden>
            <SheetTitle>Sidebar</SheetTitle>
          </VisuallyHidden>

          <SidebarLayout onClose={() => setIsOpen(false)} />
        </SheetContent>
      </Sheet>
    </>
  );
};

export default CompanyHeader;

{
  /* ===============================================
                  Desktop Header - Right Side Actions
              ================================================= */
}
{
  /* <div className=" hidden xl:flex items-center justify-end w-full">
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search />
              </div>

              <Notifications />
              <div ref={managementRef} className="relative">
                <button
                  type="button"
                  onClick={() => setManagementOpen((prev) => !prev)}
                  className={`
                    flex h-9 w-9 items-center justify-center
                    rounded-full transition
                    ${
                      managementOpen
                        ? "bg-black/15 text-black"
                        : "text-black/80 hover:bg-black/10 hover:text-black"
                    }
                  `}
                  title="Management"
                  aria-label="Management"
                  aria-expanded={managementOpen}
                >
                  <Icon icon="solar:settings-linear" width={20} height={20} />
                </button>
                {managementOpen && (
                  <div
                    className="
                      absolute right-0 top-full z-[100] mt-2
                      w-[300px] max-w-[calc(100vw-2rem)]
                      overflow-hidden rounded-xl
                      border border-slate-200 bg-white
                      shadow-2xl
                      dark:border-slate-700 dark:bg-[#11161D]
                      "
                  >
                    <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-700">
                      <div className="flex items-center gap-3">
                        <div
                          className="
                            flex h-9 w-9 shrink-0 items-center justify-center
                            rounded-lg bg-emerald-500/10 text-emerald-500
                          "
                        >
                          <Icon
                            icon="solar:settings-linear"
                            width={19}
                            height={19}
                          />
                        </div>

                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 dark:text-white">
                            Management
                          </div>

                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            System configuration
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="max-h-[70vh] overflow-y-auto p-2">
                      {managementItems.length > 0 ? (
                        <div className="space-y-0.5">
                          {managementItems.map((item) => (
                            <ManagementMenuItem
                              key={item.id ?? item.name}
                              item={item}
                              pathname={pathname}
                              defaultOpen={item.id === "Settings"}
                            />
                          ))}
                        </div>
                      ) : (
                        <div className="px-3 py-5 text-center text-xs text-slate-500">
                          No management options available.
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

            
              <div className="mx-1 h-8 w-px bg-black/20" />

            
              <Profile />
            </div>
          </div> */
}
/* 
          <div
            className="
                hidden
                xl:flex
                items-center
                justify-between
                w-full
              "
          >

            <div className="flex items-center gap-3">

              <button
                type="button"
                onClick={onToggleSidebar}
                className="
                    flex
                    h-9
                    w-9
                    items-center
                    justify-center
                    rounded-md
                    text-white/80
                    hover:bg-white/10
                    hover:text-white
                    transition
                  "
                title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                aria-label={
                  sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"
                }
              >
                <Icon
                  icon={
                    sidebarCollapsed
                      ? "solar:sidebar-minimalistic-outline"
                      : "solar:sidebar-minimalistic-outline"
                  }
                  width={20}
                  height={20}
                />
              </button>


              <FullLogo />
            </div>


            <div className="flex items-center gap-2">
               <button
                type="button"
                onClick={toggleMode}
                className="
                  p-2
                  rounded-full
                  hover:bg-white/10
                  transition
                "
                aria-label="Toggle theme"
              >
                <Icon
                  icon={
                    theme === "light" ? "tabler:moon" : "solar:sun-bold-duotone"
                  }
                  width={20}
                />
              </button>

             
              <Notifications /> 


              <div ref={managementRef} className="relative">
                <button
                  type="button"
                  onClick={() => setManagementOpen((prev) => !prev)}
                  className={`
                      flex
                      h-9
                      w-9
                      items-center
                      justify-center
                      rounded-full
                      transition
                      ${
                        managementOpen
                          ? "bg-white/15 text-white"
                          : "text-white/80 hover:bg-white/10 hover:text-white"
                      }
                    `}
                  title="Management"
                  aria-label="Management"
                  aria-expanded={managementOpen}
                >
                  <Icon icon="solar:settings-linear" width={20} height={20} />
                </button>


                {managementOpen && (
                  <div
                    className="
                      absolute
                      right-0
                      top-full
                      z-[100]
                      mt-2

                      w-[300px]
                      max-w-[calc(100vw-2rem)]

                      overflow-hidden
                      rounded-xl

                      border
                      border-slate-200
                      bg-white

                      shadow-2xl

                      dark:border-slate-700
                      dark:bg-[#11161D]
                    "
                  >

                    <div
                      className="
                        border-b
                        border-slate-200
                        px-4
                        py-3
                        dark:border-slate-700
                      "
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className="
                            flex
                            h-9
                            w-9
                            shrink-0
                            items-center
                            justify-center
                            rounded-lg
                            bg-emerald-500/10
                            text-emerald-500
                          "
                        >
                          <Icon
                            icon="solar:settings-linear"
                            width={19}
                            height={19}
                          />
                        </div>

                        <div className="min-w-0">
                          <div
                            className="
                              text-sm
                              font-semibold
                              text-slate-900
                              dark:text-white
                            "
                          >
                            Management
                          </div>

                          <div
                            className="
                          text-[11px]
                          text-slate-500
                          dark:text-slate-400
                        "
                          >
                            System configuration
                          </div>
                        </div>
                      </div>
                    </div>


                    <div
                      className="
                        max-h-[70vh]
                        overflow-y-auto
                        p-2
                      "
                    >
                      {managementItems.length > 0 ? (
                        <div className="space-y-0.5">
                          {managementItems.map((item) => (
                            <ManagementMenuItem
                              key={item.id ?? item.name}
                              item={item}
                              pathname={pathname}
                              defaultOpen={item.id === "Settings"}
                            />
                          ))}
                          
                        </div>
                      ) : (
                        <div
                          className="
                            px-3
                            py-5
                            text-center
                            text-xs
                            text-slate-500
                          "
                        >
                          No management options available.
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

  
              <div
                className="
                  mx-1
                  h-8
                  w-px
                  bg-white/20
                "
              />

              
              <Profile />
            </div>
          </div> */
