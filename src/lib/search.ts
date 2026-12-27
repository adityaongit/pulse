// Search: ranks the catalogue's destinations (src/app/(app)/search/catalogue.ts) against what was typed. Pure.

export type SearchEntry = { id: string; label: string; /** Abbreviations and other names ("rhr", "sleep score"). */ aliases: readonly string[] }

/** Lower case without accents. */
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()

/** How well `text` matches `q`, both folded: exact 7, prefix 6, word prefix 5, contains 4, acronym 3, letters in order 1 to 2 (closer is higher), else 0. */
function rank(text: string, q: string): number {
  if (text === q) return 7
  if (text.startsWith(q)) return 6
  if (text.includes(` ${q}`)) return 5
  if (q.length < 2) return 0 // one letter would list half the app
  if (text.includes(q)) return 4
  if (text.split(/[\s-]+/).map((w) => w[0]).join("").includes(q)) return 3
  let at = -1
  let first = -1
  for (const c of q) {
    at = text.indexOf(c, at + 1)
    if (at < 0) return 0
    if (first < 0) first = at
  }
  return 1 + q.length / (at - first + 1)
}

/** The entries that match `query`, best first; ties keep catalogue order. */
export function searchEntries<T extends SearchEntry>(entries: readonly T[], query: string): T[] {
  const q = fold(query.trim())
  if (!q) return []
  return entries
    .map((entry) => ({ entry, rank: Math.max(...[entry.label, ...entry.aliases].map((t) => rank(fold(t), q))) }))
    .filter((x) => x.rank > 0)
    .sort((a, b) => b.rank - a.rank)
    .map((x) => x.entry)
}
