export function getApiBaseUrl(): string {
  const raw = import.meta.env.VITE_API_URL;
  const fallback = "http://localhost:4000";
  const value = typeof raw === "string" && raw.trim().length > 0 ? raw.trim() : fallback;
  return value.replace(/\/+$/, "");
}
