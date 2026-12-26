"use client"

import * as React from "react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

/**
 * Asks before something that can't be undone, or ends something. `onConfirm` returns an error to show, or nothing once
 * it is done; the dialog closes then.
 */
export function ConfirmDialog({ open, onOpenChange, title, body, confirm, pending: pendingLabel, danger, children, onConfirm }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  body: string
  confirm: string
  pending?: string
  danger?: boolean
  /** Between the text and the buttons: a field. */
  children?: React.ReactNode
  onConfirm: () => Promise<string | void> | void
}) {
  const [pending, setPending] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const change = (o: boolean) => {
    if (pending) return
    setError(null)
    onOpenChange(o)
  }
  const run = async (e: React.FormEvent) => {
    e.preventDefault()
    setPending(true)
    setError(null)
    const failed = await (async () => onConfirm())().catch(() => "That didn’t work. Check your connection and try again.")
    setPending(false)
    if (failed) setError(failed)
    else onOpenChange(false)
  }
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent showCloseButton={false} className="ring-1 ring-border">
        <form onSubmit={run} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{body}</DialogDescription>
          </DialogHeader>
          {children}
          {error && (
            <p role="alert" className="text-xs leading-4 font-medium text-recovery-red-text">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="secondary" size="touch" onClick={() => change(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" variant={danger ? "outline" : "default"} size="touch" className={cn(danger && "text-recovery-red-text")} disabled={pending}>
              {pending ? (pendingLabel ?? confirm) : confirm}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
