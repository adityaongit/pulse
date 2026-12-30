import type { Metadata } from "next"
import Link from "next/link"
import { connection } from "next/server"
import { redirect } from "next/navigation"
import { cookies } from "next/headers"
import { signupMode, userCount } from "@/server/admin"
import { currentUser } from "@/server/auth"
import { getConfig } from "@/server/config"
import { getDb } from "@/server/db"
import { DemoSignIn } from "@/components/auth/AuthButtons"
import { LoginForm } from "@/components/auth/AuthForm"
import { AUTH_FOOTNOTE, AUTH_LINK, AuthHero } from "@/components/auth/AuthHero"
import { AuthShell } from "@/components/shells/AuthShell"
import { AutoOidcRedirect, OidcButton } from "@/components/auth/OidcButton"
import { OIDC_LOGOUT_COOKIE } from "@/lib/auth-constants"
import { safeInternalPath } from "@/lib/internal-redirect"

export const metadata: Metadata = { title: "Sign in" }

/**
 * Sign in `/login`. A real instance signs in with an email or username and a password (Google only feeds the data,
 * connected from inside), and links to sign-up while it is open (or points invitees to their link). A demo instance
 * offers the demo only.
 */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[]; oidc?: string | string[]; password?: string | string[] }> }) {
  await connection()
  const params = await searchParams
  const next = safeInternalPath(params.next)
  if (await currentUser()) redirect(next)
  const cfg = getConfig()
  const { dataSource } = cfg
  const oidcIssue = typeof params.oidc === "string" ? params.oidc : null
  const passwordFallback = params.password === "1"
  const logoutSuppression = (await cookies()).get(OIDC_LOGOUT_COOKIE)?.value === "1"

  if (dataSource !== "google") {
    return (
      <AuthShell
        actions={
          <>
            <DemoSignIn next={next} />
            <p className={AUTH_FOOTNOTE}>
              This server runs on generated data. To use your own, set up a Google OAuth client (see <span translate="no">docs/setup.md</span>).
            </p>
          </>
        }
      >
        <AuthHero title="Know when to push, and when to rest" body="Recovery, Strain and Sleep from your Fitbit Air, scored on your own server." />
      </AuthShell>
    )
  }

  const db = getDb()
  // A new server (no accounts) links to sign-up for its owner whatever the mode.
  const [mode, first] = await Promise.all([signupMode(db), userCount(db).then((n) => n === 0)])
  const canCreateAccount = (mode !== "closed" || first) && (
    cfg.oidc.allowPasswordLogin || cfg.oidc.autoProvision || (first && cfg.adminEmails.length > 0)
  )
  const shouldAutoLogin = cfg.oidc.enabled && cfg.oidc.autoLogin && !oidcIssue && !passwordFallback && !logoutSuppression
  const nextQuery = `next=${encodeURIComponent(next)}`
  const oidcError = oidcIssue === "unavailable"
    ? `${cfg.oidc.providerName} is unavailable right now. Try again later${cfg.oidc.allowPasswordLogin ? " or sign in with your password" : ""}.`
    : oidcIssue
      ? `Sign-in with ${cfg.oidc.providerName} was cancelled or failed. Try again${cfg.oidc.allowPasswordLogin ? " or use your password" : ""}.`
      : null
  return (
    <AuthShell>
      <AuthHero compact title="Welcome back" body="Sign in to see today’s Recovery, Strain and Sleep." />
      <div className="mt-8 space-y-5">
        {oidcError && <p role="alert" className="rounded-xl bg-recovery-red/10 px-4 py-3 text-[14px] leading-5 text-recovery-red-text">{oidcError}</p>}
        {shouldAutoLogin && (
          <AutoOidcRedirect
            href={`/oidc/start?${nextQuery}`}
            passwordHref={cfg.oidc.allowPasswordLogin ? `/login?password=1&${nextQuery}` : undefined}
            providerName={cfg.oidc.providerName}
          />
        )}
        {cfg.oidc.enabled && (
          <OidcButton
            providerId={cfg.oidc.providerId}
            providerName={cfg.oidc.providerName}
            callbackURL={next}
            errorCallbackURL={`/login?oidc=error&${nextQuery}`}
            newUserCallbackURL={`/onboarding?${nextQuery}`}
          />
        )}
        {cfg.oidc.enabled && cfg.oidc.allowPasswordLogin && <p className="text-center text-[12px] font-bold tracking-[0.1em] text-muted-foreground uppercase">or use your Pulse password</p>}
        {cfg.oidc.allowPasswordLogin && <LoginForm next={next} />}
        <p className={AUTH_FOOTNOTE}>
          {mode === "closed" && !first ? (
            "Your data stays on this server."
          ) : mode === "invite" && !first ? (
            "New to Pulse? Open the invite link you were sent."
          ) : !canCreateAccount ? (
            "Ask whoever runs this server to create an account for you."
          ) : (
            <>
              New to Pulse?{" "}
              <Link href={`/signup?${nextQuery}`} className={AUTH_LINK}>
                Create account
              </Link>
            </>
          )}
        </p>
      </div>
    </AuthShell>
  )
}
