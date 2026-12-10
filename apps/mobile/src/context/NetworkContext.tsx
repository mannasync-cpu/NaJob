import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

export interface NetworkContextValue {
  isOnline: boolean;
  isOfflineFallback: boolean;
  lastCachedAt: string | null;
  retryTick: number;
  markOnlineSync: () => void;
  markOfflineFallback: (cachedAt?: string | null) => void;
  triggerRetry: () => void;
}

const NetworkContext = createContext<NetworkContextValue | null>(null);

export function NetworkProvider({ children }: { children: ReactNode }) {
  const [navigatorOnline, setNavigatorOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [networkErrorActive, setNetworkErrorActive] = useState(false);
  const [lastCachedAt, setLastCachedAt] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    const handleOnline = () => {
      setNavigatorOnline(true);
      setNetworkErrorActive(false);
    };
    const handleOffline = () => {
      setNavigatorOnline(false);
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  const markOnlineSync = useCallback(() => {
    setNetworkErrorActive(false);
    setLastCachedAt(null);
  }, []);

  const markOfflineFallback = useCallback((cachedAt?: string | null) => {
    setNetworkErrorActive(true);
    if (cachedAt !== undefined) {
      setLastCachedAt(cachedAt);
    }
  }, []);

  const triggerRetry = useCallback(() => {
    setNetworkErrorActive(false);
    setRetryTick((prev) => prev + 1);
  }, []);

  const value = useMemo<NetworkContextValue>(
    () => ({
      isOnline: navigatorOnline && !networkErrorActive,
      isOfflineFallback: !navigatorOnline || networkErrorActive,
      lastCachedAt,
      retryTick,
      markOnlineSync,
      markOfflineFallback,
      triggerRetry,
    }),
    [
      navigatorOnline,
      networkErrorActive,
      lastCachedAt,
      retryTick,
      markOnlineSync,
      markOfflineFallback,
      triggerRetry,
    ],
  );

  return <NetworkContext.Provider value={value}>{children}</NetworkContext.Provider>;
}

export function useNetwork(): NetworkContextValue {
  const ctx = useContext(NetworkContext);
  if (!ctx) {
    throw new Error("useNetwork must be used inside NetworkProvider");
  }
  return ctx;
}
