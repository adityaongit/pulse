import { describe, expect, it } from "vitest";
import type { Data, Session } from "./data";
import { napsOf } from "./scores";

const H = 3600;
const session = (id: string, from: number, to: number, isMain = false): Session => ({
  id, day: "2026-11-27", startTs: from * H, endTs: to * H, isMain, processed: true, stagesStatus: null,
  asleepMin: null, awakeMin: null, deepMin: null, lightMin: null, remMin: null,
});
const napsOn = (...sessions: Session[]) =>
  napsOf({ mainOf: new Map([["2026-11-27", sessions.find((s) => s.isMain)!]]), sessionsByDay: new Map([["2026-11-27", sessions]]) } as unknown as Data, "2026-11-27").map((s) => s.id);

describe("napsOf", () => {
  const main = session("main", 0.4, 7.8, true);

  it("keeps a nap apart from the main sleep", () => {
    expect(napsOn(main, session("nap", 13, 14))).toEqual(["nap"]);
  });

  it("drops a second overnight session that sits inside the main sleep", () => {
    expect(napsOn(main, session("dup", 0.5, 7.7))).toEqual([]);
  });

  it("drops a duplicate that is mostly, not entirely, inside the main sleep", () => {
    expect(napsOn(main, session("dup", 6, 8.2))).toEqual([]);
  });

  it("keeps a nap that only touches the main sleep", () => {
    expect(napsOn(main, session("nap", 7, 10))).toEqual(["nap"]);
  });
});
