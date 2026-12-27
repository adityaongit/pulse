import { DetailShell } from "@/components/shells/DetailShell"
import { Skeleton } from "@/components/ui/skeleton"

/** Coach memory: the header at once, list-row bars while the facts load. */
export default function Loading() {
  return (
    <DetailShell
      loading
      title="What the coach remembers"
      backHref="/settings?s=coach"
      primary={
        <div aria-hidden className="mx-auto flex w-full max-w-[640px] flex-col gap-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-12 w-full rounded-xl" />
          ))}
        </div>
      }
    />
  )
}
