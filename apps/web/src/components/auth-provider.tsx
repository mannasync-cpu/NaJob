"use client";

import type {
  AuthMeResponse,
  AuthUserDto,
  CvFileDto,
  EnquiryBookingDto,
  Permission,
} from "@xjobs/contracts";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { apiRequest, setUnauthorizedHandler } from "@/lib/api-client";
import {
  clearStoredAccessToken,
  clearUserCaches,
  getCachedBulkBookings,
  getCachedCvs,
  getStoredAccessToken,
  saveCachedBulkBooking,
  saveCachedCv,
  setStoredAccessToken,
  type CachedBulkBooking,
} from "@/lib/storage";

interface AuthContextValue {
  user: AuthUserDto | null;
  token: string | null;
  permissions: Permission[];
  isLoading: boolean;
  isAuthenticated: boolean;
  cachedCvs: CvFileDto[];
  cachedBulkBookings: CachedBulkBooking[];
  setSession: (token: string, user: AuthUserDto) => void;
  refreshSession: () => Promise<void>;
  logout: () => Promise<void>;
  clearLocalSession: (wipeCaches?: boolean) => void;
  rememberCv: (cv: CvFileDto) => void;
  rememberBulkBooking: (booking: EnquiryBookingDto) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [cachedCvs, setCachedCvs] = useState<CvFileDto[]>([]);
  const [cachedBulkBookings, setCachedBulkBookings] = useState<CachedBulkBooking[]>([]);

  const hydrateUserCaches = useCallback((userId: string) => {
    setCachedCvs(getCachedCvs(userId));
    setCachedBulkBookings(getCachedBulkBookings(userId));
  }, []);

  const clearLocalSession = useCallback(
    (wipeCaches = false) => {
      if (wipeCaches && user?.id) {
        clearUserCaches(user.id);
      }
      clearStoredAccessToken();
      setToken(null);
      setUser(null);
      setPermissions([]);
      setCachedCvs([]);
      setCachedBulkBookings([]);
    },
    [user?.id],
  );

  const refreshSession = useCallback(async () => {
    const stored = getStoredAccessToken();
    if (!stored) {
      setToken(null);
      setUser(null);
      setPermissions([]);
      setIsLoading(false);
      return;
    }

    try {
      const me = await apiRequest<AuthMeResponse>("/api/v1/auth/me", {
        token: stored,
      });
      setToken(stored);
      setUser(me.user);
      setPermissions(me.permissions);
      hydrateUserCaches(me.user.id);
    } catch {
      clearStoredAccessToken();
      setToken(null);
      setUser(null);
      setPermissions([]);
    } finally {
      setIsLoading(false);
    }
  }, [hydrateUserCaches]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearLocalSession(false);
    });
    return () => {
      setUnauthorizedHandler(null);
    };
  }, [clearLocalSession]);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const setSession = useCallback(
    (newToken: string, newUser: AuthUserDto) => {
      setStoredAccessToken(newToken);
      setToken(newToken);
      setUser(newUser);
      setIsLoading(false);
      hydrateUserCaches(newUser.id);
      void apiRequest<AuthMeResponse>("/api/v1/auth/me", { token: newToken })
        .then((me) => {
          setUser(me.user);
          setPermissions(me.permissions);
        })
        .catch(() => {
          // keep initial login user if immediate /me call fails transiently
        });
    },
    [hydrateUserCaches],
  );

  const logout = useCallback(async () => {
    const activeToken = token ?? getStoredAccessToken();
    if (activeToken) {
      try {
        await apiRequest("/api/v1/auth/logout", {
          method: "POST",
          token: activeToken,
          body: {},
        });
      } catch {
        // Always clear client session even if token is already expired/revoked
      }
    }
    clearLocalSession(false);
  }, [clearLocalSession, token]);

  const rememberCv = useCallback(
    (cv: CvFileDto) => {
      if (!user?.id) return;
      setCachedCvs(saveCachedCv(user.id, cv));
    },
    [user?.id],
  );

  const rememberBulkBooking = useCallback(
    (booking: EnquiryBookingDto) => {
      if (!user?.id) return;
      setCachedBulkBookings(saveCachedBulkBooking(user.id, booking));
    },
    [user?.id],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      token,
      permissions,
      isLoading,
      isAuthenticated: Boolean(token && user),
      cachedCvs,
      cachedBulkBookings,
      setSession,
      refreshSession,
      logout,
      clearLocalSession,
      rememberCv,
      rememberBulkBooking,
    }),
    [
      user,
      token,
      permissions,
      isLoading,
      cachedCvs,
      cachedBulkBookings,
      setSession,
      refreshSession,
      logout,
      clearLocalSession,
      rememberCv,
      rememberBulkBooking,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return ctx;
}
