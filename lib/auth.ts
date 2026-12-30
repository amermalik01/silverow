// lib/auth.ts
//
// NextAuth (credentials, JWT sessions). Besides the user details, the token carries:
//   tv   the login's token_version at sign-in, sid  a random id of this session.
// Every time the token is read (each API call, page load), the JWT callback checks the login is
// still active, its company not suspended, and tv still current (SessionStateService, cached 30s):
// a password reset, a block or a password change elsewhere signs this session out.
//
// Two-factor sign-in: email + password first; for a login with 2FA on, authorize() answers
// "MFA_REQUIRED:<ticket>" and the login page sends { ticket, code } as a second sign-in.

import { AuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { AuthError, AuthService } from "@/lib/services/auth/auth.service";
import { MfaService } from "@/lib/services/auth/mfa.service";
import { SessionStateService } from "@/lib/services/auth/session-state.service";
import { UserService } from "@/lib/services/auth/user.service";

export const authOptions: AuthOptions = {
  session: {
    strategy: "jwt",

    maxAge: 60 * 60 * 2, // 2 hours
  },

  providers: [
    CredentialsProvider({
      name: "Credentials",

      credentials: {
        email: {
          label: "Email",
          type: "text",
        },

        password: {
          label: "Password",
          type: "password",
        },

        // Second step of a two-factor sign-in
        ticket: { label: "Ticket", type: "text" },
        code: { label: "Code", type: "text" },
      },

      async authorize(credentials, req) {
        try {
          if (credentials?.ticket) {
            const outcome = await MfaService.redeemTicket(credentials.ticket, credentials.code ?? "");
            if (outcome === "EXPIRED") throw new AuthError("MFA_EXPIRED");
            if (!outcome) throw new Error("MFA_INVALID");
            return await AuthService.completeMfa(outcome);
          }

          if (!credentials?.email || !credentials?.password) {
            return null;
          }

          const result = await AuthService.validateUser(credentials.email, credentials.password, req?.headers ?? null);

          if (result && "mfa_user_id" in result) {
            const ticket = await MfaService.createTicket(result.mfa_user_id);
            throw new Error(`MFA_REQUIRED:${ticket}`);
          }

          return result ?? null;
        } catch (err) {
          if (err instanceof Error && (err.message === "MFA_INVALID" || err.message.startsWith("MFA_REQUIRED:"))) throw err;
          // Locked, rate-limited, expired, suspended: the login page explains the code
          if (err instanceof AuthError) throw new Error(err.code);

          console.error("AUTH AUTHORIZE ERROR:", err);

          return null;
        }
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user, trigger }) {
      if (user) {
        token.sub = user.id;
        token.id = user.id;
        token.role = user.role;
        token.roles = user.roles || [];
        token.permissions = user.permissions || [];
        token.company_id = user.company_id ?? null;
        token.company_slug = user.company_slug ?? null;
        token.is_platform_admin = user.is_platform_admin;
        token.must_change_password = Boolean(user.must_change_password);
        token.employee_id = user.employee_id ?? null;
        token.employee_code = user.employee_code ?? null;
        token.employee_name = user.employee_name ?? null;

        // Persist currency attributes into JWT token storage
        token.base_currency_id = user.base_currency_id ?? null;
        token.base_currency_code = user.base_currency_code ?? null;
        token.base_currency_symbol = user.base_currency_symbol ?? null;

        token.tv = user.token_version ?? 0;
        token.sid = user.session_id;
        token.password_expires_at = user.password_expires_at ?? null;
        token.password_reminder_days = user.password_reminder_days ?? null;
        token.mfa = Boolean(user.mfa);
        token.mfa_setup_required = Boolean(user.mfa_setup_required);
        return token;
      }

      if (token.revoked || !token.sub) return token;

      // Still valid? (inactive login, suspended company, signed out everywhere)
      try {
        const state = await SessionStateService.get(token.sub);
        const kept = state.keepSessionId !== null && state.keepSessionId === token.sid;
        if (!state.active || (Number(token.tv ?? 0) < state.tokenVersion && !kept)) {
          return { revoked: true } as unknown as typeof token;
        }
        if (kept && Number(token.tv ?? 0) < state.tokenVersion) token.tv = state.tokenVersion;
      } catch (err) {
        console.error("AUTH SESSION CHECK ERROR:", err);
      }

      // After "change password" the page calls session update(): re-read the
      // flag from the database (never trust the client's value).
      if (trigger === "update") {
        token.must_change_password = await UserService.mustChangePassword(token.sub);
        if (!token.must_change_password) token.password_expires_at = await UserService.passwordExpiresAt(token.sub);
        if (token.mfa_setup_required) {
          token.mfa_setup_required = (await MfaService.requirement(token.sub).catch(() => ({ enforcedNow: false }))).enforcedNow;
        }
      }

      return token;
    },

    async session({ session, token }) {
      // A signed-out (revoked) token carries no user: every API answers 401, pages go to sign-in
      if (token.revoked || !token.sub) {
        return {
          expires: session.expires,
          user: {
            id: "",
            role: "",
            roles: [],
            permissions: [],
            company_id: null,
            company_slug: null,
            is_platform_admin: false,
            base_currency_id: null,
            base_currency_code: null,
            base_currency_symbol: null,
            signed_out: true,
          },
        } as unknown as typeof session;
      }
      if (session.user) {
        session.user.id = token.sub as string;
        session.user.role = token.role as string;
        session.user.roles = (token.roles as string[]) || [];
        session.user.permissions = (token.permissions as string[]) || [];
        session.user.company_id =
          (token.company_id as string | null | undefined) ?? null;
        session.user.company_slug =
          (token.company_slug as string | null | undefined) ?? null;
        session.user.is_platform_admin = token.is_platform_admin as boolean;
        session.user.must_change_password = Boolean(token.must_change_password);
        session.user.employee_id =
          (token.employee_id as string | null | undefined) ?? null;
        session.user.employee_code =
          (token.employee_code as string | null | undefined) ?? null;
        session.user.employee_name =
          (token.employee_name as string | null | undefined) ?? null;

        // Expose currency primitives directly to server components and Client hooks
        session.user.base_currency_id = token.base_currency_id as string | null;
        session.user.base_currency_code = token.base_currency_code as
          | string
          | null;
        session.user.base_currency_symbol = token.base_currency_symbol as
          | string
          | null;

        session.user.password_expires_at = (token.password_expires_at as string | null | undefined) ?? null;
        session.user.password_reminder_days = (token.password_reminder_days as number | null | undefined) ?? null;
        session.user.mfa = Boolean(token.mfa);
        session.user.mfa_setup_required = Boolean(token.mfa_setup_required);
      }
      return session;
    },

    async signIn() {
      return true;
    },

    // Only this site's own pages after sign-in (relative paths or the same origin)
    async redirect({ url, baseUrl }) {
      if (url.startsWith("/") && !url.startsWith("//")) return `${baseUrl}${url}`;
      try {
        return new URL(url).origin === new URL(baseUrl).origin ? url : baseUrl;
      } catch {
        return baseUrl;
      }
    },
  },

  pages: {
    signIn: "/login",
  },

  secret: process.env.NEXTAUTH_SECRET,
};
