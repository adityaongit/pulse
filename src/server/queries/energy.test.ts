// Energy Bank's detail page over the 180-day demo seed: the charge sources add up to the day's charge, the drains are
// the biggest three in time order, and the comparison with recent days appears once there are enough of them.
import { expect, describe, it } from "vitest";
import { ctxFor, dayAt, seeded } from "../testing";
import { getEnergy, rises } from "./energy";

describe("rises", () => {
  it("sums only the increases, skipping gaps", () => {
    expect(rises([10, 12, null, 11, 15, 14], 0, 6)).toBe(2 + 4);
    expect(rises([10, 12, 15], 1, 2)).toBe(0);
  });
});

describe("getEnergy", () => {
  it("adds the charge sources up to the day's charge and lists the biggest drains in time order", async () => {
    const ctx = ctxFor(await seeded());
    let scored = 0;
    for (let k = 1; k < 40; k++) {
      const vm = await getEnergy(dayAt(179 - k), ctx);
      const eb = vm.bank.value;
      if (!eb) continue;
      scored++;
      // Calm time is the rest of the charge, so the parts add up unless sleep and naps alone exceed it.
      if (vm.charges.some((c) => c.kind === "calm")) expect(vm.charges.reduce((s, c) => s + c.amount, 0)).toBe(Math.round(eb.charged));
      expect(vm.charges.every((c) => c.amount > 0)).toBe(true);
      expect(vm.drains.length).toBeLessThanOrEqual(3);
      expect(vm.drains.map((d) => d.start)).toEqual(vm.drains.map((d) => d.start).sort((a, b) => a - b));
      for (const d of vm.drains) expect(d.end).toBeGreaterThanOrEqual(d.start);
    }
    expect(scored).toBeGreaterThan(20);
    expect((await getEnergy(dayAt(174), ctx)).versusUsual).not.toBeNull();

    const none = await getEnergy(dayAt(-200), ctx);
    expect(none.bank.value).toBeNull();
    expect(none).toMatchObject({ charges: [], drains: [], versusUsual: null });
  });
});
