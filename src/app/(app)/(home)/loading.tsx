import { connection } from "next/server"
import { currentUser } from "@/server/auth"
import { getDb } from "@/server/db"
import { dashboardKeys, homeLayout, journalHidden } from "@/server/queries/home"
import { HomeSkeleton } from "../_lib/skeletons"

export default async function Loading() {
  // Request time: the skeleton has the person's sections and one row per chosen My Dashboard metric, never a build-time list.
  await connection()
  const user = await currentUser()
  if (!user) return <HomeSkeleton stats={[]} />
  const db = getDb()
  const [stats, layout, hidden] = await Promise.all([dashboardKeys(db, user.userId), homeLayout(db, user.userId), journalHidden(db, user.userId)])
  return <HomeSkeleton stats={stats} layout={layout} journalHidden={hidden} />
}
