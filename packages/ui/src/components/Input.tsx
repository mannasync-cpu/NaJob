import { type InputHTMLAttributes, useId } from "react";
import { cn } from "../lib/cn.js";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  error?: string;
}

export function Input({
  id,
  label,
  hint,
  error,
  className,
  required,
  ...rest
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-sm font-medium text-[#14274E]">
        {label}
        {required ? (
          <span aria-hidden="true" className="ml-0.5 text-[#D52D3A]">
            *
          </span>
        ) : null}
      </label>
      <input
        id={inputId}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cn(
          "min-h-10 w-full rounded-lg border bg-[#FFFFFF] px-3.5 py-2 text-sm text-[#252B36] placeholder:text-[#64748B] transition-colors duration-150",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1",
          "disabled:cursor-not-allowed disabled:bg-[#F3F5F8] disabled:text-[#64748B]",
          error
            ? "border-[#D52D3A] focus-visible:ring-[#D52D3A]"
            : "border-[#E2E8F0] hover:border-[#14274E]/40 focus-visible:ring-[#14274E]",
          className,
        )}
        {...rest}
      />
      {hint ? (
        <p id={hintId} className="text-xs text-[#64748B]">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-[#D52D3A]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
