"use client"

import * as React from "react"
import Link from "next/link"
import { CalendarDays, Ellipsis, HeartPulse, Pencil, Trash2 } from "lucide-react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { deleteWorkout, renameWorkout } from "@/server/actions/workouts"
import { ConfirmDialog } from "@/components/shells/ConfirmDialog"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, MENU_ITEM, MENU_PANEL } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"

/**
 * The activity's "..." (activity-weightlifting-detail-top): the day's Strain and the heart-rate settings its zones come from. `own`: a
 * workout made in Pulse, which can be renamed and deleted here; a synced one can only be changed in Fitbit.
 */
export function ActivityMenu({ strainHref, settingsHref, own }: { strainHref: string; settingsHref: string; own: { id: string; name: string } | null }) {
  const router = useRouter()
  const [ask, setAsk] = React.useState<"rename" | "delete" | null>(null)
  const [title, setTitle] = React.useState("")
  const close = () => setAsk(null)
  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-touch" aria-label="More for this activity" className="text-foreground hover:bg-foreground/8">
            <Ellipsis aria-hidden strokeWidth={2} className="size-6" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={8} className={cn(MENU_PANEL, "w-auto min-w-64")}>
          <DropdownMenuItem asChild className={MENU_ITEM}>
            <Link href={strainHref}>
              <CalendarDays aria-hidden strokeWidth={1.75} className="size-5 text-foreground-secondary" />
              Strain for this day
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild className={MENU_ITEM}>
            <Link href={settingsHref}>
              <HeartPulse aria-hidden strokeWidth={1.75} className="size-5 text-foreground-secondary" />
              Heart-rate settings
            </Link>
          </DropdownMenuItem>
          {own && (
            <>
              <DropdownMenuItem
                className={MENU_ITEM}
                onSelect={() => {
                  setTitle(own.name)
                  setAsk("rename")
                }}
              >
                <Pencil aria-hidden strokeWidth={1.75} className="size-5 text-foreground-secondary" />
                Rename
              </DropdownMenuItem>
              <DropdownMenuItem className={cn(MENU_ITEM, "text-recovery-red-text")} onSelect={() => setAsk("delete")}>
                <Trash2 aria-hidden strokeWidth={1.75} className="size-5 text-recovery-red-text" />
                Delete
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {own && (
        <>
          <ConfirmDialog
            open={ask === "rename"}
            onOpenChange={close}
            title="Rename activity"
            body="The name shows in your activities and reports."
            confirm="Save"
            pending="Saving…"
            onConfirm={async () => {
              const r = await renameWorkout({ id: own.id, title })
              return r.ok ? undefined : r.error
            }}
          >
            <Input aria-label="Name" autoComplete="off" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} className="h-11 text-base" />
          </ConfirmDialog>
          <ConfirmDialog
            open={ask === "delete"}
            onOpenChange={close}
            title="Delete activity?"
            body="This deletes the activity from Pulse, and its day is scored again without it. It can’t be undone."
            confirm="Delete"
            pending="Deleting…"
            danger
            onConfirm={async () => {
              const r = await deleteWorkout({ id: own.id })
              if (!r.ok) return r.error
              toast.success("Activity deleted")
              router.replace(strainHref)
              router.refresh()
            }}
          />
        </>
      )}
    </>
  )
}
