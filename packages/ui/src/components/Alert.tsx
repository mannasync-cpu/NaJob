import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "../lib/cn.js";

export type AlertVariant = "success" | "info" | "warning" | "error";

export interface AlertProps extends HTMLAttributes<HTMLDivElement> {
  variant?: AlertVariant;
  title?: string;
  children: ReactNode;
  onDismiss?: () => void;
}

// Strict BVODAC semantic styles: success uses #14274E on #E8EDF5 (zero green/teal)
const ALERT_CLASSES: Record<AlertVariant, string> = {
  success: "bg-[#E8EDF5] text-[#14274E] border-[#14274E]/25",
  info: "bg-[#EFF6FF] text-[#1E3A8A] border-[#1E3A8A]/25",
  warning: "bg-[#FEF3C7] text-[#B45309] border-[#B45309]/25",
  error: "bg-[#FEE2E2] text-[#D52D3A] border-[#D52D3A]/25",
};

const ALERT_ICONS: Record<AlertVariant, typeof Info> = {
  success: CheckCircle2,
  info: Info,
  warning: AlertTriangle,
  error: AlertCircle,
};

export function Alert({
  variant = "info",
  title,
  children,
  onDismiss,
  className,
  ...rest
}: AlertProps) {
  const Icon = ALERT_ICONS[variant];
  const role = variant === "error" || variant === "warning" ? "alert" : "status";

  return (
    <div
      role={role}
      data-alert-variant={variant}
      className={cn(
        "flex items-start gap-3 rounded-lg border p-4 text-sm",
        ALERT_CLASSES[variant],
        className,
      )}
      {...rest}
    >
      <Icon aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
      <div className="flex-1 space-y-1">
        {title ? <p className="font-heading font-semibold">{title}</p> : null}
        <div>{children}</div>
      </div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss alert"
          className="rounded p-1 transition-opacity hover:opacity-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14274E]"
        >
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}
