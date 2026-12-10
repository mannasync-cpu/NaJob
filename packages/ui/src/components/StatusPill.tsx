import type { HTMLAttributes } from "react";
import { cn } from "../lib/cn.js";

export type StatusTone = "positive" | "warning" | "danger" | "neutral";

export interface StatusPillProps extends HTMLAttributes<HTMLSpanElement> {
  status: string;
  label?: string;
}

const POSITIVE_STATUSES = new Set([
  "APPROVED",
  "VERIFIED",
  "PAID",
  "ACTIVE",
  "HIRED",
  "COMPLETED",
  "DELIVERED",
  "PUBLISHED",
  "ISSUED",
  "OFFERED",
  "SHORTLISTED",
  "SENT",
]);

const WARNING_STATUSES = new Set([
  "PENDING",
  "PENDING_APPROVAL",
  "IN_REVIEW",
  "IN_PROGRESS",
  "PROCESSING",
  "SUBMITTED",
  "SCHEDULED",
  "INITIALIZED",
  "NEW",
  "INTERVIEW",
  "FLAGGED",
  "QUEUED",
]);

const DANGER_STATUSES = new Set([
  "REJECTED",
  "FAILED",
  "SUSPENDED",
  "CANCELLED",
  "REFUNDED",
  "HIDDEN",
  "UNPAID",
]);

export function resolveStatusTone(status: string): StatusTone {
  const normalized = status.trim().toUpperCase();
  if (POSITIVE_STATUSES.has(normalized)) return "positive";
  if (WARNING_STATUSES.has(normalized)) return "warning";
  if (DANGER_STATUSES.has(normalized)) return "danger";
  return "neutral";
}

// Strict BVODAC palette: zero green/teal even for positive/verified/paid states
const TONE_CLASSES: Record<StatusTone, string> = {
  positive: "bg-[#E8EDF5] text-[#14274E] border-[#14274E]/25",
  warning: "bg-[#FEF3C7] text-[#B45309] border-[#B45309]/25",
  danger: "bg-[#FEE2E2] text-[#D52D3A] border-[#D52D3A]/25",
  neutral: "bg-[#F3F5F8] text-[#64748B] border-[#E2E8F0]",
};

export function StatusPill({ status, label, className, ...rest }: StatusPillProps) {
  const tone = resolveStatusTone(status);
  const display = label ?? status.replace(/_/g, " ");

  return (
    <span
      data-status-tone={tone}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide",
        TONE_CLASSES[tone],
        className,
      )}
      {...rest}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
      <span>{display}</span>
    </span>
  );
}
