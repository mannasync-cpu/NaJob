import { Button, Card, CardContent } from "@xjobs/ui";
import type { ReactNode } from "react";

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}: EmptyStateProps) {
  return (
    <Card className="border-dashed bg-[#FFFFFF]">
      <CardContent className="flex flex-col items-center gap-3 py-8 text-center">
        {icon ? (
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#F3F5F8] text-[#14274E]">
            {icon}
          </div>
        ) : null}
        <div className="space-y-1">
          <h3 className="font-heading text-base font-semibold text-[#14274E]">{title}</h3>
          <p className="text-sm text-[#64748B]">{description}</p>
        </div>
        {actionLabel && onAction ? (
          <Button variant="primary" size="sm" onClick={onAction}>
            {actionLabel}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
