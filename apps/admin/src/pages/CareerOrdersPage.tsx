import type { CareerOrderDeliveryStatus, CareerOrderDto } from "@xjobs/contracts";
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
import { Download, Edit3, FileText, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { PageHeader } from "../components/PageHeader";
import { adminApi } from "../lib/api-client";
import { useAuth } from "../lib/auth-context";
import { formatDateTime, formatMinorCurrency, toSafeHttpUrl } from "../lib/format";

export function CareerOrdersPage() {
  const { accessToken, can } = useAuth();
  const canWriteOrders = can("admin:career_orders_write");
  const canReadCv = can("admin:users_read");

  const [orders, setOrders] = useState<CareerOrderDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const [editingOrder, setEditingOrder] = useState<CareerOrderDto | null>(null);
  const [deliveryStatus, setDeliveryStatus] = useState<CareerOrderDeliveryStatus>("IN_PROGRESS");
  const [deliveryNotes, setDeliveryNotes] = useState("");
  const [deliverableUrl, setDeliverableUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getCareerOrders(accessToken);
      setOrders(res.orders);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load career service orders.");
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const openEditModal = (order: CareerOrderDto) => {
    if (!canWriteOrders) return;
    setEditingOrder(order);
    setDeliveryStatus(order.deliveryStatus);
    setDeliveryNotes(order.deliveryNotes ?? "");
    setDeliverableUrl(order.deliverableUrl ?? "");
    setModalError(null);
  };

  const closeEditModal = () => {
    setEditingOrder(null);
    setModalError(null);
  };

  const handleSaveDelivery = async () => {
    if (!accessToken || !editingOrder || !canWriteOrders) return;
    setSubmitting(true);
    setModalError(null);
    setNotice(null);
    try {
      const res = await adminApi.updateCareerOrder(accessToken, editingOrder.id, {
        deliveryStatus,
        deliveryNotes: deliveryNotes.trim(),
        deliverableUrl: deliverableUrl.trim(),
      });
      setOrders((prev) =>
        prev.map((item) => (item.id === editingOrder.id ? { ...item, ...res.order } : item)),
      );
      setNotice(`Order ${res.order.orderNumber} updated to ${res.order.deliveryStatus}.`);
      closeEditModal();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Failed to update delivery status.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadCv = async (cvFileId: string, orderId: string) => {
    if (!accessToken || !canReadCv) return;
    setDownloadingId(orderId);
    setError(null);
    try {
      const { blob, filename } = await adminApi.downloadCandidateCv(accessToken, cvFileId);
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to download candidate CV.");
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Career Services Delivery"
        description="Monitor career coaching, ATS CV, and LinkedIn optimization orders and update delivery milestones."
        actions={
          <Button variant="outline" size="sm" isLoading={loading} onClick={() => void loadOrders()}>
            <RefreshCw aria-hidden="true" className="h-4 w-4" />
            <span>Refresh Orders</span>
          </Button>
        }
      />

      {!canWriteOrders ? (
        <Alert variant="info" title="Read-Only Access">
          Your role has read-only visibility into career service orders. Delivery mutations require
          support or super-admin permissions.
        </Alert>
      ) : null}

      {notice ? (
        <Alert variant="success" title="Delivery Updated" onDismiss={() => setNotice(null)}>
          {notice}
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="error" title="Error" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      ) : null}

      {loading ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-[#64748B]">
            Loading career service orders...
          </CardContent>
        </Card>
      ) : orders.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No Career Service Orders"
          description="Candidate career development orders will appear here once placed."
        />
      ) : (
        <div className="grid gap-4">
          {orders.map((order) => (
            <Card key={order.id}>
              <CardHeader>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle>{order.serviceTitle ?? "Career Service Order"}</CardTitle>
                      <Badge variant="navy">{order.orderNumber}</Badge>
                      <StatusPill status={order.paymentStatus} label={`Pay: ${order.paymentStatus}`} />
                      <StatusPill
                        status={order.deliveryStatus}
                        label={`Delivery: ${order.deliveryStatus.replace(/_/g, " ")}`}
                      />
                    </div>
                    <CardDescription>
                      {formatMinorCurrency(order.amountMinor, order.currency)} • Created{" "}
                      {formatDateTime(order.createdAt)}
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {order.cvFileId && canReadCv ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        isLoading={downloadingId === order.id}
                        onClick={() => void handleDownloadCv(order.cvFileId!, order.id)}
                      >
                        <Download aria-hidden="true" className="h-4 w-4" />
                        <span>Download CV</span>
                      </Button>
                    ) : null}
                    {canWriteOrders ? (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => openEditModal(order)}
                      >
                        <Edit3 aria-hidden="true" className="h-4 w-4" />
                        <span>Update Delivery</span>
                      </Button>
                    ) : null}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="grid gap-3 text-xs sm:grid-cols-3">
                <div className="rounded-md border border-[#E2E8F0] bg-[#F3F5F8] p-3">
                  <p className="text-[#64748B]">Target Role</p>
                  <p className="mt-1 font-medium text-[#252B36]">{order.targetRole ?? "—"}</p>
                </div>
                <div className="rounded-md border border-[#E2E8F0] bg-[#F3F5F8] p-3">
                  <p className="text-[#64748B]">Candidate Notes</p>
                  <p className="mt-1 text-[#252B36]">{order.notes ?? "—"}</p>
                </div>
                <div className="rounded-md border border-[#E2E8F0] bg-[#F3F5F8] p-3">
                  <p className="text-[#64748B]">Delivery Notes / Deliverable</p>
                  <p className="mt-1 text-[#252B36]">{order.deliveryNotes || "—"}</p>
                  {(() => {
                    const safeUrl = toSafeHttpUrl(order.deliverableUrl);
                    return safeUrl ? (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1 block truncate text-[#1E3A8A] underline"
                      >
                        {safeUrl}
                      </a>
                    ) : null;
                  })()}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(editingOrder)}
        onClose={closeEditModal}
        title={`Update Delivery — ${editingOrder?.orderNumber ?? ""}`}
        description={editingOrder?.serviceTitle}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={closeEditModal}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              isLoading={submitting}
              onClick={() => void handleSaveDelivery()}
            >
              Save Delivery Update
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
            label="Delivery Status"
            value={deliveryStatus}
            onChange={(e) => setDeliveryStatus(e.target.value as CareerOrderDeliveryStatus)}
            options={[
              { value: "PENDING", label: "PENDING" },
              { value: "IN_PROGRESS", label: "IN PROGRESS" },
              { value: "DELIVERED", label: "DELIVERED" },
              { value: "CANCELLED", label: "CANCELLED" },
            ]}
          />
          <Input
            label="Delivery Notes"
            placeholder="Summarize completed edits or coaching schedule"
            value={deliveryNotes}
            onChange={(e) => setDeliveryNotes(e.target.value)}
          />
          <Input
            label="Deliverable URL (optional)"
            type="url"
            placeholder="https://..."
            value={deliverableUrl}
            onChange={(e) => setDeliverableUrl(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}
