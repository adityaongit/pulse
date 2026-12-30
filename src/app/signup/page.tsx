import type { Metadata } from "next"
import Link from "next/link"
import { connection } from "next/server"
import { redirect } from "next/navigation"
import { inviteValid, signupMode, userCount } from "@/server/admin"
import { currentUser } from "@/server/auth"
import { getConfig } from "@/server/config"
import { getDb } from "@/server/db"
import { SignupForm } from "@/components/auth/AuthForm"
import { OidcButton } from "@/components/auth/OidcButton"
import { AUTH_FOOTNOTE, AUTH_LINK } from "@/components/auth/AuthHero"
import { AuthShell } from "@/components/shells/AuthShell"
import { safeInternalPath } from "@/lib/internal-redirect"

// The invite token is in this page's URL: never send it on as a Referer.
export const metadata: Metadata = { title: "Create account", referrer: "no-referrer" }

/**
 * Create an account `/signup`. Closed on a demo instance. Otherwise by the sign-up mode (admin panel, else SIGNUP):
 * open shows the form; invite-only needs `?invite=` from an admin's link; closed goes back to sign-in. A new server
 * (no accounts yet) shows the form for its owner, whose ADMIN_EMAILS address needs no invite then, and only then
 * (auth.ts checks it).
 */
export default async function SignupPage({ searchParams }: { searchParams: Promise<{ invite?: string; next?: string; oidc?: string }> }) {
  await connection()
  const { invite, next: requestedNext, oidc: oidcIssue } = await searchParams
  const next = safeInternalPath(requestedNext)
  if (await currentUser()) redirect(next)
  const { dataSource, adminEmails } = getConfig()
  const config = getConfig()
  if (dataSource !== "google") redirect(`/login?next=${encodeURIComponent(next)}`)
  const db = getDb()
  const [mode, first] = await Promise.all([signupMode(db), userCount(db).then((n) => n === 0)])
  const valid = mode === "invite" && !!invite && (await inviteValid(db, invite))
  const canCreateOidc = config.oidc.enabled && (
    (first && adminEmails.length > 0) ||
    (config.oidc.autoProvision && (mode === "open" || (mode === "invite" && valid)))
  )

  const signIn = (
    <p className={AUTH_FOOTNOTE}>
      Already have an account?{" "}
      <Link href={`/login?next=${encodeURIComponent(next)}`} className={AUTH_LINK}>
        Sign in
      </Link>
    </p>
  )
  // No hero: on a phone the four fields and the button fit above the keyboard's fold.
  const heading = (title: string, body: string) => (
    <>
      <h1 className="text-[28px] leading-[34px] font-bold tracking-[-0.02em] text-balance">{title}</h1>
      <p className="mt-2 text-[16px] leading-6 text-pretty text-foreground-secondary">{body}</p>
    </>
  )
  const notice = (title: string, body: string) => (
    <AuthShell align="top">
      {heading(title, body)}
      <div className="mt-7">{signIn}</div>
    </AuthShell>
  )

  if (first && mode !== "open" && adminEmails.length === 0)
    return notice("Set up an admin first", "Add your email to ADMIN_EMAILS in this server’s .env and restart it, then create your account here.")
  if (!first && mode === "closed") redirect("/login")
  if (!first && mode === "invite" && !valid && config.oidc.allowPasswordLogin)
    return invite
      ? notice("This invite has expired", "The link was already used, has expired or was revoked. Ask whoever runs this server for a new one.")
      : notice("Pulse here is invite-only", "Ask whoever runs this server for an invite link.")

  if (!config.oidc.allowPasswordLogin && !canCreateOidc)
    return notice(
      "OIDC sign-up isn’t available",
      config.oidc.enabled && !config.oidc.autoProvision
        ? "Ask whoever runs this server to enable OIDC auto-provisioning or link your existing Pulse account."
        : "Ask whoever runs this server to open sign-up or send you a current invite link.",
    )

  const errorQuery = new URLSearchParams({ oidc: "error", next })
  if (valid && invite) errorQuery.set("invite", invite)
  const onboardingURL = `/onboarding?next=${encodeURIComponent(next)}`

  return (
    <AuthShell align="top">
      {heading(
        "Create your account",
        first && mode !== "open" ? "This server has no accounts yet. Use the admin email set in ADMIN_EMAILS." : "Your data stays on this server, visible only to you.",
      )}
      <div className="mt-7 space-y-5 pb-[max(env(safe-area-inset-bottom),24px)]">
        {oidcIssue && (
          <p role="alert" className="rounded-xl bg-recovery-red/10 px-4 py-3 text-[14px] leading-5 text-recovery-red-text">
            Sign-up with {config.oidc.providerName} was cancelled or failed. Try again.
          </p>
        )}
        {canCreateOidc && (
          <OidcButton
            providerId={config.oidc.providerId}
            providerName={config.oidc.providerName}
            callbackURL={onboardingURL}
            newUserCallbackURL={onboardingURL}
            errorCallbackURL={`/signup?${errorQuery.toString()}`}
            invite={valid ? invite : undefined}
            requestSignUp
          />
        )}
        {canCreateOidc && config.oidc.allowPasswordLogin && <p className="text-center text-[12px] font-bold tracking-[0.1em] text-muted-foreground uppercase">or create an account with a password</p>}
        {config.oidc.allowPasswordLogin && <SignupForm invite={valid ? invite : undefined} next={next} />}
        {signIn}
      </div>
    </AuthShell>
  )
}
