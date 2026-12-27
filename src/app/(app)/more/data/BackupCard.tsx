"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Download, Upload } from "lucide-react"
import { toast } from "sonner"
import { BACKUP_MAX_BYTES, BACKUP_MAX_GZIP_BYTES, TOO_BIG } from "@/lib/backup"
import { restoreBackupAction } from "@/server/actions/backup"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`

/** Downloads a backup, or picks one, asks, and restores it. The file is gzipped here so it fits a Server Action. */
export function BackupCard() {
  const router = useRouter()
  const input = React.useRef<HTMLInputElement>(null)
  const [file, setFile] = React.useState<File | null>(null)
  const [pending, start] = React.useTransition()

  const restore = (picked: File) =>
    start(async () => {
      const r = await (async () => {
        if (picked.size > BACKUP_MAX_BYTES) return { ok: false as const, error: TOO_BIG }
        const gz = await new Response(picked.stream().pipeThrough(new CompressionStream("gzip"))).blob()
        if (gz.size > BACKUP_MAX_GZIP_BYTES) return { ok: false as const, error: TOO_BIG }
        const form = new FormData()
        form.set("file", new File([gz], "backup.json.gz"))
        return restoreBackupAction(form)
      })().catch(() => ({ ok: false as const, error: "Couldn’t reach Pulse. Try again." }))
      setFile(null)
      if (!r.ok) return void toast.error(r.error)
      const { skipped, recorded } = r.data
      const left = [
        recorded > 0 && `${plural(recorded, "workout", "workouts")} recorded on your phone can’t be brought over.`,
        skipped > 0 && `${plural(skipped, "item", "items")} couldn’t be used and ${skipped === 1 ? "was" : "were"} left out.`,
      ].filter(Boolean)
      toast.success("Backup restored", { description: ["Your scores are being worked out again.", ...left].join(" "), ...(left.length > 0 && { duration: 15_000 }) })
      router.refresh()
    })

  return (
    <>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button asChild variant="secondary" size="touch" className="w-full">
          <a href="/export/backup" download>
            <Download aria-hidden />
            Back up
          </a>
        </Button>
        <Button type="button" variant="secondary" size="touch" className="w-full" disabled={pending} onClick={() => input.current?.click()}>
          <Upload aria-hidden />
          Restore
        </Button>
      </div>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        aria-label="Backup file"
        className="hidden"
        onChange={(e) => {
          setFile(e.currentTarget.files?.[0] ?? null)
          e.currentTarget.value = "" // so the same file can be picked again
        }}
      />
      <Dialog open={file !== null} onOpenChange={(open) => !open && !pending && setFile(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Restore a backup?</DialogTitle>
            <DialogDescription>
              Pulse adds <span className="break-all">{file?.name}</span> to your account: your profile, dashboard and settings are replaced by the backup’s, and its journal,
              logs, workouts and coach chats are added. Where both have an answer or a note for a day, the backup’s is kept. Then your scores are worked out again.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary" size="touch" disabled={pending} onClick={() => setFile(null)}>
              Cancel
            </Button>
            <Button type="button" size="touch" disabled={pending} onClick={() => file && restore(file)}>
              {pending ? "Restoring…" : "Restore"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
