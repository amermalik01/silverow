//  app/components/auth/Login.tsx
"use client";

import CardBox from "../shared/CardBox";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { Icon } from "@iconify/react";

import { useState, FormEvent, useEffect } from "react";
import { getSession, signIn, useSession } from "next-auth/react";
import type { Session } from "next-auth";
import FullLogo from "../layout/shared/logo/FullLogo";
import { useRouter, useParams } from "next/navigation";

import bgImage from "@/public/images/logos/nevico-login-bg-1.png";
import Image from "next/image";

import TwoFactorStep from "./TwoFactorStep";

/** Sign-in refusals from the server (lib/services/auth/auth.service.ts). */
const SIGN_IN_ERRORS: Record<string, string> = {
  ACCOUNT_LOCKED: "This account is locked after too many failed sign-ins. Try again later or ask your administrator to reset your password.",
  RATE_LIMITED: "Too many sign-in attempts. Please wait a few minutes and try again.",
  PASSWORD_EXPIRED: "Your password has expired. Ask your administrator to set a new one.",
  COMPANY_SUSPENDED: "Your company's account is suspended. Please contact support.",
};

export const Login = () => {
  const { data: session, status } = useSession();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const router = useRouter();

  const redirectUser = (user: Session["user"]) => {
    if (user.is_platform_admin) {
      window.location.href = `/admin/dashboard`;
      return;
    }

    if (user.company_slug) {
      window.location.href = `/${user.company_slug}/dashboard`;
      return;
    }
  };

  useEffect(() => {
    if (status === "authenticated" && session?.user) {
      redirectUser(session.user);
    }
  }, [status, session]);

  const [mfaTicket, setMfaTicket] = useState<string | null>(null);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    const res = await signIn("credentials", {
      email,
      password,
      redirect: false,
    });

    if (!res?.ok) {
      const reason = res?.error ?? "";
      // Two-factor: the code step comes next (the ticket replaces the password)
      if (reason.startsWith("MFA_REQUIRED:")) {
        setMfaTicket(reason.slice("MFA_REQUIRED:".length));
        setPassword("");
        setLoading(false);
        return;
      }
      setError(SIGN_IN_ERRORS[reason] ?? "Invalid email or password");
      setLoading(false);
      return;
    }

    await goToWorkspace();
  };

  const goToWorkspace = async () => {
    const session = await getSession();

    if (session?.user?.is_platform_admin) {
      router.push("/admin/dashboard");
    }

    if (session?.user?.company_slug) {
      router.push(`/${session.user.company_slug}/dashboard`);
    }
  };

  const modules = [
    {
      // icon: "streamline:money-graph-analytics-business-product-graph-data-chart-analysis",
      // icon: "solar:wallet-money-linear",
      icon:"iconmind:data-warehouse-outline-thin",
      title: "Finance",
    },
    {
      // icon: "hugeicons:sale-tag-01",
      icon: "solar:chart-square-2-linear",
      // icon: "solar:cart-large-2-linear",
      title: "Sales",
    },
    {
      // icon: "bx:purchase-tag-alt",
      // icon: "solar:shield-keyhole-minimalistic-linear",
      icon: "ant-design:shopping-cart-outlined", 
      title: "Purchases",
    },
    {
      // icon: "carbon:inventory-management",
      icon: "solar:box-minimalistic-linear",
      title: "Inventory",
    },
    {
      // icon: "material-symbols:mail-outline-rounded",
      // icon: "solar:users-group-two-rounded-linear",
      icon: "bi:people",
      // title: "Human Resources",
      title: "HR",
      // title: "Mail",
    },
  ];

  return (
    <>
      {/* <div className="h-screen w-full flex justify-center items-center  bg-cover bg-center p-4"> */}
      <div className="relative flex h-screen w-screen items-center justify-center overflow-hidden">
        {/* Background Image Container */}
        <div className="absolute inset-0 -z-10">
          <Image
            src={bgImage}
            alt="Login Background"
            fill
            priority // Tells Next.js to load this image instantly
            placeholder="blur" // Optional: shows a blur-up effect while loading
            className="object-cover object-center"
          />
        </div>
        {/* bg-[url('/images/logos/nevico-login-bg-1.png')] */}
        {/* bg-lightprimary */}
        {/* <div className="md:min-w-[480px] min-w-max "> */}
        <div className="w-full sm:max-w-[480px] md:max-w-[520px] ">
          {/* CardBox */}
          <div
            className="
            w-full
            rounded-3xl
            bg-white/90
            backdrop-blur-xl
            border border-emerald-100/60
            shadow-[0_20px_80px_rgba(0,0,0,0.15)]
            text-slate-800
            p-4 sm:p-8 
          "
          >
            {/* <div className="h-1.5 w-20 rounded-full bg-gradient-to-r from-emerald-400 to-emerald-700 mx-auto mb-6" /> */}
            {/* <div className="h-1.5 w-16 rounded-full bg-emerald-600 mx-auto mb-6" /> */}

            <div className="text-center space-y-4">
              <div className="flex justify-center mb-4">
                {/* <div
                  className="
                    bg-gradient-to-r
                    from-emerald-800
                    to-emerald-700
                    rounded-2xl
                    px-8
                    py-5
                    shadow-lg
                    shadow-emerald-900/20
                  "
                >
                  <FullLogo />
                </div> 
                bg-emerald-800
                */}

                <Image
                  src="/images/logos/silvin_login_logo.png"
                  alt="logo"
                  width={320}
                  height={36}
                  // width={240}
                  // height={24}
                  className=" rtl:scale-x-[-1]"
                />{/* block dark:hidden */}

                {/* <div
                  className="
                  bg-[#0D2F19]
                  rounded-md
                  px-8
                  py-4
                  shadow-md
                  shadow-emerald-950/20
                "
                >
                <FullLogo />
                </div> */}
              </div>

              <div>
                {/* <span className="text-xs font-bold tracking-widest text-emerald-800 uppercase block mb-1">
                   Go Beyond With Silvin  ALL-IN-ONE BUSINESS MANAGEMENT
                </span> */}
                {/* <h2 className=" text-center text-2xl font-semibold text-slate-800">
                  Business Made Simple
                </h2> */}
                <p className="text-[16px] text-slate-500 mt-1">
                  Sign in to your workspace
                </p>{/* to continue */}
              </div>
            </div>

            {/* <h2 className=" text-center text-xl font-semibold text-white">
              Take full control of your business
            </h2> */}

            {error && (
              <div
                className="
                  mt-4
                  rounded-md
                  bg-red-50
                  border
                  border-red-200
                  text-red-600
                  text-sm
                  p-3
                  text-center
                "
              >
                {error}
              </div>
            )}

            {mfaTicket ? (
              <TwoFactorStep
                ticket={mfaTicket}
                onBack={(message) => {
                  setMfaTicket(null);
                  setError(message ?? "");
                }}
                onSignedIn={() => void goToWorkspace()}
              />
            ) : (
            <form onSubmit={handleLogin} className="mt-6 space-y-4">
              <div>
                <div>
                  <Label
                    htmlFor="email1"
                    className="mb-1.5 block text-lg  text-slate-700 dark:text-slate-700"
                  >
                    Email
                  </Label>
                </div>

                <div className="relative">
                  <Icon
                    icon="solar:letter-linear"
                    className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-lg pointer-events-none"
                  />
                  <Input
                    className="
                        h-12
                        pl-11
                        rounded-md
                        text-[16px]
                        border-slate-200
                        bg-slate-50/80
                        focus:bg-white
                        focus:border-emerald-600
                        focus:ring-4
                        focus:ring-emerald-100
                        transition-all
                    "
                    id="email1"
                    type="email"
                    placeholder="Enter your email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div>
                <div>
                  <Label
                    htmlFor="password1"
                    className="mb-1.5 block text-lg  text-slate-700 dark:text-slate-700"
                  >
                    Password
                  </Label>
                </div>

                <div className="relative">
                  <Icon
                    icon="solar:lock-password-linear"
                    className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-lg pointer-events-none"
                  />
                  <Input
                    className="
                      h-12
                      pl-11
                      rounded-md
                      border-slate-200
                      bg-slate-50/80
                      focus:bg-white
                      focus:border-emerald-600
                      focus:ring-4
                      focus:ring-emerald-100
                      transition-all
                      text-[16px]
                    "
                    id="password1"
                    type="password"
                    placeholder="Enter your password"
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </div>
              </div>

              {/* <div className="flex items center gap-2 justify-center mt-6 flex-wrap"> */}
              {/* bg-emerald-700
                    hover:bg-emerald-800 */}
              <Button
                className="
                    w-full
                    h-12
                    mt-2
                    text-[16px]
                    rounded-md
                    bg-emerald-700
                    hover:bg-emerald-800
                    text-white
                    font-semibold
                    shadow-md
                    shadow-emerald-900/20
                    transition-all
                    duration-200
                    active:scale-[0.99]
                  "
                type="submit"
                disabled={loading}
              >
                {loading ? "Signing in..." : "Sign In"}
              </Button>
              {/* </div> */}
            </form>
            )}
          </div>

          {/* Bottom Modules Section */}
          <div className="mt-8 text-center">
            {/* <p className="text-xs font-semibold uppercase tracking-wider text-white/90 drop-shadow-sm mb-4">
              Business in Motion
            </p> */}

            <div className="grid grid-cols-5 gap-2.5">
              {modules.map((item) => (
                <div
                  key={item.title}
                  className="
                  backdrop-blur-md
                  bg-slate-900/40
                  border
                  border-white/15
                  rounded-md
                  py-3
                  px-1
                  flex
                  flex-col
                  items-center
                  justify-center
                  transition-all
                  duration-200
                  hover:bg-slate-900/60
                  hover:-translate-y-0.5
                  shadow-sm
                  
                "
                >
                  <Icon icon={item.icon} className="text-2xl text-emerald-300" />
                  <span className="mt-1.5 text-[16px] font-medium text-slate-100">
                    {item.title}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
