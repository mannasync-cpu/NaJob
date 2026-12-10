import type { CareerOrderDto, CareerServiceDto, CvFileDto } from "@xjobs/contracts";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Modal,
  Select,
  StatusPill,
} from "@xjobs/ui";
import { Award, Check, ExternalLink } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { CheckoutModal } from "../components/CheckoutModal";
import { EmptyState } from "../components/EmptyState";
import { useAuth } from "../context/AuthContext";
import { useNetwork } from "../context/NetworkContext";
import { ApiError, apiClient } from "../lib/api-client";
import { formatEnumLabel, formatMinorCurrency, formatShortDate, toSafeHttpUrl } from "../lib/format";
import type { MobileRoute } from "../lib/routes";
import {
  cacheGet,
  cacheSet,
  getUserCvs,
  isCareerOrderArray,
  isCareerServiceArray,
} from "../lib/storage";

export interface CareerServicesScreenProps {
  onNavigate: (route: MobileRoute) => void;
}

export function CareerServicesScreen({ onNavigate }: CareerServicesScreenProps) {
  const { user } = useAuth();
  const { retryTick, markOnlineSync, markOfflineFallback } = useNetwork();
  const [tab, setTab] = useState<"catalogue" | "orders">("catalogue");
  const [services, setServices] = useState<CareerServiceDto[]>(
    () => cacheGet<CareerServiceDto[]>("careers.catalogue", isCareerServiceArray)?.data ?? [],
  );
  const [orders, setOrders] = useState<CareerOrderDto[]>(() => {
    if (!user) return [];
    return (
      cacheGet<CareerOrderDto[]>(`careers.orders.${user.id}`, isCareerOrderArray)?.data ?? []
    );
  });

  const [selectedService, setSelectedService] = useState<CareerServiceDto | null>(null);
  const [targetRole, setTargetRole] = useState("");
  const [notes, setNotes] = useState("");
  const [cvFileId, setCvFileId] = useState("");
  const [userCvs, setUserCvs] = useState<CvFileDto[]>([]);
  const [orderBusy, setOrderBusy] = useState(false);

  const [checkoutOrder, setCheckoutOrder] = useState<CareerOrderDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setError(null);
    try {
      const cat = await apiClient.getCareerServices();
      setServices(cat.items);
      cacheSet("careers.catalogue", cat.items);

      if (user && user.role === "CANDIDATE") {
        setUserCvs(getUserCvs(user.id));
        const ord = await apiClient.getCareerOrders();
        setOrders(ord.items);
        cacheSet(`careers.orders.${user.id}`, ord.items);
      }
      markOnlineSync();
    } catch (err) {
      if (err instanceof ApiError && err.isNetworkError) {
        const cCat = cacheGet<CareerServiceDto[]>("careers.catalogue", isCareerServiceArray);
        if (cCat) setServices(cCat.data);
        if (user) {
          const cOrd = cacheGet<CareerOrderDto[]>(
            `careers.orders.${user.id}`,
            isCareerOrderArray,
          );
          if (cOrd) setOrders(cOrd.data);
        }
        markOfflineFallback(cCat?.cachedAt ?? null);
      } else {
        setError(err instanceof ApiError ? err.message : "Failed to load career services.");
      }
    }
  }, [user, markOnlineSync, markOfflineFallback]);

  useEffect(() => {
    void loadData();
  }, [loadData, retryTick]);

  const handleCreateOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedService) return;
    setOrderBusy(true);
    setError(null);
    try {
      const res = await apiClient.createCareerOrder({
        serviceId: selectedService.id,
        targetRole: targetRole.trim() || undefined,
        notes: notes.trim() || undefined,
        cvFileId: cvFileId || undefined,
        currency: selectedService.currency,
      });
      const next = [res.order, ...orders];
      setOrders(next);
      if (user) cacheSet(`careers.orders.${user.id}`, next);
      setSelectedService(null);
      setTargetRole("");
      setNotes("");
      setTab("orders");
      setCheckoutOrder(res.order);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to place career service order.");
    } finally {
      setOrderBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-heading text-lg font-bold text-[#14274E]">Career Services</h1>
        <p className="text-xs text-[#64748B]">
          ATS CVs, cover letters, LinkedIn optimisation, interview coaching &amp; counselling
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-1">
        <button
          type="button"
          onClick={() => setTab("catalogue")}
          className={`rounded-md py-2 text-sm font-semibold ${
            tab === "catalogue" ? "bg-[#14274E] text-[#FFFFFF]" : "text-[#64748B]"
          }`}
        >
          Services ({services.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("orders")}
          className={`rounded-md py-2 text-sm font-semibold ${
            tab === "orders" ? "bg-[#14274E] text-[#FFFFFF]" : "text-[#64748B]"
          }`}
        >
          My Orders ({orders.length})
        </button>
      </div>

      {error ? (
        <Alert variant="error" title="Error">
          {error}
        </Alert>
      ) : null}

      {tab === "catalogue" ? (
        services.length === 0 ? (
          <EmptyState
            icon={<Award className="h-6 w-6" />}
            title="Career catalogue unavailable"
            description="Retry when connectivity is restored."
            actionLabel="Retry"
            onAction={() => void loadData()}
          />
        ) : (
          <div className="space-y-3">
            {services.map((svc) => (
              <Card key={svc.id}>
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <Badge variant="navy" className="mb-1.5">
                        {formatEnumLabel(svc.category)}
                      </Badge>
                      <CardTitle>{svc.title}</CardTitle>
                    </div>
                    <span className="font-heading text-base font-bold text-[#D52D3A]">
                      {formatMinorCurrency(svc.priceMinor, svc.currency)}
                    </span>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-sm text-[#252B36]">{svc.description}</p>
                  <ul className="space-y-1 text-xs text-[#64748B]">
                    {svc.deliverables.map((item) => (
                      <li key={item} className="flex items-start gap-1.5">
                        <Check aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 text-[#14274E]" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="flex items-center justify-between border-t border-[#E2E8F0] pt-3">
                    <span className="text-xs font-medium text-[#64748B]">
                      Turnaround: {svc.turnaroundDays} working day(s)
                    </span>
                    {user?.role === "CANDIDATE" ? (
                      <Button
                        variant="accent"
                        size="sm"
                        onClick={() => setSelectedService(svc)}
                      >
                        Order Service
                      </Button>
                    ) : !user ? (
                      <Button variant="primary" size="sm" onClick={() => onNavigate("auth")}>
                        Sign In to Order
                      </Button>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )
      ) : !user || user.role !== "CANDIDATE" ? (
        <EmptyState
          icon={<Award className="h-6 w-6" />}
          title="Candidate Sign-In Required"
          description="Sign in with a Candidate account to view and pay for your career orders."
          actionLabel="Sign In"
          onAction={() => onNavigate("auth")}
        />
      ) : orders.length === 0 ? (
        <EmptyState
          icon={<Award className="h-6 w-6" />}
          title="No career service orders"
          description="Choose a service from the catalogue to get started."
          actionLabel="View Catalogue"
          onAction={() => setTab("catalogue")}
        />
      ) : (
        <div className="space-y-3">
          {orders.map((order) => (
            <Card key={order.id}>
              <CardContent className="space-y-2.5 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-heading text-sm font-semibold text-[#14274E]">
                      {order.serviceTitle ?? order.orderNumber}
                    </p>
                    <p className="text-xs text-[#64748B]">
                      Order {order.orderNumber} • {formatShortDate(order.createdAt)}
                    </p>
                  </div>
                  <span className="font-heading text-sm font-bold text-[#14274E]">
                    {formatMinorCurrency(order.amountMinor, order.currency)}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <StatusPill status={order.paymentStatus} label={`Pay: ${order.paymentStatus}`} />
                  <StatusPill
                    status={order.deliveryStatus}
                    label={`Delivery: ${formatEnumLabel(order.deliveryStatus)}`}
                  />
                </div>

                {order.targetRole ? (
                  <p className="text-xs text-[#64748B]">Target role: {order.targetRole}</p>
                ) : null}
                {order.deliveryNotes ? (
                  <p className="rounded bg-[#F3F5F8] p-2 text-xs text-[#252B36]">
                    Coach Notes: {order.deliveryNotes}
                  </p>
                ) : null}

                <div className="flex flex-wrap justify-end gap-2 pt-1">
                  {(() => {
                    const safeUrl = toSafeHttpUrl(order.deliverableUrl);
                    return safeUrl ? (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-[#14274E] px-3 py-1.5 text-xs font-medium text-[#14274E]"
                      >
                        <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
                        View Deliverable
                      </a>
                    ) : null;
                  })()}
                  {order.paymentStatus !== "PAID" ? (
                    <Button
                      variant="accent"
                      size="sm"
                      onClick={() => setCheckoutOrder(order)}
                    >
                      Pay &amp; Verify
                    </Button>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(selectedService)}
        onClose={() => setSelectedService(null)}
        title={selectedService?.title ?? "Order Service"}
        description={
          selectedService
            ? `${formatMinorCurrency(selectedService.priceMinor, selectedService.currency)} • ${selectedService.turnaroundDays} day(s)`
            : undefined
        }
      >
        <form onSubmit={(e) => void handleCreateOrder(e)} className="space-y-3">
          <Input
            label="Target Role / Industry"
            value={targetRole}
            onChange={(e) => setTargetRole(e.target.value)}
            placeholder="Senior FinTech Product Manager"
          />
          {userCvs.length > 0 ? (
            <Select
              label="Reference Existing CV (Optional)"
              value={cvFileId}
              onChange={(e) => setCvFileId(e.target.value)}
              placeholder="None selected"
              options={userCvs.map((cv) => ({
                value: cv.id,
                label: cv.originalFilename,
              }))}
            />
          ) : null}
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-[#14274E]">Brief &amp; Career Goals</label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Share target companies, career transition goals, or interview dates..."
              className="w-full rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#252B36] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14274E]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setSelectedService(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="accent" isLoading={orderBusy}>
              Create Order &amp; Checkout
            </Button>
          </div>
        </form>
      </Modal>

      {checkoutOrder ? (
        <CheckoutModal
          open={Boolean(checkoutOrder)}
          onClose={() => setCheckoutOrder(null)}
          title={`Checkout: ${checkoutOrder.orderNumber}`}
          entityType="CAREER_ORDER"
          entityId={checkoutOrder.id}
          defaultCurrency={checkoutOrder.currency}
          onVerified={() => {
            void loadData();
          }}
        />
      ) : null}
    </div>
  );
}
