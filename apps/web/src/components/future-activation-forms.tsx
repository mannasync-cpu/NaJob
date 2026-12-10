"use client";

import type { EnquiryBookingDto } from "@xjobs/contracts";
import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "./auth-provider";
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Select,
  cn,
} from "./ui/client-ui";
import { ApiClientError, apiRequest } from "@/lib/api-client";

export interface FutureEntityOption {
  id: string;
  title: string;
  deliveryModes?: string[];
}

interface FutureActivationFormsProps {
  domain: "academy" | "hr-solutions" | "partnerships";
  entityField: "programId" | "packageId" | "tierId";
  entityLabel: string;
  options: FutureEntityOption[];
  selectedId?: string;
}

export function FutureActivationForms({
  domain,
  entityField,
  entityLabel,
  options,
  selectedId,
}: FutureActivationFormsProps) {
  const { user, token } = useAuth();
  const [mode, setMode] = useState<"enquiry" | "booking">("enquiry");
  const [chosenId, setChosenId] = useState(selectedId ?? options[0]?.id ?? "");
  const [fullName, setFullName] = useState(user?.fullName ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [phone, setPhone] = useState("");
  const [organisation, setOrganisation] = useState("");
  const [message, setMessage] = useState("");
  const [preferredDate, setPreferredDate] = useState("");
  const [participantCount, setParticipantCount] = useState("10");
  const [deliveryMode, setDeliveryMode] = useState("HYBRID");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<EnquiryBookingDto | null>(null);

  useEffect(() => {
    if (!user) return;
    setFullName((prev) => (prev.trim() ? prev : user.fullName));
    setEmail((prev) => (prev.trim() ? prev : user.email));
  }, [user]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const base: Record<string, unknown> = {
        fullName: fullName.trim(),
        email: email.trim(),
      };
      if (chosenId) base[entityField] = chosenId;
      if (phone.trim()) base.phone = phone.trim();
      if (organisation.trim()) base.organisation = organisation.trim();

      if (mode === "enquiry") {
        const res = await apiRequest<{ enquiry: EnquiryBookingDto }>(
          `/api/v1/${domain}/enquiries`,
          {
            method: "POST",
            token,
            body: {
              ...base,
              message: message.trim(),
            },
          },
        );
        setReceipt(res.enquiry);
        setMessage("");
      } else {
        const bookingBody: Record<string, unknown> = { ...base };
        if (preferredDate.trim()) bookingBody.preferredDate = preferredDate.trim();
        if (participantCount.trim()) {
          bookingBody.participantCount = Number.parseInt(participantCount, 10);
        }
        if (deliveryMode.trim()) bookingBody.deliveryMode = deliveryMode.trim();
        if (notes.trim()) bookingBody.notes = notes.trim();

        const res = await apiRequest<{ booking: EnquiryBookingDto }>(
          `/api/v1/${domain}/bookings`,
          {
            method: "POST",
            token,
            body: bookingBody,
          },
        );
        setReceipt(res.booking);
        setNotes("");
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Unable to submit request right now. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>Enquiry & Cohort / Consultation Booking</CardTitle>
            <CardDescription>
              Submit an informational enquiry or schedule a dedicated booking with our team.
            </CardDescription>
          </div>
          <div className="grid grid-cols-2 gap-1 rounded-md bg-surface-muted p-1">
            <button
              type="button"
              onClick={() => setMode("enquiry")}
              className={cn(
                "rounded px-3 py-1.5 text-xs font-semibold",
                mode === "enquiry" ? "bg-navy text-white" : "text-ink",
              )}
            >
              Enquiry
            </button>
            <button
              type="button"
              onClick={() => setMode("booking")}
              className={cn(
                "rounded px-3 py-1.5 text-xs font-semibold",
                mode === "booking" ? "bg-navy text-white" : "text-ink",
              )}
            >
              Booking
            </button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {receipt ? (
          <Alert variant="success" title="Submission Recorded">
            Thank you, {receipt.fullName}. Reference ID:{" "}
            <span className="font-mono font-semibold">{receipt.id}</span> (Status:{" "}
            {receipt.status}).
          </Alert>
        ) : null}

        {error ? (
          <Alert variant="error" title="Submission Error">
            {error}
          </Alert>
        ) : null}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {options.length > 0 ? (
            <Select
              label={entityLabel}
              placeholder="General / Not specific"
              value={chosenId}
              onChange={(e) => setChosenId(e.target.value)}
              options={options.map((opt) => ({ value: opt.id, label: opt.title }))}
            />
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Full Name"
              required
              minLength={2}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
            <Input
              label="Email Address"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Phone Number (optional)"
              placeholder="+2348091234567"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
            <Input
              label="Organisation / Company (optional)"
              value={organisation}
              onChange={(e) => setOrganisation(e.target.value)}
            />
          </div>

          {mode === "enquiry" ? (
            <div>
              <label htmlFor="future-message" className="mb-1.5 block text-sm font-medium text-ink">
                Enquiry Details (min 5 chars)
              </label>
              <textarea
                id="future-message"
                required
                minLength={5}
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Tell us about your team size, objectives, or timeline..."
                className="w-full rounded-md border border-border bg-white px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy"
              />
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <Input
                  label="Preferred Date"
                  type="date"
                  value={preferredDate}
                  onChange={(e) => setPreferredDate(e.target.value)}
                />
                <Input
                  label="Participants / Team Size"
                  type="number"
                  min={1}
                  max={5000}
                  value={participantCount}
                  onChange={(e) => setParticipantCount(e.target.value)}
                />
                <Select
                  label="Delivery Mode"
                  value={deliveryMode}
                  onChange={(e) => setDeliveryMode(e.target.value)}
                  options={[
                    { value: "ONLINE", label: "Online / Virtual" },
                    { value: "ONSITE", label: "Onsite (Nigeria)" },
                    { value: "HYBRID", label: "Hybrid" },
                  ]}
                />
              </div>
              <div>
                <label htmlFor="future-notes" className="mb-1.5 block text-sm font-medium text-ink">
                  Booking Notes (optional)
                </label>
                <textarea
                  id="future-notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-md border border-border bg-white px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy"
                />
              </div>
            </div>
          )}

          <Button type="submit" variant="accent" isLoading={submitting}>
            {mode === "enquiry" ? "Send Enquiry" : "Request Booking"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
