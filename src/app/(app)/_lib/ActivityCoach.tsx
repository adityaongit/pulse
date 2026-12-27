"use client"

import * as React from "react"
import Link from "next/link"
import { ChevronDown, ChevronUp } from "lucide-react"
import { cn } from "@/lib/utils"
import type { CoachActivity } from "@/server/coach/activity"
import { Mark } from "@/components/brand/Mark"
import { GLASS } from "@/components/shells/AppNav"

/** Pulse's mark in an indigo ring, as the coach's own empty state draws it. */
function CoachGlyph() {
  return (
    <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-linear-to-br from-insight-from to-insight-to p-px">
      <span className="grid size-full place-items-center rounded-full bg-background">
        <Mark className="size-3.5" />
      </span>
    </span>
  )
}

const ASK = "Ask Coach about this activity"

/**
 * The coach's pill on a workout, a night or a nap (activity-weightlifting-detail-top): "Analyzing…" while the coach reads
 * it, then its one-line take. The text opens a chat about this activity; the caret shows the whole take in place. With
 * `auto` off, or when there is no answer, it only offers to ask. The server keeps the take, so opening the page again
 * costs nothing. Pinned over the page's foot, clear of the round action. Render it with a `key` per activity.
 */
export function ActivityCoach({ activity: { kind, id }, auto }: { activity: CoachActivity; auto: boolean }) {
  const [text, setText] = React.useState<string | null>(null)
  const [waiting, setWaiting] = React.useState(auto)
  const [expanded, setExpanded] = React.useState(false)
  React.useEffect(() => {
    if (!auto) return
    const ctl = new AbortController()
    fetch("/api/coach/activity", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind, id }), signal: ctl.signal })
      .then(async (r) => (r.ok ? ((await r.json()) as { text?: string }).text?.trim() || null : null))
      .catch(() => null)
      .then((t) => {
        if (ctl.signal.aborted) return
        setText(t)
        setWaiting(false)
      })
    return () => ctl.abort()
  }, [kind, id, auto])
  const Caret = expanded ? ChevronDown : ChevronUp
  return (
    <div className="sticky bottom-[max(calc(env(safe-area-inset-bottom)+12px),24px)] z-20 mr-[68px] md:mr-0">
      <div className={cn(GLASS, "flex min-h-14 items-center gap-1 rounded-[28px] p-1")}>
        <Link
          href={`/coach?${kind}=${encodeURIComponent(id)}`}
          aria-label={text ? `Coach: ${text} Ask about this activity.` : waiting ? "Coach is analyzing this activity. Open the chat." : ASK}
          className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-[24px] py-1 pr-2 pl-1 outline-none transition-[scale] duration-150 ease-standard focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.98]"
        >
          <CoachGlyph />
          <span aria-hidden className={cn("min-w-0 flex-1 text-[15px] leading-5 font-medium text-pretty", waiting && "animate-pulse text-foreground-secondary motion-reduce:animate-none", text && !expanded && "line-clamp-2")}>
            {text ?? (waiting ? "Analyzing…" : ASK)}
          </span>
        </Link>
        {text && (
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={expanded ? "Collapse this activity analysis" : "Expand this activity analysis"}
            onClick={() => setExpanded((v) => !v)}
            className="grid size-11 shrink-0 place-items-center rounded-full text-foreground-secondary outline-none transition-[background-color] duration-150 ease-standard hover:bg-foreground/8 focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <Caret aria-hidden strokeWidth={2} className="size-5" />
          </button>
        )}
      </div>
    </div>
  )
}
