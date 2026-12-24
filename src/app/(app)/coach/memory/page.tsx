import { connection } from "next/server"
import { notFound } from "next/navigation"
import { getMemories, memoryRows } from "@/server/coach/memory"
import { coachAccess } from "@/server/coach/store"
import { todayOf, userCtx } from "@/server/queries/common"
import { DetailShell } from "@/components/shells/DetailShell"
import { Memory } from "./Memory"

export const metadata = { title: "What the coach remembers" }

/** Coach memory `/coach/memory`: the facts the coach keeps about you, to edit, delete or switch off. */
export default async function MemoryPage() {
  await connection()
  const ctx = await userCtx()
  if (!(await coachAccess(ctx.db, ctx.userId))) notFound()
  const m = await getMemories(ctx.db, ctx.userId)
  return <DetailShell title="What the coach remembers" backHref="/settings?s=coach" primary={<Memory on={m.on} rows={memoryRows(m, todayOf(ctx))} />} />
}
