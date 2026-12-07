"use client"

import * as React from "react"
import { LoaderCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { safeInternalPath } from "@/lib/internal-redirect"

/** True from the click until the page is left; reset when the browser restores this page from its back-forward cache. */
function usePending() {
  const [pending, setPending] = React.useState(false)
  React.useEffect(() => {
    const reset = (e: PageTransitionEvent) => e.persisted && setPending(false)
    window.addEventListener("pageshow", reset)
    return () => window.removeEventListener("pageshow", reset)
  }, [])
  return [pending, () => setPending(true)] as const
}

const Spinner = () => <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" strokeWidth={2.25} />


/** "Continue with demo data": posts to /login/demo, which sets a demo session and returns to a safe requested page. */
export function DemoSignIn({ next = "/" }: { next?: string }) {
  const [pending, start] = usePending()
  return (
    <form method="post" action={`/login/demo?next=${encodeURIComponent(safeInternalPath(next))}`} onSubmit={start}>
      <Button type="submit" size="sheet" disabled={pending} aria-busy={pending || undefined} className="normal-case tracking-normal text-[16px]">
        {pending && <Spinner />}
        {pending ? "Loading demo…" : "Continue with demo data"}
      </Button>
    </form>
  )
}
