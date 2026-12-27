import type { NextRequest } from "next/server";
import { requestUser } from "@/server/auth";
import { collectBackup } from "@/server/backup";
import { getDb } from "@/server/db";
import { download, refuse } from "@/server/export";
import { ctxOf } from "@/server/queries/common";

/** The signed-in user's backup (server/backup.ts), to restore on Your data. Never tokens, provider keys or account details. */
export async function GET(req: NextRequest) {
  const user = await requestUser(req);
  if (!user) return refuse(401, "Signed out. Sign in again.");
  const ctx = await ctxOf(getDb(), user.userId);
  return download(ctx, "backup", "json", "application/json", JSON.stringify(await collectBackup(ctx)));
}
