import type { AuthUserDto, LoginRequest, RegisterRequest } from "@xjobs/contracts";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { ApiError, apiClient } from "../lib/api-client";
import {
  clearAuthSession,
  clearUserScopedData,
  getAuthSession,
  setAuthSession,
} from "../lib/storage";

export type LoginOutcome =
  | { kind: "AUTHENTICATED"; user: AuthUserDto }
  | { kind: "PRIVILEGED_MFA_REQUIRED"; user: AuthUserDto; mfaSetupRequired?: boolean };

export interface AuthContextValue {
  user: AuthUserDto | null;
  accessToken: string | null;
  isHydrating: boolean;
  login: (payload: LoginRequest) => Promise<LoginOutcome>;
  register: (payload: RegisterRequest) => Promise<AuthUserDto>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
  eraseLocalSession: (userId?: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const initialSession = getAuthSession();
  const [user, setUser] = useState<AuthUserDto | null>(initialSession?.user ?? null);
  const [accessToken, setAccessToken] = useState<string | null>(
    initialSession?.accessToken ?? null,
  );
  const [isHydrating, setIsHydrating] = useState<boolean>(Boolean(initialSession?.accessToken));

  const refreshMe = useCallback(async () => {
    const existing = getAuthSession();
    if (!existing) {
      setUser(null);
      setAccessToken(null);
      setIsHydrating(false);
      return;
    }
    try {
      const me = await apiClient.getMe();
      setUser((prev) =>
        prev &&
        prev.id === me.user.id &&
        prev.role === me.user.role &&
        prev.fullName === me.user.fullName &&
        prev.status === me.user.status
          ? prev
          : me.user,
      );
      setAccessToken(existing.accessToken);
      setAuthSession({ accessToken: existing.accessToken, user: me.user });
    } catch (err) {
      if (err instanceof ApiError && (err.statusCode === 401 || err.statusCode === 403)) {
        clearAuthSession();
        setUser(null);
        setAccessToken(null);
      }
      // On network errors keep cached session for offline resilience
    } finally {
      setIsHydrating(false);
    }
  }, []);

  useEffect(() => {
    void refreshMe();
  }, [refreshMe]);

  const login = useCallback(async (payload: LoginRequest): Promise<LoginOutcome> => {
    const res = await apiClient.login(payload);
    if (res.mfaRequired) {
      return {
        kind: "PRIVILEGED_MFA_REQUIRED",
        user: res.user,
        mfaSetupRequired: res.mfaSetupRequired,
      };
    }
    setAuthSession({ accessToken: res.accessToken, user: res.user });
    setAccessToken(res.accessToken);
    setUser(res.user);
    return { kind: "AUTHENTICATED", user: res.user };
  }, []);

  const register = useCallback(async (payload: RegisterRequest): Promise<AuthUserDto> => {
    const res = await apiClient.register(payload);
    setAuthSession({ accessToken: res.accessToken, user: res.user });
    setAccessToken(res.accessToken);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      if (getAuthSession()?.accessToken) {
        await apiClient.logout();
      }
    } catch {
      // Clear local session even if server unreachable
    } finally {
      clearAuthSession();
      setAccessToken(null);
      setUser(null);
    }
  }, []);

  const eraseLocalSession = useCallback((userId?: string) => {
    clearUserScopedData(userId);
    setAccessToken(null);
    setUser(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      accessToken,
      isHydrating,
      login,
      register,
      logout,
      refreshMe,
      eraseLocalSession,
    }),
    [user, accessToken, isHydrating, login, register, logout, refreshMe, eraseLocalSession],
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
