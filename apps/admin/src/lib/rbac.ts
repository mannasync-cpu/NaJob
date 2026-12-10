import {
  ROLE_PERMISSIONS,
  hasAnyPermission,
  hasPermission,
  isPrivilegedRole,
  type Permission,
  type Role,
} from "@xjobs/contracts";

export { ROLE_PERMISSIONS, hasAnyPermission, hasPermission, isPrivilegedRole };
export type { Permission, Role };

export type AdminNavId =
  | "overview"
  | "employers"
  | "jobs"
  | "community"
  | "career-orders"
  | "content"
  | "users"
  | "enquiries"
  | "finance"
  | "analytics";

export interface AdminNavItem {
  readonly id: AdminNavId;
  readonly path: string;
  readonly label: string;
  readonly section: "Core" | "Approvals & Moderation" | "Operations & Content" | "Finance & Executive";
  readonly requiredPermissions: readonly Permission[];
  readonly description: string;
}

export const ADMIN_NAV_ITEMS: readonly AdminNavItem[] = [
  {
    id: "overview",
    path: "/",
    label: "Overview & Health",
    section: "Core",
    requiredPermissions: ["admin:console_access"],
    description: "Role posture, MFA status, API health, and diagnostics.",
  },
  {
    id: "employers",
    path: "/employers",
    label: "Employer KYB Queue",
    section: "Approvals & Moderation",
    requiredPermissions: ["admin:employers_verify"],
    description: "Review CAC/TIN filings and verify or reject employers.",
  },
  {
    id: "jobs",
    path: "/jobs",
    label: "Job Approvals",
    section: "Approvals & Moderation",
    requiredPermissions: ["admin:jobs_moderate"],
    description: "Approve, reject, or archive pending employer job postings.",
  },
  {
    id: "community",
    path: "/community",
    label: "Community Moderation",
    section: "Approvals & Moderation",
    requiredPermissions: ["admin:community_moderate"],
    description: "Moderate community posts and restore flagged/hidden items.",
  },
  {
    id: "career-orders",
    path: "/career-orders",
    label: "Career Services Orders",
    section: "Operations & Content",
    requiredPermissions: ["admin:career_orders_read"],
    description: "Track career service orders, CV attachments, and deliverables.",
  },
  {
    id: "enquiries",
    path: "/enquiries",
    label: "Support & Enquiries",
    section: "Operations & Content",
    requiredPermissions: ["admin:enquiries_read"],
    description: "Triage contact, Academy, HR, Partnerships, and bulk recruitment requests.",
  },
  {
    id: "content",
    path: "/content",
    label: "Public Content",
    section: "Operations & Content",
    requiredPermissions: ["admin:content_write"],
    description: "Manage pricing tiers, FAQs, About & Company Profile, and Terms summary.",
  },
  {
    id: "users",
    path: "/users",
    label: "Users & Access",
    section: "Operations & Content",
    requiredPermissions: ["admin:users_read"],
    description: "Search directory, inspect MFA posture, and manage user status or roles.",
  },
  {
    id: "finance",
    path: "/finance",
    label: "Payments & Refunds",
    section: "Finance & Executive",
    requiredPermissions: ["finance:payments_read"],
    description: "Reconcile transactions, inspect invoices, and issue refunds.",
  },
  {
    id: "analytics",
    path: "/analytics",
    label: "Owner Analytics",
    section: "Finance & Executive",
    requiredPermissions: ["analytics:owner_read"],
    description: "Executive KPIs, conversion funnel, and multi-currency revenue.",
  },
] as const;

export function hasEffectivePermission(
  role: Role,
  grantedPermissions: readonly Permission[] | undefined,
  required: Permission,
): boolean {
  if (!hasPermission(role, required)) {
    return false;
  }
  if (grantedPermissions && grantedPermissions.length > 0) {
    return grantedPermissions.includes(required);
  }
  return true;
}

export function hasAnyEffectivePermission(
  role: Role,
  grantedPermissions: readonly Permission[] | undefined,
  requiredList: readonly Permission[],
): boolean {
  return requiredList.some((perm) => hasEffectivePermission(role, grantedPermissions, perm));
}

export function getPermittedNavItems(
  role: Role,
  grantedPermissions?: readonly Permission[],
): AdminNavItem[] {
  return ADMIN_NAV_ITEMS.filter((item) =>
    hasAnyEffectivePermission(role, grantedPermissions, item.requiredPermissions),
  );
}
