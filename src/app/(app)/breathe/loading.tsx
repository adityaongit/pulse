import { DetailShell } from "@/components/shells/DetailShell"
import { Skeleton } from "@/components/ui/skeleton"

export default function Loading() {
  return (
    <DetailShell
      loading
      title="Breathe"
      backHref="/health/stress"
      hero={<Skeleton className="my-4 size-54 rounded-full" />}
      primary={<Skeleton className="mx-auto h-96 w-full max-w-[640px] rounded-2xl" />}
    />
  )
}
