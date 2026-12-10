import { Card, CardContent } from "@xjobs/ui";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}

export function EmptyState({ icon: Icon, title, description, action }: EmptyStateProps) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center justify-center py-12 text-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#E8EDF5] text-[#14274E]">
          <Icon aria-hidden="true" className="h-6 w-6" />
        </div>
        <h3 className="font-heading text-base font-semibold text-[#14274E]">{title}</h3>
        <p className="mt-1 max-w-md text-sm text-[#64748B]">{description}</p>
        {action ? <div className="mt-4">{action}</div> : null}
      </CardContent>
    </Card>
  );
}
