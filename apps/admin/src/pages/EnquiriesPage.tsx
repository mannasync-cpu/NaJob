import { CURRENCIES, type Currency } from "@xjobs/config";
import type {
  EnquiryBookingDto,
  EnquiryDomain,
  EnquiryStatus,
  EnquirySubmissionType,
} from "@xjobs/contracts";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Modal,
  Select,
  StatusPill,
} from "@xjobs/ui";
import { Edit3, MessageSquare, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { PageHeader } from "../components/PageHeader";
import { type AdminUpdateEnquiryPayload, adminApi } from "../lib/api-client";
import { useAuth } from "../lib/auth-context";
import {
  formatDateOnly,
  formatDateTime,
  formatMinorCurrency,
  majorToMinor,
  minorToMajorString,
} from "../lib/format";

export function EnquiriesPage() {
  const { accessToken, can } = useAuth();
  const canWriteEnquiries = can("admin:enquiries_write");

  const [items, setItems] = useState<EnquiryBookingDto[]>([]);
  const [domainFilter, setDomainFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [editingItem, setEditingItem] = useState<EnquiryBookingDto | null>(null);
  const [statusValue, setStatusValue] = useState<EnquiryStatus>("IN_REVIEW");
  const [adminNotes, setAdminNotes] = useState("");
  const [quotedMajor, setQuotedMajor] = useState("");
  const [currency, setCurrency] = useState<Currency>("NGN");
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const loadEnquiries = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getEnquiries(accessToken, {
        ...(domainFilter ? { domain: domainFilter as EnquiryDomain } : {}),
        ...(typeFilter ? { type: typeFilter as EnquirySubmissionType } : {}),
        ...(statusFilter ? { status: statusFilter as EnquiryStatus } : {}),
      });
      setItems(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load enquiries inbox.");
    } finally {
      setLoading(false);
    }
  }, [accessToken, domainFilter, statusFilter, typeFilter]);

  useEffect(() => {
    void loadEnquiries();
  }, [loadEnquiries]);

  const openEditModal = (entry: EnquiryBookingDto) => {
    setEditingItem(entry);
    setStatusValue(entry.status);
    setAdminNotes(entry.adminNotes ?? "");
    const existingQuotedMinor =
      entry.metadata && typeof entry.metadata.quotedAmountMinor === "number"
        ? entry.metadata.quotedAmountMinor
        : null;
    const existingCurrency =
      entry.metadata && typeof entry.metadata.currency === "string"
        ? (entry.metadata.currency as Currency)
        : "NGN";
    setQuotedMajor(existingQuotedMinor ? minorToMajorString(existingQuotedMinor) : "");
    setCurrency(existingCurrency);
    setModalError(null);
  };

  const closeEditModal = () => {
    setEditingItem(null);
    setModalError(null);
  };

  const handleSave = async () => {
    if (!accessToken || !editingItem || !canWriteEnquiries) return;
    setModalError(null);
    setNotice(null);

    const payload: AdminUpdateEnquiryPayload = {
      status: statusValue,
      adminNotes: adminNotes.trim(),
    };

    if (editingItem.domain === "BULK_RECRUITMENT" && quotedMajor.trim() !== "") {
      const minor = majorToMinor(quotedMajor);
      if (minor === null) {
        setModalError("Quoted amount must be a positive number.");
        return;
      }
      payload.quotedAmountMinor = minor;
      payload.currency = currency;
    }

    setSubmitting(true);
    try {
      const res = await adminApi.updateEnquiry(accessToken, editingItem.id, payload);
      setItems((prev) => prev.map((it) => (it.id === editingItem.id ? res.enquiry : it)));
      setNotice(`Enquiry from ${res.enquiry.fullName} updated to ${res.enquiry.status}.`);
      closeEditModal();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Failed to update enquiry.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Support, Enquiries & Bookings Inbox"
        description="Respond to Contact, Academy, HR Solutions, Partnerships, and Bulk Recruitment requests."
        actions={
          <Button
            variant="outline"
            size="sm"
            isLoading={loading}
            onClick={() => void loadEnquiries()}
          >
            <RefreshCw aria-hidden="true" className="h-4 w-4" />
            <span>Refresh Inbox</span>
          </Button>
        }
      />

      {notice ? (
        <Alert variant="success" title="Enquiry Updated" onDismiss={() => setNotice(null)}>
          {notice}
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="error" title="Error" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      ) : null}

      <Card>
        <CardContent className="grid gap-3 pt-6 sm:grid-cols-3">
          <Select
            label="Domain"
            value={domainFilter}
            onChange={(e) => setDomainFilter(e.target.value)}
            options={[
              { value: "", label: "All Domains" },
              { value: "CONTACT", label: "CONTACT" },
              { value: "ACADEMY", label: "ACADEMY" },
              { value: "HR_SOLUTIONS", label: "HR SOLUTIONS" },
              { value: "PARTNERSHIPS", label: "PARTNERSHIPS" },
              { value: "BULK_RECRUITMENT", label: "BULK RECRUITMENT" },
            ]}
          />
          <Select
            label="Submission Type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            options={[
              { value: "", label: "All Types" },
              { value: "ENQUIRY", label: "ENQUIRY" },
              { value: "BOOKING", label: "BOOKING" },
            ]}
          />
          <Select
            label="Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { value: "", label: "All Statuses" },
              { value: "NEW", label: "NEW" },
              { value: "IN_REVIEW", label: "IN REVIEW" },
              { value: "SCHEDULED", label: "SCHEDULED" },
              { value: "COMPLETED", label: "COMPLETED" },
              { value: "CLOSED", label: "CLOSED" },
            ]}
          />
        </CardContent>
      </Card>

      {loading ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-[#64748B]">
            Loading support enquiries and bookings...
          </CardContent>
        </Card>
      ) : items.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title="No Enquiries Found"
          description="No support enquiries or bookings match the active filters."
        />
      ) : (
        <div className="grid gap-4">
          {items.map((item) => {
            const quotedMinor =
              item.metadata && typeof item.metadata.quotedAmountMinor === "number"
                ? item.metadata.quotedAmountMinor
                : null;
            const quotedCurrency =
              item.metadata && typeof item.metadata.currency === "string"
                ? item.metadata.currency
                : "NGN";

            return (
              <Card key={item.id}>
                <CardHeader>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <CardTitle>{item.subject ?? `${item.domain.replace(/_/g, " ")} ${item.submissionType}`}</CardTitle>
                        <Badge variant="navy">{item.domain.replace(/_/g, " ")}</Badge>
                        <Badge variant="outline">{item.submissionType}</Badge>
                        <StatusPill status={item.status} />
                      </div>
                      <CardDescription>
                        {item.fullName} ({item.email})
                        {item.organisation ? ` • ${item.organisation}` : ""} •{" "}
                        {formatDateTime(item.createdAt)}
                      </CardDescription>
                    </div>
                    {canWriteEnquiries ? (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => openEditModal(item)}
                      >
                        <Edit3 aria-hidden="true" className="h-4 w-4" />
                        <span>
                          {item.domain === "BULK_RECRUITMENT" ? "Review / Quote" : "Update Status"}
                        </span>
                      </Button>
                    ) : null}
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  {item.message ? <p className="text-[#252B36]">{item.message}</p> : null}

                  <div className="grid gap-3 rounded-md border border-[#E2E8F0] bg-[#F3F5F8] p-3 text-xs sm:grid-cols-4">
                    <div>
                      <span className="text-[#64748B]">Phone: </span>
                      <span className="font-medium text-[#252B36]">{item.phone ?? "—"}</span>
                    </div>
                    <div>
                      <span className="text-[#64748B]">Preferred Date: </span>
                      <span className="font-medium text-[#252B36]">
                        {formatDateOnly(item.preferredDate)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#64748B]">Participants / Mode: </span>
                      <span className="font-medium text-[#252B36]">
                        {item.participantCount ?? "—"} / {item.deliveryMode ?? "—"}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#64748B]">Quote: </span>
                      <span className="font-semibold text-[#14274E]">
                        {quotedMinor !== null
                          ? formatMinorCurrency(quotedMinor, quotedCurrency)
                          : "Not quoted"}
                      </span>
                    </div>
                  </div>

                  {item.adminNotes ? (
                    <p className="text-xs text-[#64748B]">
                      <strong className="text-[#14274E]">Admin Notes:</strong> {item.adminNotes}
                    </p>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={Boolean(editingItem)}
        onClose={closeEditModal}
        title={`Update ${editingItem?.domain.replace(/_/g, " ") ?? "Enquiry"}`}
        description={`${editingItem?.fullName ?? ""} (${editingItem?.email ?? ""})`}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={closeEditModal}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              isLoading={submitting}
              onClick={() => void handleSave()}
            >
              Save Changes
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {modalError ? (
            <Alert variant="error" title="Update Failed" onDismiss={() => setModalError(null)}>
              {modalError}
            </Alert>
          ) : null}
          <Select
            label="Enquiry Status"
            value={statusValue}
            onChange={(e) => setStatusValue(e.target.value as EnquiryStatus)}
            options={[
              { value: "NEW", label: "NEW" },
              { value: "IN_REVIEW", label: "IN REVIEW" },
              { value: "SCHEDULED", label: "SCHEDULED" },
              { value: "COMPLETED", label: "COMPLETED" },
              { value: "CLOSED", label: "CLOSED" },
            ]}
          />

          {editingItem?.domain === "BULK_RECRUITMENT" ? (
            <div className="grid gap-3 rounded-md border border-[#E2E8F0] bg-[#F3F5F8] p-3 sm:grid-cols-2">
              <Input
                label="Quoted Amount (Major Units)"
                type="number"
                step="0.01"
                min="1"
                placeholder="e.g. 250000"
                hint="Converted cleanly to minor units (×100) for employer checkout."
                value={quotedMajor}
                onChange={(e) => setQuotedMajor(e.target.value)}
              />
              <Select
                label="Quote Currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as Currency)}
                options={CURRENCIES.map((c) => ({ value: c, label: c }))}
              />
            </div>
          ) : null}

          <Input
            label="Admin Notes"
            placeholder="Record follow-up actions, scheduling, or commercial terms"
            value={adminNotes}
            onChange={(e) => setAdminNotes(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}
