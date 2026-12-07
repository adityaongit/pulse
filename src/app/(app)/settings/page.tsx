import { connection } from "next/server"
import { isAdmin } from "@/server/admin"
import { getConfig } from "@/server/config"
import { currentUser, DEMO_EMAIL } from "@/server/auth"
import { avatarSrc, connectedGoogleEmail } from "@/server/avatar"
import { providerLabel, providerOptions } from "@/server/coach/options"
import { autoAnalysis } from "@/server/coach/activity"
import { coachAccess, coachSetup } from "@/server/coach/store"
import { listOAuthGrants } from "@/server/mcp/oauth"
import { listTokens } from "@/server/mcp/tokens"
import { pushPublicKey } from "@/server/push"
import { userCtx } from "@/server/queries/common"
import { CoachSettings } from "../coach/CoachSettings"
import { getTargetInputs } from "@/server/queries/nutrition"
import { getSettings } from "@/server/queries/settings"
import { getGoals, getPlan } from "@/server/targets"
import { oidcAccountState } from "@/server/oidc"
import { DetailShell } from "@/components/shells/DetailShell"
import { OAuthToast } from "./SettingsClient"
import { SettingsView } from "./SettingsView"
import { TargetSettings } from "./TargetSettings"

/** From 1280 px the app nav stays the 88 px rail (AppNav) and the sections panel sits beside it: the coach's frame (coach/page.tsx), keyed on `data-settings`. */
const FRAME = "xl:-ml-[144px] xl:has-data-[settings=closed]:pl-[76px] xl:has-data-[settings=open]:pl-[284px]"

/** The request time; relative sync ages are computed against it on the server. */
const requestTime = () => Date.now()

export const metadata = { title: "Settings" }

/** Settings `/settings` (spec §7.14, journeys 9 and 10). Google's callback lands here with `?oauth=`. */
export default async function SettingsPage({ searchParams }: PageProps<"/settings">) {
  await connection()
  const { s } = await searchParams
  const ctx = await userCtx()
  const [vm, user, avatar, googleEmail, coach, coachState, tokens, grants, goals, plan, nutrition, analyze, oidc] = await Promise.all([
    getSettings(ctx),
    currentUser(),
    avatarSrc(ctx.db, ctx.userId),
    connectedGoogleEmail(ctx.db, ctx.userId),
    coachAccess(ctx.db, ctx.userId),
    coachSetup(ctx.db, ctx.userId),
    listTokens(ctx.db, ctx.userId),
    listOAuthGrants(ctx.db, ctx.userId),
    getGoals(ctx.db, ctx.userId),
    getPlan(ctx.db, ctx.userId),
    getTargetInputs(ctx),
    autoAnalysis(ctx.db, ctx.userId),
    oidcAccountState(ctx.db, ctx.userId, getConfig()),
  ])
  // Same rule as the admin gate: only a Google instance has an admin panel.
  const admin = getConfig().dataSource === "google" && (await isAdmin(ctx.db, ctx.userId))
  return (
    <div className={FRAME}>
    <DetailShell
      title="Settings"
      primary={
        <>
          <OAuthToast />
          <SettingsView
            initial={typeof s === "string" ? s : null}
            vm={vm}
            now={requestTime()}
            pushKey={pushPublicKey()}
            tokens={tokens}
            grants={grants}
            targets={<TargetSettings goals={goals} plan={plan} custom={nutrition.custom} basis={nutrition.basis} />}
            coach={coach && <CoachSettings setup={coachState} providers={providerOptions()} providerLabel={providerLabel(coachState.provider)} notifications={pushPublicKey() !== null} analyze={analyze} />}
            account={{
              email: user?.email ?? null,
              name: user?.name ?? null,
              username: user?.username ?? null,
              demo: user?.email === DEMO_EMAIL,
              avatar,
              customPhoto: avatar?.startsWith("/avatar?") ?? false,
              googleEmail,
              admin,
              oidc,
            }}
          />
        </>
      }
    />
    </div>
  )
}
