import { connection } from "next/server"
import { userCtx } from "@/server/queries/common"
import { getLiveSetup } from "@/server/queries/workout"
import { LiveActivity } from "./LiveActivity"

export const metadata = { title: "Live activity" }

/** The activity being recorded in this browser, `/workout/live`. The server only gives what its numbers start from. */
export default async function LiveActivityPage() {
  await connection()
  return <LiveActivity setup={await getLiveSetup(await userCtx())} />
}
