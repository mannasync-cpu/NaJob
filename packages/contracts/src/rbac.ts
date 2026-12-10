import { z } from "zod";

export const ROLES = [
  "CANDIDATE",
  "EMPLOYER",
  "MODERATOR",
  "SUPPORT",
  "FINANCE_ADMIN",
  "DEVELOPER_OPS",
  "SUPER_ADMIN",
] as const;

export const RoleSchema = z.enum(ROLES);
export type Role = z.infer<typeof RoleSchema>;

export const PRIVILEGED_MFA_ROLES = [
  "MODERATOR",
  "SUPPORT",
  "FINANCE_ADMIN",
  "DEVELOPER_OPS",
  "SUPER_ADMIN",
] as const satisfies readonly Role[];

export const FINANCE_READ_ROLES = [
  "FINANCE_ADMIN",
  "SUPER_ADMIN",
] as const satisfies readonly Role[];

export const FINANCE_MUTATION_ROLES = [
  "FINANCE_ADMIN",
  "SUPER_ADMIN",
] as const satisfies readonly Role[];

export const SYSTEM_OPS_ROLES = [
  "DEVELOPER_OPS",
  "SUPER_ADMIN",
] as const satisfies readonly Role[];

export const PERMISSIONS = [
  "jobs:read",
  "jobs:apply",
  "candidate:manage_own",
  "career_orders:manage_own",
  "talent_network:manage_own",
  "community:post",
  "employer:manage_own",
  "employer:post_jobs",
  "admin:console_access",
  "admin:employers_verify",
  "admin:jobs_moderate",
  "admin:community_moderate",
  "admin:content_write",
  "admin:career_orders_read",
  "admin:career_orders_write",
  "admin:enquiries_read",
  "admin:enquiries_write",
  "admin:users_read",
  "admin:users_status",
  "admin:users_role",
  "finance:payments_read",
  "finance:refund_create",
  "finance:reconcile",
  "system:ops_read",
  "system:ops_config",
  "analytics:owner_read",
] as const;

export const PermissionSchema = z.enum(PERMISSIONS);
export type Permission = z.infer<typeof PermissionSchema>;

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  CANDIDATE: [
    "jobs:read",
    "jobs:apply",
    "candidate:manage_own",
    "career_orders:manage_own",
    "talent_network:manage_own",
    "community:post",
  ],
  EMPLOYER: [
    "jobs:read",
    "career_orders:manage_own",
    "community:post",
    "employer:manage_own",
    "employer:post_jobs",
  ],
  MODERATOR: [
    "jobs:read",
    "community:post",
    "admin:console_access",
    "admin:employers_verify",
    "admin:jobs_moderate",
    "admin:community_moderate",
    "admin:content_write",
    "admin:users_read",
    "admin:users_status",
  ],
  SUPPORT: [
    "jobs:read",
    "community:post",
    "admin:console_access",
    "admin:career_orders_read",
    "admin:career_orders_write",
    "admin:enquiries_read",
    "admin:enquiries_write",
    "admin:users_read",
    "admin:users_status",
  ],
  FINANCE_ADMIN: [
    "jobs:read",
    "admin:console_access",
    "admin:career_orders_read",
    "finance:payments_read",
    "finance:refund_create",
    "finance:reconcile",
  ],
  DEVELOPER_OPS: [
    "jobs:read",
    "admin:console_access",
    "admin:users_read",
    "system:ops_read",
    "system:ops_config",
  ],
  SUPER_ADMIN: [...PERMISSIONS],
};

export function isPrivilegedRole(role: Role): boolean {
  return (PRIVILEGED_MFA_ROLES as readonly string[]).includes(role);
}

export function requiresMfa(role: Role): boolean {
  return isPrivilegedRole(role);
}

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function hasAnyPermission(role: Role, permissions: readonly Permission[]): boolean {
  return permissions.some((permission) => hasPermission(role, permission));
}

export function canReadFinance(role: Role): boolean {
  return hasPermission(role, "finance:payments_read");
}

export function canMutateFinance(role: Role): boolean {
  return hasPermission(role, "finance:refund_create");
}

export function canMutateSystemOps(role: Role): boolean {
  return hasPermission(role, "system:ops_config");
}

export function canAccessOwnerAnalytics(role: Role): boolean {
  return hasPermission(role, "analytics:owner_read");
}
