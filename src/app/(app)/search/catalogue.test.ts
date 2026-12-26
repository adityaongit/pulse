import { existsSync } from "node:fs"
import { join } from "node:path"
import { expect, it } from "vitest"
import { searchEntries } from "@/lib/search"
import { CATALOGUE, SUGGESTED } from "./catalogue"

const APP = join(__dirname, "..")
/** The page behind an href: /health/fitness → health/fitness, /metric/hrv → metric/[key]. */
const routeExists = (href: string) => {
  const path = href.split(/[?#]/)[0]
  if (path === "/") return true
  const parent = path.slice(0, path.lastIndexOf("/"))
  return [path, `${parent}/[key]`, `${parent}/[score]`].some((p) => existsSync(join(APP, p, "page.tsx")))
}

it("lists only screens that exist, each once", () => {
  for (const e of CATALOGUE) expect(routeExists(e.href), e.href).toBe(true)
  expect(new Set(CATALOGUE.map((e) => e.id)).size).toBe(CATALOGUE.length)
  for (const id of SUGGESTED) expect(CATALOGUE.some((e) => e.id === id), id).toBe(true)
})

it.each([
  ["vo2", "vo2max"],
  ["rhr", "rhr"],
  ["resting hr", "rhr"],
  ["sleep score", "sleep"],
  ["readiness", "recovery"],
  ["pulse age", "healthspan"],
  ["hr", "heartRate"],
  ["notifications", "notifications"],
  ["Réstïng", "rhr"],
  ["dark", "app"],
])("%s finds %s first", (q, id) => {
  expect(searchEntries(CATALOGUE, q)[0]?.id).toBe(id)
})

it("finds nothing for blanks and nonsense, and keeps one letter to names that start with it", () => {
  expect(searchEntries(CATALOGUE, "  ")).toEqual([])
  expect(searchEntries(CATALOGUE, "zzqx")).toEqual([])
  const one = searchEntries(CATALOGUE, "w")
  expect(one.length).toBeGreaterThan(0)
  for (const e of one) expect([e.label, ...e.aliases].some((t) => /(^|\s)w/i.test(t)), e.id).toBe(true)
})
