"use client";

import type { EnquiryBookingDto } from "@xjobs/contracts";
import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "./auth-provider";
import { ApiClientError, apiRequest } from "@/lib/api-client";
import { Alert, Button, Card, CardContent, CardHeader, CardTitle, Input, Select } from "./ui/client-ui";

export function ContactForm() {
  const { token, user } = useAuth();
  const [fullName, setFullName] = useState(user?.fullName ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [phone, setPhone] = useState("");
  const [company, setCompany] = useState("");
  const [enquiryCategory, setEnquiryCategory] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<EnquiryBookingDto | null>(null);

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
      const normalizedSubject = enquiryCategory
        ? `[${enquiryCategory}] ${subject.trim()}`
        : subject.trim();
      const payload: Record<string, unknown> = {
        fullName: fullName.trim(),
        email: email.trim(),
        subject: normalizedSubject,
        message: message.trim(),
      };
      if (phone.trim()) payload.phone = phone.trim();
      if (company.trim()) payload.company = company.trim();

      const res = await apiRequest<{ enquiry: EnquiryBookingDto }>("/api/v1/enquiries/contact", {
        method: "POST",
        token,
        body: payload,
      });
      setSubmitted(res.enquiry);
      setSubject("");
      setMessage("");
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Unable to send your message right now. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Send an Enquiry</CardTitle>
      </CardHeader>
      <CardContent>
        {submitted ? (
          <Alert variant="success" title="Enquiry received" className="mb-4">
            Thank you, {submitted.fullName}. Your reference ID is{" "}
            <span className="font-mono font-semibold">{submitted.id}</span>.
          </Alert>
        ) : null}
        {error ? (
          <Alert variant="error" title="Could not submit enquiry" className="mb-4">
            {error}
          </Alert>
        ) : null}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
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
              label="Phone (optional)"
              placeholder="+2348091234567"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
            <Input
              label="Organisation / Company (optional)"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
            />
          </div>
          <Select
            label="Enquiry Category (optional)"
            placeholder="General Enquiries"
            value={enquiryCategory}
            onChange={(e) => setEnquiryCategory(e.target.value)}
            options={[
              { value: "General Enquiries", label: "General Enquiries" },
              { value: "Recruitment Support", label: "Recruitment Support" },
              { value: "Career Services", label: "Career Services" },
              { value: "Training", label: "Training & Academy" },
              { value: "Partnerships", label: "Partnerships" },
            ]}
          />
          <Input
            label="Subject"
            required
            minLength={3}
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
          />
          <div>
            <label htmlFor="contact-message" className="mb-1.5 block text-sm font-medium text-ink">
              Message
            </label>
            <textarea
              id="contact-message"
              required
              minLength={10}
              rows={5}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="How can our support or enterprise hiring team assist you?"
              className="w-full rounded-md border border-border bg-white px-3 py-2 text-sm text-ink placeholder:text-slate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy"
            />
          </div>
          <Button type="submit" variant="primary" isLoading={submitting}>
            Submit Enquiry
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
