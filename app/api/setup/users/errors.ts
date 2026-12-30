// app/api/setup/users/errors.ts

import { NextResponse } from "next/server";

import type { UserWriteResult } from "@/lib/services/auth/user.service";

type FailedReason = Extract<UserWriteResult, { ok: false }>["reason"];

const USER_ERRORS: Record<FailedReason, { error: string; status: number }> = {
  not_found: { error: "User not found", status: 404 },
  email_taken: { error: "This email is already used by another login", status: 409 },
  employee_not_found: { error: "Employee not found", status: 404 },
  employee_taken: { error: "This employee already has a login", status: 409 },
  self_disable: { error: "You cannot turn off your own sign-in", status: 409 },
  last_admin: {
    error: "This is the last company admin. Make someone else a company admin first.",
    status: 409,
  },
  admin_only: { error: "Only a company admin can change company admin access", status: 403 },
  wrong_password: { error: "Your current password is not correct", status: 400 },
  password_policy: { error: "The password does not meet the company's password rules", status: 400 },
  same_password: { error: "Choose a password different from the current one", status: 400 },
};

/** `message` (a password-rule explanation) replaces the standard text when given. */
export function userErrorResponse(reason: FailedReason, message?: string) {
  const { error, status } = USER_ERRORS[reason];

  return NextResponse.json({ error: message || error }, { status });
}
