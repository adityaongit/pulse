"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Pencil, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { DAY, formatDay } from "@/lib/format"
import { forgetMemoriesAction, saveMemoryAction, setRememberAction } from "@/server/actions/coach"
import type { ActionResult } from "@/server/actions/journal"
import type { MemoryRow } from "@/server/coach/memory"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Switch } from "@/components/ui/switch"

const BODY = "text-[15px] leading-[22px] text-pretty text-foreground-secondary"
const HINT = "text-[13px] leading-[18px] text-pretty text-muted-foreground"
const FAILED: ActionResult = { ok: false, error: "Couldn’t reach Pulse. Try again." }

function Editor({ label, initial, pending, onSave, onCancel }: { label: string; initial: string; pending: boolean; onSave: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = React.useState(initial)
  const save = () => (!text.trim() || pending ? undefined : text.trim() === initial ? onCancel() : onSave(text.trim()))
  return (
    <form
      className="space-y-2 px-4 py-3"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <textarea
        autoFocus
        aria-label={label}
        value={text}
        maxLength={300}
        rows={2}
        placeholder="e.g. I take amoxicillin until 6 December"
        onChange={(e) => setText(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") onCancel()
          else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            save()
          }
        }}
        className="field-sizing-content block w-full resize-none rounded-lg border border-border bg-transparent px-3 py-2 text-[16px] leading-6 outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50 md:text-[15px]"
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="touch" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="secondary" size="touch" disabled={pending || !text.trim()}>
          Save
        </Button>
      </div>
    </form>
  )
}

export function Memory({ on, rows }: { on: boolean; rows: MemoryRow[] }) {
  const router = useRouter()
  const [pending, start] = React.useTransition()
  const [shown, setShown] = React.useOptimistic(on)
  /** The fact being reworded, or "new". */
  const [editing, setEditing] = React.useState<string | null>(null)
  const [doomed, setDoomed] = React.useState<MemoryRow | "all" | null>(null)
  const act = (p: () => Promise<ActionResult>, done: () => void, ok?: string) =>
    start(async () => {
      const r = await p().catch(() => FAILED)
      if (!r.ok) return void toast.error(r.error)
      done()
      if (ok) toast.success(ok)
      router.refresh()
    })
  const save = (text: string, id?: string) => act(() => saveMemoryAction({ id, text }), () => setEditing(null), "Saved.")
  const all = doomed === "all"

  return (
    <div className="mx-auto w-full max-w-[640px] space-y-6 pb-10">
      <Card className="flex-row items-center justify-between gap-4 px-4 py-3">
        <label htmlFor="coach-remember" className="min-w-0">
          <span className="block text-[15px] leading-[22px]">Let the coach remember things</span>
          <span className={HINT}>Facts you mention in a chat are kept on this server and used in later chats. Turn this off to stop adding and using them.</span>
        </label>
        <Switch
          id="coach-remember"
          checked={shown}
          disabled={pending}
          onCheckedChange={(v) =>
            start(async () => {
              setShown(v)
              const r = await setRememberAction(v).catch(() => FAILED)
              if (!r.ok) return void toast.error(r.error)
              router.refresh()
            })
          }
        />
      </Card>

      <div className="space-y-3">
        <p className={BODY}>
          {shown
            ? "Facts you said in a chat that the coach keeps for later chats. It sends them to your provider each time it answers."
            : "Remembering is off. The coach won’t add or use anything here until you turn it back on."}
        </p>
        {rows.length === 0 && editing !== "new" && <p className={BODY}>Nothing yet. Say something like “I’ve been unwell this week” in a chat and it appears here.</p>}
        {(rows.length > 0 || editing === "new") && (
          <Card className="gap-0 py-0">
            <ul className="divide-y divide-border">
              {rows.map((m) =>
                editing === m.id ? (
                  <li key={m.id}>
                    <Editor label={`Edit ${m.text}`} initial={m.text} pending={pending} onCancel={() => setEditing(null)} onSave={(text) => save(text, m.id)} />
                  </li>
                ) : (
                  <li key={m.id} className="flex items-start gap-1 py-1 pr-1 pl-4">
                    <div className="min-w-0 flex-1 py-2">
                      <p className="text-[15px] leading-5 break-words">{m.text}</p>
                      <p className={HINT}>
                        {m.state === "replaced" ? "Replaced" : m.state === "expired" ? "Expired" : m.until && `Until ${formatDay(m.until, DAY.full)}`}
                        {m.inUse && <span className="font-medium text-optimal-text">{m.until ? " · " : ""}In use</span>}
                      </p>
                    </div>
                    {/* A fact no longer in use says why and can't be edited back into service; delete stays. */}
                    {m.state === "active" && (
                      <Button type="button" variant="ghost" size="icon-touch" aria-label={`Edit ${m.text}`} disabled={pending} onClick={() => setEditing(m.id)} className="text-muted-foreground hover:text-foreground">
                        <Pencil aria-hidden strokeWidth={1.75} className="size-4" />
                      </Button>
                    )}
                    <Button type="button" variant="ghost" size="icon-touch" aria-label={`Delete ${m.text}`} disabled={pending} onClick={() => setDoomed(m)} className="text-muted-foreground hover:text-foreground">
                      <Trash2 aria-hidden strokeWidth={1.75} className="size-4" />
                    </Button>
                  </li>
                ),
              )}
              {editing === "new" && (
                <li>
                  <Editor label="Add something" initial="" pending={pending} onCancel={() => setEditing(null)} onSave={(text) => save(text)} />
                </li>
              )}
            </ul>
          </Card>
        )}
        <div className="flex flex-wrap gap-2">
          {editing !== "new" && (
            <Button type="button" variant="secondary" size="touch" disabled={pending} onClick={() => setEditing("new")}>
              <Plus aria-hidden />
              Add something
            </Button>
          )}
          {rows.length > 0 && (
            <Button type="button" variant="outline" size="touch" disabled={pending} onClick={() => setDoomed("all")}>
              Delete all memories
            </Button>
          )}
        </div>
      </div>

      <Dialog open={doomed !== null} onOpenChange={(o) => !o && !pending && setDoomed(null)}>
        <DialogContent showCloseButton={false} className="ring-1 ring-border">
          <DialogHeader>
            <DialogTitle>{all ? "Delete every memory?" : "Delete this memory?"}</DialogTitle>
            <DialogDescription className="break-words">{doomed === "all" ? "The coach forgets everything it remembers about you. This can’t be undone." : doomed?.text}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary" size="touch" disabled={pending} onClick={() => setDoomed(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="outline"
              size="touch"
              className="text-recovery-red-text"
              disabled={pending}
              aria-busy={pending || undefined}
              onClick={() => doomed && act(() => forgetMemoriesAction(doomed === "all" ? "all" : [doomed.id]), () => setDoomed(null), "Deleted.")}
            >
              {all ? "Delete memories" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
