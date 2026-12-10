import {
  BRAND_CONFIG,
  BVODAC_PALETTE,
  FEATURE_FLAGS,
  SEMANTIC_COLORS,
} from "@xjobs/config";

export interface ApiBaseUrlEnv {
  VITE_API_BASE_URL?: string;
  VITE_API_URL?: string;
}

const DEFAULT_API_BASE_URL = "http://localhost:4000";

export function resolveApiBaseUrl(envOverride?: ApiBaseUrlEnv): string {
  const metaEnv = (import.meta as ImportMeta & { env?: ApiBaseUrlEnv }).env;
  const raw =
    envOverride?.VITE_API_BASE_URL?.trim() ||
    envOverride?.VITE_API_URL?.trim() ||
    metaEnv?.VITE_API_BASE_URL?.trim() ||
    metaEnv?.VITE_API_URL?.trim() ||
    DEFAULT_API_BASE_URL;

  return raw.replace(/\/+$/, "");
}

export const MOBILE_CONFIG = {
  brand: BRAND_CONFIG,
  palette: BVODAC_PALETTE,
  semantic: SEMANTIC_COLORS,
  featureFlags: FEATURE_FLAGS,
  defaultApiBaseUrl: DEFAULT_API_BASE_URL,
} as const;
