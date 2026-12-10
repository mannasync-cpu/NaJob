import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "../lib/cn.js";

export type ButtonVariant = "primary" | "accent" | "secondary" | "outline" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-[#14274E] text-[#FFFFFF] hover:bg-[#0F1E3D] hover:shadow-md border border-transparent shadow-sm",
  accent:
    "bg-[#D52D3A] text-[#FFFFFF] hover:bg-[#B8222E] hover:shadow-md border border-transparent shadow-sm",
  secondary:
    "bg-[#F3F5F8] text-[#14274E] hover:bg-[#E8EDF5] border border-[#E2E8F0]",
  outline:
    "bg-[#FFFFFF] text-[#14274E] hover:bg-[#F3F5F8] hover:border-[#0F1E3D] border border-[#14274E]",
  ghost:
    "bg-transparent text-[#252B36] hover:bg-[#F3F5F8] hover:text-[#14274E] border border-transparent",
  danger:
    "bg-[#D52D3A] text-[#FFFFFF] hover:bg-[#B8222E] hover:shadow-md border border-transparent shadow-sm",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "min-h-9 px-3.5 py-1.5 text-sm",
  md: "min-h-10 px-4 py-2 text-sm",
  lg: "min-h-12 px-6 py-3 text-base",
};

export function Button({
  variant = "primary",
  size = "md",
  isLoading = false,
  disabled,
  type = "button",
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={Boolean(disabled || isLoading)}
      aria-busy={isLoading || undefined}
      className={cn(
        "inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg font-medium transition-all duration-150",
        "active:scale-[0.98] disabled:active:scale-100",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14274E] focus-visible:ring-offset-2",
        "disabled:cursor-not-allowed disabled:opacity-60",
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className,
      )}
      {...rest}
    >
      {isLoading ? (
        <span
          aria-hidden="true"
          className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      ) : null}
      <span>{children}</span>
    </button>
  );
}
