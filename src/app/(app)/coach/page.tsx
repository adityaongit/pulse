import { randomUUID } from "node:crypto"
import { connection } from "next/server"
import { notFound } from "next/navigation"
import { providerOptions } from "@/server/coach/options"
import { activityQuestion, CoachActivity } from "@/server/coach/activity"
import { coachAccess, coachSetup, groupChats, listChats, loadChat } from "@/server/coach/store"
import { userCtx } from "@/server/queries/common"
import { DetailShell } from "@/components/shells/DetailShell"
import { coachSuggestions } from "@/server/coach/suggestions"
import { Coach, CoachBarActions } from "./Coach"
import { CoachViewport } from "@/components/shells/CoachViewport"
import { Consent, ProviderForm } from "./CoachSetup"

export const metadata = { title: "Coach" }

const FRAME = "xl:-ml-[144px] xl:has-data-[chats=closed]:pl-[76px] xl:has-data-[chats=open]:pl-[284px]"

type Params = { c?: string; q?: string; brief?: string; workout?: string; sleep?: string; nap?: string }

/** The activity a page's coach pill named (`?workout=`, `?sleep=` or `?nap=`), if any. */
function activityOf(p: Params): CoachActivity | null {
  const kind = (["workout", "sleep", "nap"] as const).find((k) => p[k])
  const r = kind && CoachActivity.safeParse({ kind, id: p[kind] })
  return r?.success ? r.data : null
}

export default async function CoachPage({ searchParams }: { searchParams: Promise<Params> }) {
  await connection()
  const ctx = await userCtx()
  const { db, userId, now, timeZone } = ctx
  if (!(await coachAccess(db, userId))) notFound()
  const [setup, { chats, next }, params] = await Promise.all([coachSetup(db, userId), listChats(db, userId), searchParams])

  const { c, q, brief } = params

  if (!setup.consent || !setup.provider)
    return (
      <div className={FRAME}>
        <DetailShell
          title="Coach"
          primary={
            <div className="mx-auto w-full max-w-[560px] pb-10">
              {!setup.consent ? (
                <Consent />
              ) : (
                <div className="space-y-4">
                  <h2 className="text-[22px] leading-7 font-bold text-balance">Connect your AI provider</h2>
                  <p className="text-[15px] leading-[22px] text-pretty text-foreground-secondary">The coach runs on your own account with a provider, so you pay them directly for what you use.</p>
                  <ProviderForm providers={providerOptions()} current={setup} />
                </div>
              )}
            </div>
          }
        />
      </div>
    )

  const saved = c && /^[\w-]{8,64}$/.test(c) ? await loadChat(db, userId, c) : null
  const id = saved ? c! : randomUUID()
  const suggestions = await coachSuggestions(ctx)
  // The brief and an activity's question are asked at once: their words are Pulse's own, never the link's.
  const activity = saved ? null : activityOf(params)
  const question = activity && (await activityQuestion(ctx, activity))
  const asked = question ?? (brief === "1" && !saved ? "Today's brief" : null)
  const groups = groupChats(chats, now, timeZone)
  const chatCount = groups.reduce((n, g) => n + g.chats.length, 0)
  return (
    <CoachViewport>
      <DetailShell
        contained
        title="Coach"
        action={<CoachBarActions chatCount={chatCount} chatOpen={(saved?.length ?? 0) > 0} />}
        primary={<Coach key={id} id={id} initial={saved ?? []} groups={groups} next={next} prefill={asked ?? (q ?? "").slice(0, 500)} auto={asked !== null} activity={question ? activity : null} suggestions={suggestions} />}
      />
    </CoachViewport>
  )
}
