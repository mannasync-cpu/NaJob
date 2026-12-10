import type { AuthUserDto, MfaSetupResponse, Permission, Role } from "@xjobs/contracts";
import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { ApiClientError, adminApi, setAuthInvalidatedHandler } from "./api-client";
import { hasEffectivePermission, isPrivilegedRole } from "./rbac";

const ACCESS_TOKEN_STORAGE_KEY = "xjobs_admin_access_token";

export type AuthStatus =
  | "loading"
  | "unauthenticated"
  | "mfa_setup_required"
  | "mfa_verify_required"
  | "authenticated";

export interface AuthContextValue {
  status: AuthStatus;
  accessToken: string | null;
  mfaChallengeToken: string | null;
  pendingUser: AuthUserDto | null;
  user: AuthUserDto | null;
  mfaEnabled: boolean;
  mfaVerified: boolean;
  permissions: readonly Permission[];
  authNotice: string | null;
  clearAuthNotice: () => void;
  login: (email: string, password: string) => Promise<void>;
  setupMfa: () => Promise<MfaSetupResponse>;
  verifyMfa: (code: string) => Promise<void>;
  logout: () => Promise<void>;
  cancelMfaChallenge: () => Promise<void>;
  can: (permission: Permission) => boolean;
  hasRole: (role: Role) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readStoredToken(): string | null {
  try {
    return window.sessionStorage.getItem(ACCESS_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredToken(token: string | null): void {
  try {
    if (token) {
      window.sessionStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, token);
    } else {
      window.sessionStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(() =>
    readStoredToken() ? "loading" : "unauthenticated",
  );
  const [accessToken, setAccessToken] = useState<string | null>(() => readStoredToken());
  const [mfaChallengeToken, setMfaChallengeToken] = useState<string | null>(null);
  const [pendingUser, setPendingUser] = useState<AuthUserDto | null>(null);
  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [mfaEnabled, setMfaEnabled] = useState(false);
  const [mfaVerified, setMfaVerified] = useState(false);
  const [permissions, setPermissions] = useState<readonly Permission[]>([]);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const clearSessionState = useCallback((notice?: string) => {
    writeStoredToken(null);
    setAccessToken(null);
    setMfaChallengeToken(null);
    setPendingUser(null);
    setUser(null);
    setMfaEnabled(false);
    setMfaVerified(false);
    setPermissions([]);
    setStatus("unauthenticated");
    if (notice) {
      setAuthNotice(notice);
    }
  }, []);

  useEffect(() => {
    setAuthInvalidatedHandler(() => {
      clearSessionState("Your administrative session expired or requires MFA re-verification.");
    });
    return () => {
      setAuthInvalidatedHandler(null);
    };
  }, [clearSessionState]);

  const hydrateSession = useCallback(
    async (token: string) => {
      try {
        const me = await adminApi.getMe(token);
        if (!isPrivilegedRole(me.user.role) || !me.mfaVerified) {
          clearSessionState("Privileged role with verified MFA is required to access the console.");
          return;
        }
        writeStoredToken(token);
        setAccessToken(token);
        setMfaChallengeToken(null);
        setPendingUser(null);
        setUser(me.user);
        setMfaEnabled(me.mfaEnabled);
        setMfaVerified(me.mfaVerified);
        setPermissions(me.permissions);
        setStatus("authenticated");
      } catch (error) {
        if (error instanceof ApiClientError && (error.statusCode === 401 || error.statusCode === 403)) {
          clearSessionState("Session is no longer valid. Please sign in again.");
          return;
        }
        clearSessionState("Unable to verify session with the API server.");
      }
    },
    [clearSessionState],
  );

  useEffect(() => {
    const existingToken = readStoredToken();
    if (!existingToken) {
      setStatus("unauthenticated");
      return;
    }
    void hydrateSession(existingToken);
  }, [hydrateSession]);

  const login = useCallback(
    async (email: string, password: string) => {
      setAuthNotice(null);
      const res = await adminApi.login({ email: email.trim(), password });

      if (!res.mfaRequired || !isPrivilegedRole(res.user.role)) {
        clearSessionState();
        throw new Error(
          "Access denied: only privileged administrative accounts with MFA enabled can access this console.",
        );
      }

      setMfaChallengeToken(res.mfaChallengeToken);
      setPendingUser(res.user);
      setUser(null);
      setAccessToken(null);
      writeStoredToken(null);

      const needsSetup = res.mfaSetupRequired === true || !res.user.mfaEnabled;
      setStatus(needsSetup ? "mfa_setup_required" : "mfa_verify_required");
    },
    [clearSessionState],
  );

  const setupMfa = useCallback(async (): Promise<MfaSetupResponse> => {
    if (!mfaChallengeToken) {
      throw new Error("MFA challenge session is missing. Please sign in again.");
    }
    return adminApi.setupMfa(mfaChallengeToken);
  }, [mfaChallengeToken]);

  const verifyMfa = useCallback(
    async (code: string) => {
      if (!mfaChallengeToken) {
        throw new Error("MFA challenge session expired. Please sign in again.");
      }
      const res = await adminApi.verifyMfa(
        {
          code: code.trim(),
          mfaChallengeToken,
        },
        mfaChallengeToken,
      );

      if (!isPrivilegedRole(res.user.role)) {
        clearSessionState();
        throw new Error("Privileged administrative role required.");
      }

      await hydrateSession(res.accessToken);
    },
    [clearSessionState, hydrateSession, mfaChallengeToken],
  );

  const logout = useCallback(async () => {
    const activeToken = accessToken ?? mfaChallengeToken;
    if (activeToken) {
      try {
        await adminApi.logout(activeToken);
      } catch {
        // Proceed with local session teardown even if network call fails
      }
    }
    clearSessionState();
  }, [accessToken, clearSessionState, mfaChallengeToken]);

  const cancelMfaChallenge = useCallback(async () => {
    if (mfaChallengeToken) {
      try {
        await adminApi.logout(mfaChallengeToken);
      } catch {
        // Ignore network error on challenge cancellation
      }
    }
    clearSessionState();
  }, [clearSessionState, mfaChallengeToken]);

  const can = useCallback(
    (permission: Permission) => {
      if (!user) return false;
      return hasEffectivePermission(user.role, permissions, permission);
    },
    [permissions, user],
  );

  const hasRole = useCallback(
    (role: Role) => {
      return user?.role === role;
    },
    [user],
  );

  const clearAuthNotice = useCallback(() => {
    setAuthNotice(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      accessToken,
      mfaChallengeToken,
      pendingUser,
      user,
      mfaEnabled,
      mfaVerified,
      permissions,
      authNotice,
      clearAuthNotice,
      login,
      setupMfa,
      verifyMfa,
      logout,
      cancelMfaChallenge,
      can,
      hasRole,
    }),
    [
      accessToken,
      authNotice,
      can,
      cancelMfaChallenge,
      clearAuthNotice,
      hasRole,
      login,
      logout,
      mfaChallengeToken,
      mfaEnabled,
      mfaVerified,
      pendingUser,
      permissions,
      setupMfa,
      status,
      user,
      verifyMfa,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
