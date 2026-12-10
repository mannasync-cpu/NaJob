import type { Permission } from "@xjobs/contracts";
import { Alert, Badge, Button, Card, CardContent, CardHeader, CardTitle } from "@xjobs/ui";
import { ShieldAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../lib/auth-context";
import { formatRoleLabel } from "../lib/format";
import { hasAnyEffectivePermission } from "../lib/rbac";

export interface RequirePermissionProps {
  anyOf: readonly Permission[];
  sectionName: string;
  children: ReactNode;
}

export function RequirePermission({ anyOf, sectionName, children }: RequirePermissionProps) {
  const { user, permissions } = useAuth();

  if (!user) return null;

  const allowed = hasAnyEffectivePermission(user.role, permissions, anyOf);

  if (!allowed) {
    return (
      <div className="mx-auto max-w-2xl py-8">
        <Card className="border-[#D52D3A]/30">
          <CardHeader>
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#FEE2E2] text-[#D52D3A]">
                <ShieldAlert aria-hidden="true" className="h-5 w-5" />
              </div>
              <div>
                <CardTitle className="text-[#D52D3A]">Access Restricted</CardTitle>
                <p className="text-xs text-[#64748B]">
                  Least-Privilege RBAC &amp; Separation of Duties Enforcement
                </p>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <Alert variant="error" title="Insufficient Permissions">
              Your active role (<Badge variant="crimson">{formatRoleLabel(user.role)}</Badge>) does
              not hold permission to access <strong>{sectionName}</strong>.
            </Alert>
            <p className="text-sm text-[#64748B]">
              Required permission(s):{" "}
              <span className="font-mono text-xs text-[#14274E]">{anyOf.join(", ")}</span>
            </p>
            <Link to="/">
              <Button variant="primary" size="sm">
                Return to Overview
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
}
