/** Largest backup file Pulse reads, in bytes. The browser gzips it, so this fits the 2 MB a Server Action takes (next.config.ts). */
export const BACKUP_MAX_BYTES = 20 * 1024 * 1024
export const BACKUP_MAX_GZIP_BYTES = 1_900_000
export const TOO_BIG = "That file is too big to restore."
