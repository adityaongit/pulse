"use client"

import * as React from "react"
import Link from "next/link"
import { Check } from "lucide-react"
import { cn } from "@/lib/utils"
import { CARD_MATERIAL } from "@/components/ui/card"
import { dismissedInsights, saveDismissed } from "./insightCookie"

export type HomeInsightItem = { key: string; title: string; body: string; href: string }

const readCookie = (name: string) => (typeof document === "undefined" ? undefined : document.cookie.split("; ").find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1))

/**
 * Home's coach card [latest-home-top-1], [latest-home-top-3]: an opaque card with a title and body that opens its
 * screen, and the reference app's check-over-count pill at the right. With several cards a second card peeks out
 * underneath; the tick dismisses the card shown for the day and the count is what is left. Every card sits in the same
 * grid cell, so the box keeps the tallest card's height. `cookie` names the day's dismissals.
 */
export function HomeInsight({ items: all, cookie }: { items: HomeInsightItem[]; cookie: string }) {
  const [dismissed, setDismissed] = React.useState(() => dismissedInsights(readCookie(cookie)))
  const items = all.filter((it) => !dismissed.includes(it.key))
  const n = items.length
  if (!n) return null
  const dismiss = () => {
    const keys = [...dismissed, items[0].key]
    setDismissed(keys)
    saveDismissed(cookie, keys)
  }
  const several = n > 1
  return (
    <section aria-label="Insights" aria-roledescription={several ? "carousel" : undefined} className={cn("relative", several && "pb-2")}>
      {several && <div aria-hidden className="absolute inset-x-5 bottom-0 h-8 rounded-b-2xl bg-card/60" />}
      {/* the reference app's card: text inset 20 px, the counter pill 8 px from the top and right corner [latest-home-top-1..3] (spec §11 F6). */}
      <div className={cn(CARD_MATERIAL, "relative p-5 pr-12 xl:p-6 xl:pr-14")}>
        <div className="grid">
          {items.map((it, k) => (
            <div
              key={it.key}
              aria-hidden={k !== 0}
              inert={k !== 0}
              aria-roledescription={several ? "slide" : undefined}
              aria-label={several ? `${k + 1} of ${n}` : undefined}
              className={cn(
                "col-start-1 row-start-1 transition-opacity duration-150 ease-standard",
                k === 0 ? "opacity-100" : "pointer-events-none opacity-0"
              )}
            >
              <Link href={it.href} className="block space-y-0.5 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                <span className="block text-base leading-[22px] font-medium text-balance">{it.title}</span>
                <span className="block max-w-[65ch] text-[15px] leading-5 text-pretty text-foreground/85">{it.body}</span>
              </Link>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label={`Dismiss this insight (${n} left)`}
          className="absolute top-2 right-2 flex h-12 w-6 flex-col items-center justify-center gap-1 rounded-lg bg-foreground/8 text-foreground transition-[background-color,scale] duration-150 ease-standard outline-none after:absolute after:-inset-x-2.5 after:-inset-y-0.5 hover:bg-foreground/12 focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.96]"
        >
          <Check aria-hidden className="size-4" strokeWidth={2.25} />
          <span className="font-numeric text-[13px] leading-4 font-semibold text-foreground-secondary tabular-nums">{n}</span>
        </button>
      </div>
    </section>
  )
}
