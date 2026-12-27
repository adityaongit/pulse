"use server";
// Your data › Backup: restores a backup file for the signed-in user (server/backup.ts).
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { revalidatePath } from "next/cache";
import { BACKUP_MAX_BYTES, BACKUP_MAX_GZIP_BYTES, TOO_BIG } from "@/lib/backup";
import { currentUser, SIGNED_OUT } from "../auth";
import { parseBackup, restoreBackup, type Restored } from "../backup";
import { getDb } from "../db";
import { ctxOf } from "../queries/common";
import { requestSync } from "../worker";
import type { ActionResult } from "./journal";

const NOT_A_BACKUP = { ok: false as const, error: "That file is not a Pulse backup." };

/** `file`: the backup, gzipped by the browser. */
export async function restoreBackupAction(form: FormData): Promise<ActionResult<Restored>> {
  const user = await currentUser();
  if (!user) return SIGNED_OUT;
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose a backup file" };
  if (file.size > BACKUP_MAX_GZIP_BYTES) return { ok: false, error: TOO_BIG };
  let text: string;
  try {
    text = (await promisify(gunzip)(Buffer.from(await file.arrayBuffer()), { maxOutputLength: BACKUP_MAX_BYTES })).toString("utf8");
  } catch (e) {
    return (e as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" ? { ok: false, error: TOO_BIG } : NOT_A_BACKUP;
  }
  const backup = parseBackup(text);
  if (!backup) return NOT_A_BACKUP;
  const { userId } = user;
  let restored: Restored;
  try {
    restored = await restoreBackup(await ctxOf(getDb(), userId), backup);
  } catch (e) {
    // The name only: a database error can quote the row.
    console.warn(`[backup] user ${userId} restore failed: ${e instanceof Error ? e.name : "error"}`);
    return { ok: false, error: "Couldn’t restore the backup. Nothing was changed." };
  }
  // With a pull: it matches the restored entries to Google's copies, and a new time zone needs one.
  requestSync({ userId, force: true });
  revalidatePath("/", "layout");
  return { ok: true, data: restored };
}
