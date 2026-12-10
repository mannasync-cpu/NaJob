import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "../lib/cn.js";

export type BadgeVariant = "navy" | "crimson" | "neutral" | "warning" | "outline";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  children: ReactNode;
}

const BADGE_CLASSES: Record<BadgeVariant, string> = {
  navy: "bg-[#E8EDF5] text-[#14274E] border-[#14274E]/20",
  crimson: "bg-[#FEE2E2] text-[#D52D3A] border-[#D52D3A]/20",
  neutral: "bg-[#F3F5F8] text-[#252B36] border-[#E2E8F0]",
  warning: "bg-[#FEF3C7] text-[#B45309] border-[#B45309]/20",
  outline: "bg-[#FFFFFF] text-[#14274E] border-[#14274E]/30",
};

export function Badge({ variant = "navy", className, children, ...rest }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide",
        BADGE_CLASSES[variant],
        className,
      )}
      {...rest}
    >
      {children}
    </span>
  );
}
