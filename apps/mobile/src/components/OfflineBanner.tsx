import { Alert, Button } from "@xjobs/ui";
import { RefreshCw, WifiOff } from "lucide-react";
import { formatTimeShort } from "../lib/format";

export interface OfflineBannerProps {
  visible: boolean;
  cachedAt: string | null;
  onRetry: () => void;
}

export function OfflineBanner({ visible, cachedAt, onRetry }: OfflineBannerProps) {
  if (!visible) return null;

  const timestampLabel = cachedAt ? ` from ${formatTimeShort(cachedAt)}` : "";

  return (
    <div className="mx-auto w-full max-w-lg px-4 pt-3">
      <Alert variant="warning" title="Offline or Unreachable API">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs">
            <WifiOff aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            <span>
              {cachedAt
                ? `Showing cached data${timestampLabel}. Some actions require connectivity.`
                : "Connection unavailable. Check your network and retry."}
            </span>
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={onRetry}
            className="border-[#B45309] bg-[#FFFFFF] text-[#B45309] hover:bg-[#FEF3C7]"
          >
            <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
            Retry
          </Button>
        </div>
      </Alert>
    </div>
  );
}
