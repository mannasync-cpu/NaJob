import { type SelectHTMLAttributes, useId } from "react";
import { cn } from "../lib/cn.js";

export interface SelectOption {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  options: readonly SelectOption[];
  placeholder?: string;
  hint?: string;
  error?: string;
}

export function Select({
  id,
  label,
  options,
  placeholder,
  hint,
  error,
  className,
  required,
  ...rest
}: SelectProps) {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  const hintId = hint ? `${selectId}-hint` : undefined;
  const errorId = error ? `${selectId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={selectId} className="text-sm font-medium text-[#14274E]">
        {label}
        {required ? (
          <span aria-hidden="true" className="ml-0.5 text-[#D52D3A]">
            *
          </span>
        ) : null}
      </label>
      <select
        id={selectId}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cn(
          "min-h-10 w-full rounded-lg border bg-[#FFFFFF] px-3.5 py-2 text-sm text-[#252B36] transition-colors duration-150",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1",
          "disabled:cursor-not-allowed disabled:bg-[#F3F5F8] disabled:text-[#64748B]",
          error
            ? "border-[#D52D3A] focus-visible:ring-[#D52D3A]"
            : "border-[#E2E8F0] hover:border-[#14274E]/40 focus-visible:ring-[#14274E]",
          className,
        )}
        {...rest}
      >
        {placeholder ? (
          <option value="" disabled={required}>
            {placeholder}
          </option>
        ) : null}
        {options.map((opt) => (
          <option key={opt.value} value={opt.value} disabled={opt.disabled}>
            {opt.label}
          </option>
        ))}
      </select>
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
