"use client"

import { Bluetooth } from "lucide-react"
import { connectStrap, disconnectStrap, useStrap, useStrapSupport } from "@/lib/live/strap"
import { Button } from "@/components/ui/button"

const NOTE = "text-[13px] leading-[18px] text-pretty text-muted-foreground"

/** Connects a heart-rate strap, says which one is on, or says plainly that this browser can't. `without`: what still works. */
export function StrapControl({ without }: { without: string }) {
  const supported = useStrapSupport()
  const strap = useStrap()
  if (supported === undefined) return null
  if (!supported) return <p className={NOTE}>This browser can’t connect to a heart-rate strap. Chrome or Edge on an Android phone or a computer can. {without}</p>
  if (strap.status === "live" || strap.status === "lost")
    return (
      <div className="flex min-h-11 items-center gap-3">
        <p role="status" className="min-w-0 flex-1 truncate text-[15px] leading-5 font-semibold">
          {strap.name ?? "Heart-rate strap"} <span className="font-normal text-muted-foreground">{strap.status === "live" ? "connected" : "lost, trying again…"}</span>
        </p>
        <Button variant="secondary" size="touch" onClick={disconnectStrap}>
          Disconnect
        </Button>
      </div>
    )
  return (
    <div className="space-y-2">
      <Button variant="secondary" size="touch" className="w-full" onClick={() => void connectStrap()} disabled={strap.status === "connecting"}>
        <Bluetooth aria-hidden strokeWidth={1.75} />
        {strap.status === "connecting" ? "Connecting…" : "Connect heart-rate strap"}
      </Button>
      {strap.error ? (
        <p role="alert" className="text-[13px] leading-[18px] font-medium text-recovery-red-text">
          {strap.error}
        </p>
      ) : (
        <p className={NOTE}>A Bluetooth strap, or a Fitbit band sharing its heart rate (Google Health, Connections). {without}</p>
      )}
    </div>
  )
}
