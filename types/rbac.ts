// types/rbac.ts

export const PERMISSION_ACTIONS = [
  "view",
  "create",
  "edit",
  "delete",
  "approve",
  "convert",
  "dispatch",
  "receive",
  "post",
  "export",
] as const;

export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

export const PERMISSION_SCOPES = ["own", "department", "company"] as const;

export type PermissionScope = (typeof PERMISSION_SCOPES)[number];

export type PermissionCode = `${string}.${PermissionAction}`;

export interface RbacModule {
  name: string;
  display_name: string;
  parent_module: string | null;
}

export interface RbacPermission {
  id: string;
  module: string;
  action: PermissionAction;
  code: string;
  display_name: string;
}

export interface RbacCatalog {
  modules: RbacModule[];
  permissions: RbacPermission[];
}

export interface RbacRole {
  id: string;
  code: string;
  name: string;
  description: string | null;
  is_system: boolean;
  status: boolean;
  user_count: number;
  permission_count: number;
}

export interface UserAccess {
  userId: string;
  companyId: string;
  isAdmin: boolean;
  permissions: Map<string, PermissionScope>;
}

export interface RbacUserRole {
  id: string;
  name: string;
}

export interface RbacUser {
  id: string;
  name: string | null;
  email: string;
  status: string;
  /** Full access, from any source (platform admin, flag, system role). */
  is_admin: boolean;
  /** The "Company admin" switch (users.role). */
  admin_flag?: boolean;
  employee_id: string | null;
  employee_code?: string | null;
  employee_name: string | null;
  must_change_password?: boolean;
  last_login_at?: string | null;
  /** Two-factor authentication is on. */
  mfa_enabled?: boolean;
  /** Locked by failed sign-ins (company Password Settings). */
  is_locked?: boolean;
  roles: RbacUserRole[];
}

export interface EmployeeOption {
  id: string;
  name: string;
  employee_code: string | null;
  email?: string | null;
  status?: string | null;
  user_id: string | null;
}
