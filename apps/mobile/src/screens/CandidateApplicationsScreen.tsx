import type { CandidateApplicationDto } from "@xjobs/contracts";
import { Alert, Card, CardContent, StatusPill } from "@xjobs/ui";
import { FileText, MapPin } from "lucide-react";
import { useEffect, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { useAuth } from "../context/AuthContext";
import { useNetwork } from "../context/NetworkContext";
import { ApiError, apiClient } from "../lib/api-client";
import { formatEnumLabel, formatShortDate } from "../lib/format";
import type { MobileRoute } from "../lib/routes";
import { cacheGet, cacheSet, isCandidateApplicationArray } from "../lib/storage";

export interface CandidateApplicationsScreenProps {
  onNavigate: (route: MobileRoute, params?: { jobId?: string }) => void;
}

export function CandidateApplicationsScreen({ onNavigate }: CandidateApplicationsScreenProps) {
  const { user } = useAuth();
  const { retryTick, markOnlineSync, markOfflineFallback } = useNetwork();
  const [applications, setApplications] = useState<CandidateApplicationDto[]>(() => {
    if (!user) return [];
    return (
      cacheGet<CandidateApplicationDto[]>(
        `candidate.apps.${user.id}`,
        isCandidateApplicationArray,
      )?.data ?? []
    );
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user || user.role !== "CANDIDATE") return;
    let active = true;
    setLoading(true);
    setError(null);
    apiClient
      .getCandidateApplications()
      .then((res) => {
        if (!active) return;
        setApplications(res.items);
        cacheSet(`candidate.apps.${user.id}`, res.items);
        markOnlineSync();
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.isNetworkError) {
          const cached = cacheGet<CandidateApplicationDto[]>(
            `candidate.apps.${user.id}`,
            isCandidateApplicationArray,
          );
          if (cached) setApplications(cached.data);
          markOfflineFallback(cached?.cachedAt ?? null);
        } else {
          setError(err instanceof ApiError ? err.message : "Failed to load applications.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user, retryTick, markOnlineSync, markOfflineFallback]);

  if (!user || user.role !== "CANDIDATE") {
    return (
      <EmptyState
        icon={<FileText className="h-6 w-6" />}
        title="Candidate Sign-In Required"
        description="Sign in as a Candidate to track submitted job applications."
        actionLabel="Sign In"
        onAction={() => onNavigate("auth")}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-heading text-lg font-bold text-[#14274E]">My Applications</h1>
        <p className="text-xs text-[#64748B]">Track shortlisting, interview, and offer stages</p>
      </div>

      {error ? (
        <Alert variant="error" title="Error">
          {error}
        </Alert>
      ) : null}

      {loading && applications.length === 0 ? (
        <Alert variant="info">Loading applications...</Alert>
      ) : applications.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-6 w-6" />}
          title="No applications submitted yet"
          description="Apply to verified jobs to track employer responses here."
          actionLabel="Browse Jobs"
          onAction={() => onNavigate("jobs")}
        />
      ) : (
        <div className="space-y-3">
          {applications.map((app) => (
            <Card key={app.id}>
              <CardContent className="space-y-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <button
                      type="button"
                      onClick={() => onNavigate("job-detail", { jobId: app.jobId })}
                      className="text-left font-heading text-sm font-semibold text-[#14274E] hover:text-[#D52D3A]"
                    >
                      {app.jobTitle}
                    </button>
                    <p className="text-xs text-[#64748B]">{app.employerName}</p>
                  </div>
                  <StatusPill status={app.status} />
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-[#64748B]">
                  <span className="inline-flex items-center gap-1">
                    <MapPin aria-hidden="true" className="h-3.5 w-3.5" />
                    {app.location} ({formatEnumLabel(app.workMode)})
                  </span>
                  <span>Applied {formatShortDate(app.appliedAt)}</span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
