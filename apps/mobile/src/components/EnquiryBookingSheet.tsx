import type { EnquiryBookingDto, FutureBooking, FutureEnquiry } from "@xjobs/contracts";
import { Alert, Button, Input, Modal } from "@xjobs/ui";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "../lib/api-client";

export type FutureSubmissionMode = "ENQUIRY" | "BOOKING";

export interface EnquiryBookingSheetProps {
  open: boolean;
  onClose: () => void;
  domainLabel: string;
  mode: FutureSubmissionMode;
  entityLabel?: string;
  onSubmitEnquiry: (payload: FutureEnquiry) => Promise<EnquiryBookingDto>;
  onSubmitBooking: (payload: FutureBooking) => Promise<EnquiryBookingDto>;
  entityKey?: "programId" | "packageId" | "tierId";
  entityId?: string;
}

export function EnquiryBookingSheet({
  open,
  onClose,
  domainLabel,
  mode,
  entityLabel,
  onSubmitEnquiry,
  onSubmitBooking,
  entityKey,
  entityId,
}: EnquiryBookingSheetProps) {
  const { user } = useAuth();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [organisation, setOrganisation] = useState("");
  const [message, setMessage] = useState("");
  const [preferredDate, setPreferredDate] = useState("");
  const [participantCount, setParticipantCount] = useState("1");
  const [deliveryMode, setDeliveryMode] = useState("Virtual / Live Cohort");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<EnquiryBookingDto | null>(null);
  const prevOpenRef = useRef(false);

  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setFullName((prev) => prev || user?.fullName || "");
      setEmail((prev) => prev || user?.email || "");
      setPhone((prev) => prev || user?.phone || "");
      setMessage("");
      setPreferredDate("");
      setParticipantCount("1");
      setDeliveryMode("Virtual / Live Cohort");
      setError(null);
      setSubmitted(null);
    }
    prevOpenRef.current = open;
  }, [open, user]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const entityFields =
        entityKey && entityId ? { [entityKey]: entityId } : {};

      if (mode === "ENQUIRY") {
        const res = await onSubmitEnquiry({
          ...entityFields,
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim() || undefined,
          organisation: organisation.trim() || undefined,
          message: message.trim(),
        });
        setSubmitted(res);
      } else {
        const parsedCount = Number.parseInt(participantCount, 10);
        const res = await onSubmitBooking({
          ...entityFields,
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim() || undefined,
          organisation: organisation.trim() || undefined,
          preferredDate: preferredDate.trim() || undefined,
          participantCount: Number.isFinite(parsedCount) && parsedCount > 0 ? parsedCount : undefined,
          deliveryMode: deliveryMode.trim() || undefined,
          notes: message.trim() || undefined,
        });
        setSubmitted(res);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Submission failed. Please check your input.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${domainLabel} ${mode === "ENQUIRY" ? "Enquiry" : "Booking"}`}
      description={entityLabel ? `Selected: ${entityLabel}` : undefined}
    >
      {submitted ? (
        <div className="space-y-4">
          <Alert variant="success" title="Request Received">
            Reference ID: <strong>{submitted.id}</strong> ({submitted.status}). Our team will follow up
            at {submitted.email}.
          </Alert>
          <div className="flex justify-end">
            <Button variant="primary" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          {error ? (
            <Alert variant="error" title="Could not submit">
              {error}
            </Alert>
          ) : null}

          <Input
            label="Full Name"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Adaeze Nwachukwu"
          />
          <Input
            label="Email Address"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@company.ng"
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Phone (Optional)"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+2348012345678"
            />
            <Input
              label="Organisation (Optional)"
              value={organisation}
              onChange={(e) => setOrganisation(e.target.value)}
              placeholder="Company or Institution"
            />
          </div>

          {mode === "BOOKING" ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Input
                label="Preferred Date"
                type="date"
                value={preferredDate}
                onChange={(e) => setPreferredDate(e.target.value)}
              />
              <Input
                label="Participants"
                type="number"
                min={1}
                max={5000}
                value={participantCount}
                onChange={(e) => setParticipantCount(e.target.value)}
              />
              <Input
                label="Delivery Mode"
                value={deliveryMode}
                onChange={(e) => setDeliveryMode(e.target.value)}
              />
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="enquiry-sheet-message" className="text-sm font-medium text-[#14274E]">
              {mode === "ENQUIRY" ? "Enquiry Message" : "Booking Notes"}
              {mode === "ENQUIRY" ? <span className="ml-0.5 text-[#D52D3A]">*</span> : null}
            </label>
            <textarea
              id="enquiry-sheet-message"
              rows={3}
              required={mode === "ENQUIRY"}
              minLength={mode === "ENQUIRY" ? 5 : undefined}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Share goals, cohort size, or questions..."
              className="w-full rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#252B36] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14274E]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="accent" isLoading={busy}>
              Submit {mode === "ENQUIRY" ? "Enquiry" : "Booking"}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
