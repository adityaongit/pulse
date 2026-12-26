import * as React from "react"

/** Keeps the screen on while `active`, where the browser can. The system drops the lock with the tab, so it is asked for again on return. */
export function useWakeLock(active: boolean) {
  React.useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return
    let lock: WakeLockSentinel | null = null
    let on = true
    const ask = async () => {
      if (document.visibilityState !== "visible") return
      const next = await navigator.wakeLock.request("screen").catch(() => null) // Refused on low battery.
      if (on) lock = next
      else void next?.release()
    }
    void ask()
    document.addEventListener("visibilitychange", ask)
    return () => {
      on = false
      document.removeEventListener("visibilitychange", ask)
      void lock?.release()
    }
  }, [active])
}
