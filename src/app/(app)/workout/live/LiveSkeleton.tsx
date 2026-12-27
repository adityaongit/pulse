import { Skeleton } from "@/components/ui/skeleton"

export const LiveSkeleton = () => (
  <div aria-hidden className="mx-auto flex w-full max-w-[640px] flex-col items-center gap-6">
    <Skeleton className="h-16 w-44" />
    <Skeleton className="h-14 w-full rounded-full" />
    <Skeleton className="h-40 w-full rounded-2xl" />
  </div>
)
