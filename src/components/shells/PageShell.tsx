import { cn } from "@/lib/utils"
import { ConnectionBanner } from "@/components/metrics/ConnectionBanner"
import { COLUMN_WIDTH } from "./column"
import type { DateSwitcherProps } from "./DateSwitcher"
import { HomeHeader, type HeaderRings } from "./HomeHeader"
import { PageEnter } from "./PageEnter"
import { TitleHeader } from "./TopBar"

/** The content column (spec §2.5, §4.5). */
export const CONTENT_COLUMN = cn(
  "mx-auto w-full min-w-0 px-4 pt-2 transition-opacity duration-150 ease-standard md:px-6 xl:px-8 xl:pt-4 in-data-day-loading:opacity-60",
  COLUMN_WIDTH
)

export type PageShellProps = {
  /** The page's h1, shown centred in the header (Home's is visually hidden). */
  title: string
  /** Under the title (Journal). Home's header always carries the date pill. */
  dateSwitcher?: DateSwitcherProps
  /** Right-aligned on the first row of content (never in the header). */
  actions?: React.ReactNode
  layout?: "stack" | "home" | "grid-2"
  /** For `layout="home"`: the day's scores for the collapsing header's ring row (spec §4.3). */
  rings?: HeaderRings
  /** A route's loading.tsx: the skeleton is aria-hidden, so this says "Loading…" to screen readers instead. */
  loading?: boolean
  children?: React.ReactNode
}

/** The sr-only status a loading shell carries (spec §5.19): skeleton bars are hidden from assistive tech. */
export const LoadingStatus = ({ title }: { title: string }) => (
  <p role="status" className="sr-only">
    {title.trim() ? `Loading ${title}…` : "Loading…"}
  </p>
)

/** Tab roots: Home, Health, Journal, More (spec §4.5). */
export function PageShell({ title, dateSwitcher, actions, layout = "stack", rings, loading, children }: PageShellProps) {
  return (
    <div>
      {layout === "home" ? <HomeHeader rings={rings} /> : <TitleHeader title={title} dateSwitcher={dateSwitcher} />}
      <PageEnter className={CONTENT_COLUMN} aria-busy={loading || undefined}>
        {loading && <LoadingStatus title={title} />}
        {/* Home's top row pulls itself up under the header (-mt-2), so the banner keeps 24 px above the wordmark. */}
        <ConnectionBanner className={layout === "home" ? "mb-8 xl:mb-6" : "mb-4 xl:mb-6"} />
        {actions && <div className="mb-4 flex justify-end gap-2">{actions}</div>}
        <div className={cn(layout === "grid-2" ? "grid grid-cols-1 gap-3 md:grid-cols-2 xl:gap-4" : "flex flex-col gap-8 xl:gap-10")}>{children}</div>
      </PageEnter>
    </div>
  )
}
