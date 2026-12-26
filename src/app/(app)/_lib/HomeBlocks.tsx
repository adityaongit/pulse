import type { CSSProperties, ReactNode } from "react"
import { cn } from "@/lib/utils"
import { homeRows, type HomeLayout, type HomeModule } from "@/lib/homeLayout"

/** Sections that open with their own heading (or the week's banner) stand 32 px from the one above; the cards between, 12 px. */
const SPACED: ReadonlySet<HomeModule> = new Set(["myDay", "dashboard", "weekReview"])

/** Tonight's sleep and Energy Bank share a laptop row, where the later of the two stands; it takes the column's spare height. */
function DayColumn({ keys, modules }: { keys: HomeModule[]; modules: Partial<Record<HomeModule, ReactNode>> }) {
  const pair = [keys.indexOf("tonight"), keys.indexOf("energy")].sort((a, b) => a - b)
  const paired = pair[0] >= 0
  const n = keys.length - (paired ? 1 : 0)
  return (
    <div
      style={{ "--rows": n > 1 ? `repeat(${n - 1}, auto) 1fr` : "1fr" } as CSSProperties}
      className="grid grid-cols-1 gap-3 xl:h-full xl:grid-cols-2 xl:grid-rows-(--rows) xl:gap-4"
    >
      {keys.map((k, i) => (
        <div
          key={k}
          style={{ "--order": paired && i === pair[0] ? pair[1] : i } as CSSProperties}
          className={cn("grid min-w-0 grid-cols-1 xl:order-(--order)", !(paired && pair.includes(i)) && "xl:col-span-2", i > 0 && SPACED.has(k) && "mt-5")}
        >
          {modules[k]}
        </div>
      ))}
    </div>
  )
}

/** My Dashboard's column: the Strain & recovery chart, last, grows to the other column's foot (SYM4). */
function StatsColumn({ keys, modules }: { keys: HomeModule[]; modules: Partial<Record<HomeModule, ReactNode>> }) {
  return (
    <div className="flex flex-col gap-3 xl:h-full xl:gap-4">
      {keys.map((k, i) => (
        <div key={k} className={cn("grid min-w-0 grid-cols-1", k === "strainRecovery" && "xl:flex-1", i > 0 && SPACED.has(k) && "mt-5")}>
          {modules[k]}
        </div>
      ))}
    </div>
  )
}

/**
 * Home under its header: the dials, then the sections in the person's order (Edit Home). A section with nothing to show
 * on the day is left out. A laptop puts leading cards beside the dials and the two columns side by side (homeRows).
 */
export function HomeBlocks({ dials, layout, modules }: { dials: ReactNode; layout: HomeLayout; modules: Partial<Record<HomeModule, ReactNode>> }) {
  const { beside, rows } = homeRows(layout.order.filter((k) => modules[k] && !layout.hidden.includes(k)))
  return (
    <div className="max-md:-mt-2 md:pt-4 xl:pt-2">
      <div className={cn("flex flex-col gap-6", beside.length > 0 && "xl:grid xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] xl:items-center")}>
        {dials}
        {beside.length > 0 && (
          <div className="flex min-w-0 flex-col gap-3 xl:gap-4">
            {beside.map((k) => (
              <div key={k} className="min-w-0">
                {modules[k]}
              </div>
            ))}
          </div>
        )}
      </div>
      {rows.map((row) => {
        if ("full" in row)
          return (
            // The insights can dismiss themselves to nothing: no empty margin stays behind.
            <div key={row.full} className={cn("min-w-0 empty:hidden", SPACED.has(row.full) ? "mt-8 xl:mt-10" : "mt-6")}>
              {modules[row.full]}
            </div>
          )
        const [first, second] = row.columns
        const day = (keys: HomeModule[]) => !(keys.includes("dashboard") || keys.includes("strainRecovery"))
        const column = (keys: HomeModule[]) => (day(keys) ? <DayColumn keys={keys} modules={modules} /> : <StatsColumn keys={keys} modules={modules} />)
        return (
          <div
            key={first[0]}
            className={cn(
              SPACED.has(first[0]) ? "mt-8 xl:mt-10" : "mt-6",
              second && "xl:grid xl:gap-x-6",
              second && (day(first) ? "xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]" : "xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"),
            )}
          >
            <div className="min-w-0">{column(first)}</div>
            {second && <div className={cn("min-w-0", SPACED.has(second[0]) ? "max-xl:mt-8" : "max-xl:mt-3")}>{column(second)}</div>}
          </div>
        )
      })}
    </div>
  )
}
