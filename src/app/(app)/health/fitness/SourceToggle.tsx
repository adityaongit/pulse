import type { Vo2Source } from "@/core/algorithms/cooper"
import { cn } from "@/lib/utils"
import { CAPTION } from "@/components/metrics/primitives"
import { setVo2SourceAction } from "@/server/actions/profile"

const OPTIONS: { value: Vo2Source; label: string }[] = [
  { value: "fitbit", label: "Fitbit" },
  { value: "cooper", label: "Cooper estimate" },
]

/**
 * Fitness › VO2 max source. Fitbit stays the default; Cooper is opt-in. A plain form posts the choice and the action
 * revalidates both screens, so this works before hydration too.
 */
export function SourceToggle({ source }: { source: Vo2Source }) {
  return (
    <form action={setVo2SourceAction} className="mx-auto flex w-full max-w-sm flex-col items-center gap-2">
      <div role="group" aria-label="VO2 max source" className="grid w-full grid-cols-2 gap-1 rounded-[14px] bg-field p-1">
        {OPTIONS.map((o) => (
          <button
            key={o.value}
            type="submit"
            name="source"
            value={o.value}
            aria-pressed={source === o.value}
            className={cn(
              "h-10 rounded-[10px] text-[14px] font-semibold transition-[background-color,color,scale] duration-150 ease-standard select-none active:scale-[0.98]",
              source === o.value ? "bg-foreground text-background" : "text-foreground-secondary hover:text-foreground",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
      <p className={cn(CAPTION, "text-center")}>
        {source === "cooper"
          ? "Estimated from your fastest run in the last 90 days. Runs under 10 minutes are left out."
          : "Fitbit’s own value, from runs or resting heart rate."}
      </p>
    </form>
  )
}
