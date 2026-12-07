// lib/validations/role.schema.ts

import { z } from "zod";

export const roleSchema = z.object({
  name: z.string().trim().min(2, "Role name is required").max(100),
  description: z.string().trim().max(500).optional().default(""),
});

export const rolePermissionsSchema = z.object({
  permission_ids: z.array(z.guid()).max(5000),
});

export type RoleInput = z.infer<typeof roleSchema>;
