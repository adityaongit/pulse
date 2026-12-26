import { describe, expect, it } from "vitest";
import { HOME_MODULES, homeRows, isDefaultLayout, resolveLayout } from "./homeLayout";

describe("resolveLayout", () => {
  it("gives the default for nothing or junk", () => {
    expect(resolveLayout(null)).toEqual({ order: [...HOME_MODULES], hidden: [] });
    expect(resolveLayout({ order: "x", hidden: 3 })).toEqual({ order: [...HOME_MODULES], hidden: [] });
    expect(isDefaultLayout(resolveLayout(null))).toBe(true);
  });

  it("keeps a saved order, drops unknown and repeated keys", () => {
    const order = [...HOME_MODULES].reverse();
    const l = resolveLayout({ order: ["gone", ...order, "energy"], hidden: ["tonight", "tonight", "gone"] });
    expect(l.order).toEqual(order);
    expect(l.hidden).toEqual(["tonight"]);
    expect(isDefaultLayout(l)).toBe(false);
  });

  it("places a module missing from a saved layout after the one it follows by default", () => {
    const saved = HOME_MODULES.filter((k) => k !== "journal" && k !== "alert");
    const l = resolveLayout({ order: ["energy", ...saved.filter((k) => k !== "energy")], hidden: [] });
    expect(l.order[0]).toBe("alert"); // a layout saved before the alert was a module gets it on top
    expect(l.order.indexOf("journal")).toBe(l.order.indexOf("tonight") + 1);
    expect(l.order).toHaveLength(HOME_MODULES.length);
  });
});

describe("homeRows", () => {
  it("puts the default layout beside the dials, then in two columns", () => {
    expect(homeRows([...HOME_MODULES])).toEqual({
      beside: ["alert", "heartRate", "monitor"],
      rows: [{ full: "insights" }, { columns: [["myDay", "tonight", "journal", "energy"], ["dashboard", "strainRecovery"]] }, { full: "weekReview" }],
    });
  });

  it("keeps any order in reading order", () => {
    const keys = ["dashboard", "myDay", "monitor", "energy", "strainRecovery", "journal", "alert"] as const;
    const { beside, rows } = homeRows([...keys]);
    expect(beside).toEqual([]);
    expect(rows).toEqual([{ columns: [["dashboard"], ["myDay"]] }, { full: "monitor" }, { columns: [["energy"], ["strainRecovery"]] }, { columns: [["journal"]] }, { full: "alert" }]);
    expect(homeRows([])).toEqual({ beside: [], rows: [] });
  });
});
