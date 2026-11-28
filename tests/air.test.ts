import { describe, expect, it } from "vitest";
import { cleanRoomUnits, co2SavedKgPerMonth, hourLabel, indoorLevel, naqi, planVentilation, simulate, sliceDay } from "@/lib/air";
import { DEFAULT_PROFILE, NO_CHOICES, readChoices, readProfile } from "@/lib/profile";

// A smoggy day: bad at night and morning, a clean-ish afternoon trough, shallow layer overnight.
const pm25 = [210, 220, 230, 230, 225, 220, 215, 200, 170, 140, 110, 85, 60, 48, 45, 50, 70, 110, 150, 190, 210, 220, 225, 220];
const pbl = pm25.map((_, h) => (h < 8 || h > 19 ? 120 : 900));
const day = { pm25, pbl };
const windows = planVentilation(day);

describe("naqi", () => {
  it("maps concentrations to the CPCB bands", () => {
    expect(naqi(20, 40).label).toBe("Good");
    expect(naqi(45, 80).label).toBe("Satisfactory");
    expect(naqi(75, 90).label).toBe("Moderate");
    expect(naqi(150, 200).label).toBe("Very poor");
    expect(naqi(400, 600).label).toBe("Severe");
  });
  it("takes the worse of PM2.5 and PM10", () => {
    expect(naqi(20, 400).label).toBe("Very poor");
  });
});

describe("ventilation windows", () => {
  it("opens only in the clean afternoon trough and seals the shallow, dirty hours", () => {
    expect(windows.slots[14]).toBe("open");
    expect(windows.slots[2]).toBe("seal");
    expect(windows.bestOutdoorHour).toBe(14);
    expect(windows.openRanges.length).toBeGreaterThan(0);
  });
  it("finds no open window when even the best hour is dirty", () => {
    expect(planVentilation({ pm25: pm25.map((v) => v + 200), pbl }).openRanges).toEqual([]);
  });
  it("formats hours", () => {
    expect(hourLabel(0)).toBe("12 am");
    expect(hourLabel(13)).toBe("1 pm");
  });
  it("shows tomorrow after 8 pm", () => {
    const data = { pm25: Array.from({ length: 48 }, (_, i) => i), pm10: [], usAqi: [], pbl: null, nowIndex: 21 };
    expect(sliceDay(data).pm25[0]).toBe(24);
  });
});

describe("indoor model", () => {
  it("falls with a purifier and rises with outdoor pollution", () => {
    const base = indoorLevel(200, 1.2, 160, 0, 0);
    expect(indoorLevel(200, 1.2, 160, 681, 0)).toBeLessThan(base * 0.3);
    expect(indoorLevel(300, 1.2, 160, 0, 0)).toBeGreaterThan(base);
  });
});

describe("simulate", () => {
  const base = simulate(DEFAULT_PROFILE, day, windows, NO_CHOICES);
  it("every protective choice lowers the day's dose", () => {
    for (const choices of [{ seal: true }, { crBox: true }, { shiftExercise: true }, { mask: "n95" as const }]) {
      expect(simulate(DEFAULT_PROFILE, day, windows, { ...NO_CHOICES, ...choices }).doseUg).toBeLessThan(base.doseUg);
    }
  });
  it("combining choices does at least as well as any one", () => {
    const all = simulate(DEFAULT_PROFILE, day, windows, { ...NO_CHOICES, seal: true, crBox: true, shiftExercise: true, mask: "n95" });
    expect(all.doseUg).toBeLessThan(base.doseUg * 0.5);
  });
  it("is honest that cycling a long way in smog can raise the dose", () => {
    const cycle = simulate({ ...DEFAULT_PROFILE, commuteKm: 20 }, day, windows, { ...NO_CHOICES, swap: "walk_cycle" });
    expect(cycle.doseUg).toBeGreaterThan(base.doseUg);
  });
  it("converts exposure to cigarettes with the 22 µg/m³ heuristic", () => {
    expect(base.cigarettes).toBeCloseTo(base.avgConc / 22, 5);
  });
});

describe("commute emissions", () => {
  const car = { ...DEFAULT_PROFILE, mode: "car" as const, commuteKm: 20 };
  it("uses the documented factors", () => {
    expect(co2SavedKgPerMonth(car, { ...NO_CHOICES, swap: "bus" })).toBeCloseTo((0.14 - 0.015161) * 20 * 26, 0);
    expect(co2SavedKgPerMonth(car, { ...NO_CHOICES, swap: "walk_cycle" })).toBeCloseTo(0.14 * 20 * 26, 0);
    expect(co2SavedKgPerMonth(car, NO_CHOICES)).toBe(0);
  });
  it("returns null rather than inventing a number for modes without a documented factor", () => {
    expect(co2SavedKgPerMonth({ ...car, mode: "two_wheeler" }, { ...NO_CHOICES, swap: "bus" })).toBeNull();
  });
});

describe("clean room and input hygiene", () => {
  it("sizes a community clean room", () => {
    expect(cleanRoomUnits(60, 3, 5, 681)).toEqual({ volumeM3: 180, requiredCadrM3h: 900, units: 2 });
  });
  it("readProfile never throws and clamps hostile input", () => {
    const p = readProfile({ homeAreaM2: 1e9, mode: "<script>", commuteKm: -5, extra: "x", child: "yes" });
    expect(p.homeAreaM2).toBe(400);
    expect(p.mode).toBe(DEFAULT_PROFILE.mode);
    expect(p.commuteKm).toBe(0);
    expect(p.child).toBe(DEFAULT_PROFILE.child);
    expect(readProfile(null)).toEqual(DEFAULT_PROFILE);
    expect(readChoices("nope")).toEqual(NO_CHOICES);
  });
});
