"use client"

import { Timer } from "lucide-react"
import { useRouter } from "next/navigation"
import { useRecording } from "@/lib/live/recorder"
import { openSheet } from "@/components/shells/SheetTrigger"

/** "Start activity", or the way back to the one being recorded. */
export function useStartActivity() {
  const router = useRouter()
  return useRecording()
    ? { label: "Resume activity", onSelect: () => router.push("/workout/live") }
    : { label: "Start activity", onSelect: () => openSheet("start-activity") }
}

export function StartActivityButton({ className }: { className?: string }) {
  const { label, onSelect } = useStartActivity()
  return (
    <button type="button" data-sheet="start-activity" className={className} onClick={onSelect}>
      <Timer aria-hidden className="size-5" strokeWidth={2} />
      {label}
    </button>
  )
}
