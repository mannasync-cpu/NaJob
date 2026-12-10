"use client";

import type { CareerServiceDto } from "@xjobs/contracts";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { CareersHub } from "@/components/careers-hub";
import { apiRequest } from "@/lib/api-client";

export default function CareerOrderDetailPage() {
  const params = useParams<{ id: string }>();
  const [services, setServices] = useState<CareerServiceDto[]>([]);

  useEffect(() => {
    void apiRequest<{ items: CareerServiceDto[] }>("/api/v1/career-services")
      .then((res) => setServices(res.items))
      .catch(() => {});
  }, []);

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/careers" className="text-sm font-medium text-navy hover:underline">
            ← All Career Services
          </Link>
          <h1 className="mt-2 text-2xl font-bold text-navy">Career Service Order Tracker</h1>
        </div>
      </div>

      <Suspense fallback={<p className="text-sm text-slate">Loading order details...</p>}>
        <CareersHub initialServices={services} highlightedOrderId={params?.id} />
      </Suspense>
    </div>
  );
}
