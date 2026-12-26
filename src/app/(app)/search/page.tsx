import { Suspense } from "react"
import { coachAccess } from "@/server/coach/store"
import { userCtx } from "@/server/queries/common"
import { DetailShell } from "@/components/shells/DetailShell"
import { CATALOGUE, SUGGESTED } from "./catalogue"
import { Search } from "./Search"

export const metadata = { title: "Search", description: "Find a metric, a screen, a setting or a help page." }

/** Search `/search?d=`: one field over every metric, screen, setting and help page. What is typed stays in the browser. */
export default async function SearchPage() {
  const ctx = await userCtx()
  const coach = await coachAccess(ctx.db, ctx.userId)
  return (
    <DetailShell
      title="Search"
      primary={
        <Suspense>
          <Search entries={CATALOGUE.filter((e) => coach || !e.coach)} suggested={SUGGESTED} />
        </Suspense>
      }
    />
  )
}
