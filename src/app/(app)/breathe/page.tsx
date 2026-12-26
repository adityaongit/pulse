import { connection } from "next/server"
import { getBreatheLog } from "@/server/breathe"
import { userCtx } from "@/server/queries/common"
import { Breathe } from "./Breathe"

export const metadata = { title: "Breathe", description: "Paced breathing with a circle to follow." }

/** Breathe `/breathe`: paced breathing, from Stress Monitor and More. */
export default async function BreathePage() {
  await connection()
  const { db, userId } = await userCtx()
  return <Breathe log={await getBreatheLog(db, userId)} />
}
