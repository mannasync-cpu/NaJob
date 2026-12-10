import { type AdminUserDto, ROLES, type Role, type UserStatus } from "@xjobs/contracts";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Select,
  StatusPill,
} from "@xjobs/ui";
import { RefreshCw, Search, ShieldCheck, UserCheck, UserX, Users } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { PageHeader } from "../components/PageHeader";
import { adminApi } from "../lib/api-client";
import { useAuth } from "../lib/auth-context";
import { formatDateOnly, formatRoleLabel } from "../lib/format";

export function UsersPage() {
  const { accessToken, user: currentUser, can } = useAuth();
  const canMutateStatus = can("admin:users_status");
  const canMutateRole = can("admin:users_role");

  const [users, setUsers] = useState<AdminUserDto[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [loading, setLoading] = useState(true);
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getUsers(accessToken, {
        page,
        limit: 15,
        ...(searchQuery ? { q: searchQuery } : {}),
        ...(roleFilter ? { role: roleFilter as Role } : {}),
        ...(statusFilter ? { status: statusFilter as UserStatus } : {}),
      });
      setUsers(res.items);
      setTotal(res.total);
      setTotalPages(Math.max(res.totalPages, 1));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load users.");
    } finally {
      setLoading(false);
    }
  }, [accessToken, page, roleFilter, searchQuery, statusFilter]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleSearch = (event: FormEvent) => {
    event.preventDefault();
    setPage(1);
    setSearchQuery(searchInput.trim());
  };

  const handleToggleStatus = async (target: AdminUserDto) => {
    if (!accessToken || !canMutateStatus) return;
    const nextStatus: UserStatus = target.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    setUpdatingUserId(target.id);
    setError(null);
    setNotice(null);
    try {
      const res = await adminApi.updateUser(accessToken, target.id, { status: nextStatus });
      setUsers((prev) => prev.map((u) => (u.id === target.id ? res.user : u)));
      setNotice(`${res.user.email} is now ${res.user.status}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update user status.");
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleRoleChange = async (target: AdminUserDto, nextRole: Role) => {
    if (!accessToken || !canMutateRole || target.role === nextRole) return;
    setUpdatingUserId(target.id);
    setError(null);
    setNotice(null);
    try {
      const res = await adminApi.updateUser(accessToken, target.id, { role: nextRole });
      setUsers((prev) => prev.map((u) => (u.id === target.id ? res.user : u)));
      setNotice(`${res.user.email} role updated to ${formatRoleLabel(res.user.role)}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update user role.");
    } finally {
      setUpdatingUserId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Users & Access Controls"
        description="Search accounts, verify privileged MFA enrollment status, and enforce access governance."
        actions={
          <Button variant="outline" size="sm" isLoading={loading} onClick={() => void loadUsers()}>
            <RefreshCw aria-hidden="true" className="h-4 w-4" />
            <span>Refresh</span>
          </Button>
        }
      />

      {!canMutateStatus && !canMutateRole ? (
        <Alert variant="info" title="Read-Only Users Directory" data-testid="users-readonly-banner">
          Your role permits viewing user accounts and MFA enrollment status only. Status suspension
          and role elevation controls are disabled under least-privilege RBAC.
        </Alert>
      ) : null}

      {notice ? (
        <Alert variant="success" title="User Updated" onDismiss={() => setNotice(null)}>
          {notice}
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="error" title="Error" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      ) : null}

      <Card>
        <CardContent className="pt-6">
          <form
            onSubmit={handleSearch}
            className="grid gap-3 md:grid-cols-4 md:items-end"
          >
            <Input
              label="Search Name or Email"
              placeholder="e.g. finance@bvodac.internal"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
            <Select
              label="Filter by Role"
              value={roleFilter}
              onChange={(e) => {
                setPage(1);
                setRoleFilter(e.target.value);
              }}
              options={[
                { value: "", label: "All Roles" },
                ...ROLES.map((r) => ({ value: r, label: formatRoleLabel(r) })),
              ]}
            />
            <Select
              label="Filter by Status"
              value={statusFilter}
              onChange={(e) => {
                setPage(1);
                setStatusFilter(e.target.value);
              }}
              options={[
                { value: "", label: "All Statuses" },
                { value: "ACTIVE", label: "ACTIVE" },
                { value: "SUSPENDED", label: "SUSPENDED" },
              ]}
            />
            <Button type="submit" variant="primary">
              <Search aria-hidden="true" className="h-4 w-4" />
              <span>Apply Filters</span>
            </Button>
          </form>
        </CardContent>
      </Card>

      {loading ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-[#64748B]">
            Loading user directory...
          </CardContent>
        </Card>
      ) : users.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No Matching Users"
          description="Try broadening your search query or clearing active role/status filters."
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Directory ({total} total)</CardTitle>
            <CardDescription>Showing page {page} of {totalPages}</CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-xs uppercase tracking-wide text-[#64748B]">
                  <th className="py-3 pr-4">User</th>
                  <th className="py-3 pr-4">Role</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 pr-4">MFA Status</th>
                  <th className="py-3 pr-4">Joined</th>
                  {canMutateStatus || canMutateRole ? (
                    <th className="py-3 text-right">Controls</th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {users.map((item) => {
                  const isSelf = currentUser?.id === item.id;
                  const isBusy = updatingUserId === item.id;
                  return (
                    <tr key={item.id} className="align-middle">
                      <td className="py-3 pr-4">
                        <p className="font-semibold text-[#14274E]">{item.fullName}</p>
                        <p className="text-xs text-[#64748B]">{item.email}</p>
                      </td>
                      <td className="py-3 pr-4">
                        {canMutateRole ? (
                          <select
                            aria-label={`Change role for ${item.email}`}
                            disabled={isBusy || isSelf}
                            value={item.role}
                            onChange={(e) => void handleRoleChange(item, e.target.value as Role)}
                            className="rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-2 py-1 text-xs font-medium text-[#14274E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14274E] disabled:opacity-60"
                          >
                            {ROLES.map((r) => (
                              <option key={r} value={r}>
                                {formatRoleLabel(r)}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <Badge variant="navy">{formatRoleLabel(item.role)}</Badge>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        <StatusPill status={item.status} />
                      </td>
                      <td className="py-3 pr-4">
                        <Badge variant={item.mfaEnabled ? "navy" : "warning"}>
                          <ShieldCheck aria-hidden="true" className="mr-1 h-3.5 w-3.5" />
                          {item.mfaEnabled ? "MFA Enabled" : "MFA Not Enrolled"}
                        </Badge>
                      </td>
                      <td className="py-3 pr-4 text-xs text-[#64748B]">
                        {formatDateOnly(item.createdAt)}
                      </td>
                      {canMutateStatus || canMutateRole ? (
                        <td className="py-3 text-right">
                          {canMutateStatus ? (
                            <Button
                              variant={item.status === "ACTIVE" ? "danger" : "primary"}
                              size="sm"
                              disabled={isSelf}
                              isLoading={isBusy}
                              onClick={() => void handleToggleStatus(item)}
                            >
                              {item.status === "ACTIVE" ? (
                                <>
                                  <UserX aria-hidden="true" className="h-4 w-4" />
                                  <span>Suspend</span>
                                </>
                              ) : (
                                <>
                                  <UserCheck aria-hidden="true" className="h-4 w-4" />
                                  <span>Activate</span>
                                </>
                              )}
                            </Button>
                          ) : null}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <div className="mt-4 flex items-center justify-between border-t border-[#E2E8F0] pt-4">
              <p className="text-xs text-[#64748B]">
                Page {page} of {totalPages}
              </p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
