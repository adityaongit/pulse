// The coach's one-line take on a workout, a night or a nap (the pill on its page): POST { kind, id }. Same gate as the
// chat (signed in, coach access, a usable model, the per-minute limit); the activity is read for this user only. Never
// logs the text, the numbers or provider bodies.
import { requestUser } from "@/server/auth";
import { activityTake, CoachActivity } from "@/server/coach/activity";
import { coachModel } from "@/server/coach/store";
import { coachTexts } from "@/server/coach/texts";
import { getDb } from "@/server/db";
import { ctxOf } from "@/server/queries/common";

const fail = (status: number, error: string) => Response.json({ error }, { status });
const STATUS = { not_found: 404, limit: 429, provider: 502 } as const;

export async function POST(req: Request) {
  const user = await requestUser(req);
  if (!user) return fail(401, "signed_out");
  const db = getDb();
  const m = await coachModel(db, user.userId);
  if ("problem" in m) return m.problem === "no_access" ? fail(404, "not_found") : fail(409, "key");
  const body = CoachActivity.safeParse(await req.json().catch(() => null));
  if (!body.success) return fail(400, "bad_request");
  const ctx = await ctxOf(db, user.userId).catch(() => null);
  if (!ctx) return fail(409, "profile");
  const take = await activityTake(ctx, m, await coachTexts(db), body.data);
  return "text" in take ? Response.json(take) : fail(STATUS[take.problem], take.problem);
}
