import type { Metadata } from "next"
import { connection } from "next/server"
import { redirect } from "next/navigation"
import { currentUser } from "@/server/auth"
import { getDb } from "@/server/db"
import { getProfile } from "@/server/profile"
import { Onboarding } from "./Onboarding"
import { safeInternalPath } from "@/lib/internal-redirect"

export const metadata: Metadata = { title: "Your profile" }

/** First run `/onboarding` (U19): the (app) layout sends a signed-in user here until they have a profile. */
export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  await connection()
  const { next: requestedNext } = await searchParams
  const next = safeInternalPath(requestedNext)
  const user = await currentUser()
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`)
  const db = getDb()
  if (await getProfile(db, user.userId)) redirect(next)
  return <Onboarding next={next} />
}
