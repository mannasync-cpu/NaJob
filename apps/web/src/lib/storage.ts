import type { CvFileDto, EnquiryBookingDto } from "@xjobs/contracts";

const TOKEN_STORAGE_KEY = "xjobs_access_token";
const CV_CACHE_PREFIX = "xjobs_cv_cache:";
const BULK_CACHE_PREFIX = "xjobs_bulk_cache:";

export interface CachedBulkBooking {
  id: string;
  subject: string;
  status: string;
  createdAt: string;
}

function getStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function getStoredAccessToken(): string | null {
  return getStorage()?.getItem(TOKEN_STORAGE_KEY) ?? null;
}

export function setStoredAccessToken(token: string): void {
  getStorage()?.setItem(TOKEN_STORAGE_KEY, token);
}

export function clearStoredAccessToken(): void {
  getStorage()?.removeItem(TOKEN_STORAGE_KEY);
}

export function getCachedCvs(userId: string): CvFileDto[] {
  const raw = getStorage()?.getItem(`${CV_CACHE_PREFIX}${userId}`);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as CvFileDto[]) : [];
  } catch {
    return [];
  }
}

export function saveCachedCv(userId: string, cv: CvFileDto): CvFileDto[] {
  const existing = getCachedCvs(userId).filter((item) => item.id !== cv.id);
  const next = [cv, ...existing].slice(0, 15);
  getStorage()?.setItem(`${CV_CACHE_PREFIX}${userId}`, JSON.stringify(next));
  return next;
}

export function clearUserCaches(userId: string): void {
  const storage = getStorage();
  if (!storage) return;
  storage.removeItem(`${CV_CACHE_PREFIX}${userId}`);
  storage.removeItem(`${BULK_CACHE_PREFIX}${userId}`);
}

export function getCachedBulkBookings(userId: string): CachedBulkBooking[] {
  const raw = getStorage()?.getItem(`${BULK_CACHE_PREFIX}${userId}`);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as CachedBulkBooking[]) : [];
  } catch {
    return [];
  }
}

export function saveCachedBulkBooking(
  userId: string,
  booking: EnquiryBookingDto,
): CachedBulkBooking[] {
  const summary: CachedBulkBooking = {
    id: booking.id,
    subject: booking.subject ?? "Bulk / Project Recruitment Request",
    status: booking.status,
    createdAt: booking.createdAt,
  };
  const existing = getCachedBulkBookings(userId).filter((item) => item.id !== summary.id);
  const next = [summary, ...existing].slice(0, 20);
  getStorage()?.setItem(`${BULK_CACHE_PREFIX}${userId}`, JSON.stringify(next));
  return next;
}
