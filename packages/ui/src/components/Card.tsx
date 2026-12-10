import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "../lib/cn.js";

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  interactive?: boolean;
}

export function Card({ className, children, interactive = false, ...rest }: CardProps) {
  return (
    <div
      className={cn(
        "rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] text-[#252B36] shadow-[0_1px_2px_rgba(20,39,78,0.06),0_4px_12px_rgba(20,39,78,0.04)]",
        interactive &&
          "transition-all duration-200 hover:-translate-y-0.5 hover:border-[#14274E]/25 hover:shadow-[0_10px_24px_rgba(20,39,78,0.09)]",
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export function CardHeader({ className, children, ...rest }: CardProps) {
  return (
    <div className={cn("flex flex-col space-y-1.5 p-6 pb-3", className)} {...rest}>
      {children}
    </div>
  );
}

export function CardTitle({
  className,
  children,
  ...rest
}: HTMLAttributes<HTMLHeadingElement> & { children: ReactNode }) {
  return (
    <h3
      className={cn(
        "font-heading text-lg font-semibold leading-snug tracking-tight text-[#14274E]",
        className,
      )}
      {...rest}
    >
      {children}
    </h3>
  );
}

export function CardDescription({
  className,
  children,
  ...rest
}: HTMLAttributes<HTMLParagraphElement> & { children: ReactNode }) {
  return (
    <p className={cn("text-sm text-[#64748B]", className)} {...rest}>
      {children}
    </p>
  );
}

export function CardContent({ className, children, ...rest }: CardProps) {
  return (
    <div className={cn("p-6 pt-2", className)} {...rest}>
      {children}
    </div>
  );
}

export function CardFooter({ className, children, ...rest }: CardProps) {
  return (
    <div
      className={cn(
        "flex items-center rounded-b-xl border-t border-[#E2E8F0] bg-[#F3F5F8] px-6 py-4",
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}
