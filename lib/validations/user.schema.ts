// lib/validations/user.schema.ts

import { z } from "zod";

const baseUser = {
  name: z.string().trim().min(2, "Name is required").max(100),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address")),
  employee_id: z.guid().nullable().default(null),
  role_ids: z.array(z.guid()).max(100).default([]),
};

export const createUserSchema = z.object({
  ...baseUser,
  password: z.string().min(8, "Password must be at least 8 characters").max(100),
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

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
