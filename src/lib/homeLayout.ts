// Home's modules (Edit Home): every block below the dials, in the default order. Stored keys are these keys; never rename
// one. A module added in a later release is not in anyone's saved layout, so `resolveLayout` places it after the module
// it follows by default.
export const HOME_MODULES = ["alert", "heartRate", "monitor", "insights", "myDay", "tonight", "journal", "energy", "dashboard", "strainRecovery", "weekReview"] as const;
export type HomeModule = (typeof HOME_MODULES)[number];

/** Modules Home shows only on today (the live heart rate, tonight's plan). */
export const TODAY_ONLY: ReadonlySet<HomeModule> = new Set(["heartRate", "tonight"]);

export type HomeLayout = { order: HomeModule[]; hidden: HomeModule[] };

export const DEFAULT_LAYOUT: HomeLayout = { order: [...HOME_MODULES], hidden: [] };

export const isHomeModule = (k: unknown): k is HomeModule => typeof k === "string" && (HOME_MODULES as readonly string[]).includes(k);

/** A saved layout made whole: unknown and repeated keys dropped, missing modules placed after their default predecessor. */
export function resolveLayout(raw: unknown): HomeLayout {
  const v = (raw ?? {}) as { order?: unknown; hidden?: unknown };
  const order = [...new Set(Array.isArray(v.order) ? v.order.filter(isHomeModule) : [])];
  for (const [i, k] of HOME_MODULES.entries()) {
    if (order.includes(k)) continue;
    const prev = HOME_MODULES.slice(0, i).findLast((p) => order.includes(p));
    order.splice(prev ? order.indexOf(prev) + 1 : 0, 0, k);
  }
  const hidden = Array.isArray(v.hidden) ? [...new Set(v.hidden.filter(isHomeModule))] : [];
  return { order, hidden };
}

export const isDefaultLayout = (l: HomeLayout) => l.hidden.length === 0 && l.order.every((k, i) => k === HOME_MODULES[i]);

/** Small cards that sit beside the dials on a laptop while they lead the layout. */
const BESIDE_DIALS: ReadonlySet<HomeModule> = new Set(["alert", "heartRate", "monitor"]);
/** Which of a laptop's two columns a module belongs to; the rest (insights, the week's banner) span both. */
const COLUMN: Partial<Record<HomeModule, "day" | "stats">> = { myDay: "day", tonight: "day", journal: "day", energy: "day", dashboard: "stats", strainRecovery: "stats" };

export type HomeRow = { full: HomeModule } | { columns: HomeModule[][] };

/**
 * The shown modules as laptop rows. Reading the result left to right and top to bottom gives `keys` back, so the DOM
 * order is the person's order at every width: neighbours of one column stay together, and the next column's run of
 * neighbours goes beside them.
 */
export function homeRows(keys: HomeModule[]): { beside: HomeModule[]; rows: HomeRow[] } {
  const lead = keys.findIndex((k) => !BESIDE_DIALS.has(k));
  const beside = lead === -1 ? keys : keys.slice(0, lead);
  const rows: HomeRow[] = [];
  for (const k of keys.slice(beside.length)) {
    const last = rows.at(-1);
    if (!COLUMN[k]) rows.push({ full: k });
    else if (!last || !("columns" in last)) rows.push({ columns: [[k]] });
    else if (COLUMN[last.columns.at(-1)![0]] === COLUMN[k]) last.columns.at(-1)!.push(k);
    else if (last.columns.length === 1) last.columns.push([k]);
    else rows.push({ columns: [[k]] });
  }
  return { beside, rows };
}
