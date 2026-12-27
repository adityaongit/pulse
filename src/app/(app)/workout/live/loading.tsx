import { DetailShell } from "@/components/shells/DetailShell"
import { LiveSkeleton } from "./LiveSkeleton"

export default function Loading() {
  return <DetailShell loading title="Activity" backHref="/" primary={<LiveSkeleton />} />
}
