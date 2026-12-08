// lib/validations/user.schema.ts

import { z } from "zod";

const password = z.string().min(8, "Password must be at least 8 characters").max(100);

const baseUser = {
  name: z.string().trim().min(2, "Name is required").max(100),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address")),
  employee_id: z.guid().nullable().default(null),
  role_ids: z.array(z.guid()).max(100).default([]),
  /** Full access to everything. Only a company admin can change it. */
  is_company_admin: z.boolean().optional(),
  /** A password set by someone else is temporary: change at next sign-in. */
  must_change_password: z.boolean().default(true),
};

export const createUserSchema = z.object({
  ...baseUser,
  password,
});

export const updateUserSchema = z.object({
  ...baseUser,
  password: z
    .string()
    .max(100)
    .default("")
    .refine((v) => v === "" || v.length >= 8, "Password must be at least 8 characters"),
  status: z.enum(["active", "inactive"]),
});

/** Admin / HR sets a new password for someone. */
export const resetPasswordSchema = z.object({
  password,
  must_change_password: z.boolean().default(true),
});

/** Block or allow sign-in. */
export const userStatusSchema = z.object({
  status: z.enum(["active", "inactive"]),
});

/** A person changes their own password. */
export const changeOwnPasswordSchema = z
  .object({
    current_password: z.string().min(1, "Enter your current password").max(100),
    new_password: password,
  })
  .refine((v) => v.current_password !== v.new_password, {
    message: "The new password must be different from the current one",
    path: ["new_password"],
  });

/** Login details sent with a new employee. */
export const employeeLoginSchema = z.object({
  enable_login: z.boolean().default(false),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid login email")),
  password,
  role_ids: z.array(z.guid()).max(100).default([]),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type EmployeeLoginInput = z.infer<typeof employeeLoginSchema>;
