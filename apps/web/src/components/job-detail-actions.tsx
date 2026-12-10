"use client";

import { CURRENCIES, CV_UPLOAD_MAX_BYTES, type Currency } from "@xjobs/config";
import type {
  ApplicationDto,
  CvFileDto,
  SavedJobDto,
} from "@xjobs/contracts";
import { Bookmark, BookmarkCheck, Send, Upload } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { useAuth } from "./auth-provider";
import { Alert, Button, Input, Modal, Select } from "./ui/client-ui";
import { ApiClientError, apiRequest } from "@/lib/api-client";

interface JobDetailActionsProps {
  jobId: string;
  jobTitle: string;
  defaultCurrency: Currency;
}

export function JobDetailActions({
  jobId,
  jobTitle,
  defaultCurrency,
}: JobDetailActionsProps) {
  const { user, token, cachedCvs, rememberCv } = useAuth();
  const [isSaved, setIsSaved] = useState(false);
  const [applyOpen, setApplyOpen] = useState(false);
  const [selectedCvId, setSelectedCvId] = useState<string>("");
  const [coverNote, setCoverNote] = useState("");
  const [expectedSalaryMajor, setExpectedSalaryMajor] = useState("");
  const [currency, setCurrency] = useState<Currency>(defaultCurrency);
  const [uploadingCv, setUploadingCv] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null,
  );
  const [appliedApp, setAppliedApp] = useState<ApplicationDto | null>(null);

  useEffect(() => {
    if (cachedCvs.length > 0 && !selectedCvId) {
      setSelectedCvId(cachedCvs[0]!.id);
    }
  }, [cachedCvs, selectedCvId]);

  useEffect(() => {
    if (!token || user?.role !== "CANDIDATE") return;
    void apiRequest<{ items: SavedJobDto[] }>("/api/v1/candidate/saved-jobs", { token })
      .then((res) => setIsSaved(res.items.some((s) => s.jobId === jobId)))
      .catch(() => {});
  }, [jobId, token, user?.role]);

  async function handleToggleSave() {
    if (!token) return;
    setFeedback(null);
    try {
      if (isSaved) {
        await apiRequest(`/api/v1/candidate/saved-jobs/${jobId}`, {
          method: "DELETE",
          token,
        });
        setIsSaved(false);
      } else {
        await apiRequest(`/api/v1/candidate/saved-jobs/${jobId}`, {
          method: "POST",
          token,
          body: {},
        });
        setIsSaved(true);
      }
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Could not update saved jobs.",
      });
    }
  }

  async function handleInlineCvUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !token) return;
    setFeedback(null);

    if (file.size > CV_UPLOAD_MAX_BYTES) {
      setFeedback({ type: "error", text: "CV file exceeds the 5 MB limit." });
      return;
    }

    setUploadingCv(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await apiRequest<{ cv: CvFileDto }>("/api/v1/candidate/cv", {
        method: "POST",
        token,
        body: formData,
      });
      rememberCv(res.cv);
      setSelectedCvId(res.cv.id);
      setFeedback({
        type: "success",
        text: `Uploaded CV "${res.cv.originalFilename}" and selected for this application.`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "CV upload failed.",
      });
    } finally {
      setUploadingCv(false);
    }
  }

  async function handleApplySubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    setFeedback(null);
    setSubmitting(true);

    try {
      const payload: Record<string, unknown> = { currency };
      if (selectedCvId) payload.cvFileId = selectedCvId;
      if (coverNote.trim()) payload.coverNote = coverNote.trim();
      if (expectedSalaryMajor.trim()) {
        const parsed = Number.parseFloat(expectedSalaryMajor);
        if (!Number.isNaN(parsed) && parsed >= 0) {
          payload.expectedSalaryMinor = Math.round(parsed * 100);
        }
      }

      const res = await apiRequest<{ application: ApplicationDto }>(
        `/api/v1/jobs/${jobId}/apply`,
        {
          method: "POST",
          token,
          body: payload,
        },
      );
      setAppliedApp(res.application);
      setApplyOpen(false);
      setFeedback({
        type: "success",
        text: `Application submitted! Track status in your Candidate Portal.`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Application submission failed.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  if (!user) {
    return (
      <div className="space-y-3 rounded-lg border border-border bg-surface-muted p-4">
        <p className="text-sm text-ink">
          Sign in or register as a Candidate to apply for <strong>{jobTitle}</strong> or save it for
          later.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href="/login">
            <Button variant="primary" size="sm">
              Log In to Apply
            </Button>
          </Link>
          <Link href="/register">
            <Button variant="accent" size="sm">
              Create Candidate Account
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  if (user.role !== "CANDIDATE") {
    return (
      <Alert variant="info" title="Employer / Staff View">
        You are signed in as {user.role}. Candidate accounts submit job applications.
      </Alert>
    );
  }

  return (
    <div className="space-y-3">
      {feedback ? (
        <Alert variant={feedback.type === "success" ? "success" : "error"}>{feedback.text}</Alert>
      ) : null}

      {appliedApp ? (
        <div className="rounded-lg border border-border bg-navy-tint p-4 text-sm text-navy">
          Application submitted (ID: <span className="font-mono">{appliedApp.id}</span>).{" "}
          <Link href="/candidate/applications" className="font-semibold text-crimson underline">
            View My Applications →
          </Link>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <Button variant="accent" onClick={() => setApplyOpen(true)}>
          <Send className="h-4 w-4" />
          Apply Now
        </Button>
        <Button variant="outline" onClick={() => void handleToggleSave()}>
          {isSaved ? (
            <>
              <BookmarkCheck className="h-4 w-4 text-crimson" />
              Saved Job
            </>
          ) : (
            <>
              <Bookmark className="h-4 w-4" />
              Save Job
            </>
          )}
        </Button>
      </div>

      <Modal
        open={applyOpen}
        onClose={() => setApplyOpen(false)}
        title={`Apply for ${jobTitle}`}
        description="Attach a PDF or DOCX CV and optional cover note."
      >
        <form onSubmit={(e) => void handleApplySubmit(e)} className="space-y-4">
          {cachedCvs.length > 0 ? (
            <Select
              label="Select Uploaded CV"
              placeholder="Apply without CV or upload new below"
              value={selectedCvId}
              onChange={(e) => setSelectedCvId(e.target.value)}
              options={cachedCvs.map((cv) => ({
                value: cv.id,
                label: `${cv.originalFilename} (${Math.round(cv.sizeBytes / 1024)} KB)`,
              }))}
            />
          ) : null}

          <div className="rounded-md border border-dashed border-border bg-surface-muted p-3">
            <label className="flex cursor-pointer flex-col gap-1 text-xs font-medium text-navy">
              <span className="inline-flex items-center gap-1.5">
                <Upload className="h-4 w-4 text-crimson" />
                {uploadingCv ? "Uploading CV..." : "Upload a new CV (PDF or DOCX, max 5 MB)"}
              </span>
              <input
                type="file"
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                disabled={uploadingCv}
                onChange={(e) => void handleInlineCvUpload(e)}
                className="text-xs text-slate"
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Expected Monthly Salary (optional)"
              type="number"
              min={0}
              placeholder="e.g. 450000"
              value={expectedSalaryMajor}
              onChange={(e) => setExpectedSalaryMajor(e.target.value)}
            />
            <Select
              label="Currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as Currency)}
              options={CURRENCIES.map((c) => ({ value: c, label: c }))}
            />
          </div>

          <div>
            <label htmlFor="cover-note" className="mb-1.5 block text-sm font-medium text-ink">
              Cover Note (optional)
            </label>
            <textarea
              id="cover-note"
              rows={4}
              maxLength={4000}
              value={coverNote}
              onChange={(e) => setCoverNote(e.target.value)}
              placeholder="Highlight relevant experience, certifications, or NYSC/availability..."
              className="w-full rounded-md border border-border bg-white px-3 py-2 text-sm text-ink placeholder:text-slate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setApplyOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="accent" isLoading={submitting}>
              Submit Application
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
