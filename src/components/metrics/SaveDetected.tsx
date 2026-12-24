"use client"

import { Dialog as DialogPrimitive } from "radix-ui"
import { toast } from "sonner"
import { saveWorkout } from "@/server/actions/workouts"
import type { DetectedItem } from "@/server/queries/types"
import { Button } from "@/components/ui/button"

const TYPE = { walk: "walking", run: "running", cardio: "other" } as const satisfies Record<DetectedItem["kind"], string>

/**
 * In a detected activity's note: keeps its window as a workout. Detection leaves out a window with a workout in it, so
 * the detected row goes once the day is scored again.
 */
export function SaveDetected({ item }: { item: DetectedItem }) {
  const save = async () => {
    const r = await saveWorkout({ type: TYPE[item.kind], start: Math.floor(item.start / 1000), end: Math.floor(item.end / 1000) }).catch(() => null)
    if (r?.ok) toast.success("Saved as a workout")
    else toast.error(r?.error ?? "Could not save the workout. Try again.")
  }
  return (
    <DialogPrimitive.Close asChild>
      <Button variant="outline-pill" className="mt-2 h-12 w-full text-[13px] font-bold tracking-[0.1em] uppercase" onClick={save}>
        Save as workout
      </Button>
    </DialogPrimitive.Close>
  )
}
