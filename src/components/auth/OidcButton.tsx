"use client"

import * as React from "react"
import { ArrowRight, LoaderCircle } from "lucide-react"
import { authClient } from "@/lib/auth-client"
import { INVITE_HEADER } from "@/lib/auth-constants"
import { safeInternalPath } from "@/lib/internal-redirect"
import { Button } from "@/components/ui/button"
import { AuthAlert } from "./AuthHero"

export function OidcButton({
  providerId,
  providerName,
  callbackURL,
  errorCallbackURL,
  newUserCallbackURL,
  invite,
  requestSignUp = false,
}: {
  providerId: string
  providerName: string
  callbackURL: string
  errorCallbackURL: string
  newUserCallbackURL?: string
  invite?: string
  requestSignUp?: boolean
}) {
  const [pending, setPending] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const start = async () => {
    setPending(true)
    setError(null)
    try {
      const { data, error: resultError } = await authClient.signIn.social(
        {
          provider: providerId,
          callbackURL: safeInternalPath(callbackURL),
          errorCallbackURL: safeInternalPath(errorCallbackURL, "/login?oidc=error"),
          ...(newUserCallbackURL && { newUserCallbackURL: safeInternalPath(newUserCallbackURL) }),
          ...(requestSignUp && { requestSignUp: true }),
        },
        invite ? { headers: { [INVITE_HEADER]: invite } } : undefined,
      )
      if (resultError) throw resultError
      if (data?.url) window.location.assign(data.url)
      else setError(`Couldn’t start sign-in with ${providerName}. Try again or ask whoever runs Pulse to check its OIDC setup.`)
    } catch {
      setError(`Couldn’t reach ${providerName}. Try again or ask whoever runs Pulse to check its OIDC setup.`)
      setPending(false)
    }
  }

  return (
    <div className="space-y-3">
      {error && <AuthAlert>{error}</AuthAlert>}
      <Button type="button" size="sheet" variant="secondary" className="w-full" onClick={start} disabled={pending} aria-busy={pending || undefined}>
        {pending ? <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" /> : <ArrowRight aria-hidden />}
        Continue with {providerName}
      </Button>
    </div>
  )
}

/** Starts an automatic OIDC login while leaving a server-rendered password fallback visible. */
export function AutoOidcRedirect({ href, passwordHref, providerName }: { href: string; passwordHref?: string; providerName: string }) {
  React.useEffect(() => {
    const timer = window.setTimeout(() => window.location.replace(href), 700)
    return () => window.clearTimeout(timer)
  }, [href])

  return (
    <div className="space-y-4">
      <p className="text-center text-[14px] leading-5 text-foreground-secondary">Redirecting to {providerName}…</p>
      {passwordHref && (
        <p className="text-center text-[13px] leading-[18px] text-muted-foreground">
          <a href={passwordHref} className="font-semibold text-foreground underline-offset-4 hover:underline">Use password instead</a>
        </p>
      )}
    </div>
  )
}
