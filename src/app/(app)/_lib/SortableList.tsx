"use client"

import * as React from "react"
import { Equal, Minus } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"

/** dashboard-customize-reorder: each row a card with its icon and caps name. */
export const CARD = "flex min-h-14 items-center gap-3 rounded-xl bg-foreground/[0.07] pl-4"
/** The same card as a button in the list of things to add. */
export const ADD_CARD = cn(CARD, "w-full pr-3 text-left transition-[background-color,scale] duration-150 ease-standard outline-none hover:bg-foreground/10 focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.98]")
export const NAME = "min-w-0 flex-1 text-[13px] leading-4 font-bold tracking-[0.1em] text-balance uppercase"
export const ICON = "grid size-5 shrink-0 place-items-center text-muted-foreground [&_svg]:size-5 [&_svg]:stroke-[1.75]"

const moveTo = <T,>(items: T[], from: number, to: number) => {
  const next = [...items]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

/** Set `.current` to the id of the control that takes focus after the next render: a removed row's button is gone, a moved handle has moved. */
export function useFocusNext(fallback?: React.RefObject<HTMLElement | null>) {
  const next = React.useRef<string | null>(null)
  React.useEffect(() => {
    if (next.current === null) return
    ;(document.getElementById(next.current) ?? fallback?.current)?.focus()
    next.current = null
  })
  return next
}

export type SortableListProps<K extends string> = {
  /** Prefixes the rows' control ids: `${id}-remove-${key}`, `${id}-move-${key}`. */
  id: string
  labelledBy: string
  /** What one row is, for the handle's description: "metric". */
  noun: string
  items: K[]
  setItems: (items: K[]) => void
  labelOf: (key: K) => string
  iconOf: (key: K) => React.ReactNode
  /** A small mark after the name. */
  noteOf?: (key: K) => React.ReactNode
  onRemove: (index: number) => void
  say: (status: string) => void
  focusNextRef: React.RefObject<string | null>
}

/** The shown items of a Home editor, in order: each dragged by its handle, or moved with the arrow keys on it, and removed with its minus. */
export function SortableList<K extends string>({ id, labelledBy, noun, items, setItems, labelOf, iconOf, noteOf, onRemove, say, focusNextRef }: SortableListProps<K>) {
  const [dragging, setDragging] = React.useState<K | null>(null)
  const list = React.useRef<HTMLUListElement>(null)

  const move = (from: number, to: number) => {
    if (to < 0 || to >= items.length || to === from) return
    setItems(moveTo(items, from, to))
    say(`${labelOf(items[from])} moved to position ${to + 1} of ${items.length}`)
  }
  // Pointer drag: the row follows the pointer over the other rows' midpoints.
  const drag = (key: K) => (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragging(key)
  }
  const dragMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragging || !list.current) return
    const rows = [...list.current.children] as HTMLElement[]
    const to = rows.findIndex((r) => e.clientY < r.getBoundingClientRect().top + r.offsetHeight / 2)
    move(items.indexOf(dragging), to === -1 ? items.length - 1 : to)
  }

  return (
    <>
      <p id={`${id}-reorder-help`} className="sr-only">
        Drag the handle, or press the up and down arrows on it, to move a {noun}.
      </p>
      <ul ref={list} aria-labelledby={labelledBy} className="mt-4 space-y-3">
        {items.map((key, i) => {
          const label = labelOf(key)
          return (
            <li key={key} className={cn(CARD, "transition-[scale,box-shadow] duration-150 ease-standard", dragging === key && "z-10 scale-[1.02] shadow-overlay")}>
              <span aria-hidden className={ICON}>
                {iconOf(key)}
              </span>
              <span className={NAME}>{label}</span>
              {noteOf?.(key)}
              {/* the reference app hides removal behind a swipe that members could not find; Pulse shows it (spec §11 CD2). */}
              <Button id={`${id}-remove-${key}`} variant="ghost" size="icon-touch" aria-label={`Remove ${label}`} onClick={() => onRemove(i)} className="text-foreground-secondary hover:text-foreground">
                <span className="grid size-6 place-items-center rounded-full ring-1 ring-current">
                  <Minus className="size-3.5" strokeWidth={2.25} />
                </span>
              </Button>
              <Button
                id={`${id}-move-${key}`}
                variant="ghost"
                size="icon-touch"
                aria-label={`Reorder ${label}, position ${i + 1} of ${items.length}`}
                aria-describedby={`${id}-reorder-help`}
                onPointerDown={drag(key)}
                onPointerMove={dragMove}
                onPointerUp={() => setDragging(null)}
                onPointerCancel={() => setDragging(null)}
                onKeyDown={(e) => {
                  const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0
                  if (!by) return
                  e.preventDefault()
                  move(i, i + by)
                  focusNextRef.current = `${id}-move-${key}`
                }}
                className="cursor-grab touch-none text-foreground active:cursor-grabbing"
              >
                <Equal aria-hidden strokeWidth={2} className="size-6" />
              </Button>
            </li>
          )
        })}
      </ul>
    </>
  )
}
