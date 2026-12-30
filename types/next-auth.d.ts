// types/next-auth.d.ts

import NextAuth, { DefaultSession, DefaultUser } from "next-auth";
import { JWT as NextAuthJWT } from "next-auth/jwt";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: string;
      roles: string[];
      permissions: string[];
      company_id?: string | null;
      company_slug?: string | null;
      is_platform_admin: boolean;
      must_change_password?: boolean;
      employee_id?: string | null;
      employee_code?: string | null;
      employee_name?: string | null;
      base_currency_id: string | null;
      base_currency_code: string | null;
      base_currency_symbol: string | null;
      /** When the password expires (company Password Settings); null = never. */
      password_expires_at?: string | null;
      /** Reminders start this many days before. */
      password_reminder_days?: number | null;
      /** The session was signed out (password changed elsewhere, login blocked, company suspended). */
      signed_out?: boolean;
      /** Signed in with a second factor. */
      mfa?: boolean;
      /** The company requires two-factor and this login hasn't set it up: only My Profile opens. */
      mfa_setup_required?: boolean;
    } & DefaultSession["user"];
  }

  interface User extends DefaultUser {
    id: string;
    role: string;
    roles: string[];
    permissions: string[];
    company_id?: string | null;
    company_slug?: string | null;
    is_platform_admin: boolean;
    must_change_password?: boolean;
    employee_id?: string | null;
    employee_code?: string | null;
    employee_name?: string | null;
    base_currency_id: string | null;
    base_currency_code: string | null;
    base_currency_symbol: string | null;
    token_version?: number;
    session_id?: string;
    password_expires_at?: string | null;
    password_reminder_days?: number | null;
    mfa?: boolean;
    mfa_setup_required?: boolean;
  }
}

declare module "next-auth/jwt" {
  interface JWT extends NextAuthJWT {
    id: string;
    role: string;
    roles: string[];
    permissions: string[];
    company_id?: string | null;
    company_slug?: string | null;
    is_platform_admin: boolean;
    must_change_password?: boolean;
    employee_id?: string | null;
    employee_code?: string | null;
    employee_name?: string | null;
    base_currency_id: string | null;
    base_currency_code: string | null;
    base_currency_symbol: string | null;
    /** users.token_version at sign-in */
    tv?: number;
    /** this session's random id */
    sid?: string;
    mfa?: boolean;
    mfa_setup_required?: boolean;
    /** set when the session was signed out; the token then carries nothing else */
    revoked?: boolean;
    password_expires_at?: string | null;
    password_reminder_days?: number | null;
  }
}
