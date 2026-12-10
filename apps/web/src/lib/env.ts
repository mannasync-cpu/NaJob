export function getClientApiUrl(): string {
  return process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
}

export function getServerApiUrl(): string {
  return process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
}

export function getAdminConsoleUrl(): string {
  return process.env.NEXT_PUBLIC_ADMIN_URL ?? "http://localhost:3001";
}
