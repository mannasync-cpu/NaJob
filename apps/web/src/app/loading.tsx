import { Skeleton, SkeletonCard } from "@/components/ui/client-ui";

export default function HomeLoading() {
  return (
    <div>
      <section className="border-b border-border bg-navy text-white">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
          <div className="max-w-3xl space-y-5">
            <div className="flex gap-2">
              <Skeleton className="h-6 w-48 rounded-full bg-white/15" />
              <Skeleton className="h-6 w-28 rounded-full bg-white/15" />
            </div>
            <Skeleton className="h-12 w-4/5 bg-white/15" />
            <Skeleton className="h-6 w-full max-w-2xl bg-white/10" />
            <div className="flex gap-3 pt-2">
              <Skeleton className="h-10 w-28 rounded-lg bg-crimson/70" />
              <Skeleton className="h-10 w-28 rounded-lg bg-white/25" />
            </div>
          </div>
          <Skeleton className="mt-8 h-24 w-full rounded-2xl bg-white/15" />
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="mb-6 space-y-2">
          <Skeleton className="h-7 w-56" />
          <Skeleton className="h-4 w-80" />
        </div>
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      </section>
    </div>
  );
}
