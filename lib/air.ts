import type { Choices, Mode, Profile } from "./profile";

/**
 * Air-quality calculations. Everything here is a small pure function over at
 * most 48 hourly values, so the whole day re-computes in microseconds in the
 * browser (for instant what-ifs) and on the server (for the AI prompt) from the
 * same code. The AI never does arithmetic: it only explains these results.
 */

export interface Hourly {
  /** 48 hourly values starting at local midnight today. */
  pm25: number[];
  pm10: number[];
  usAqi: number[];
  /** Boundary-layer height in metres, when available. */
  pbl: number[] | null;
  /** Index of the current local hour (0 to 23). */
  nowIndex: number;
}

// ---------- India NAQI (CPCB) ----------

type Band = readonly [lo: number, hi: number, indexLo: number, indexHi: number];

// CPCB National AQI breakpoints (µg/m³). The open top band is capped for interpolation.
const PM25_BANDS: readonly Band[] = [[0, 30, 0, 50], [30, 60, 50, 100], [60, 90, 100, 200], [90, 120, 200, 300], [120, 250, 300, 400], [250, 380, 400, 500]];
const PM10_BANDS: readonly Band[] = [[0, 50, 0, 50], [50, 100, 50, 100], [100, 250, 100, 200], [250, 350, 200, 300], [350, 430, 300, 400], [430, 600, 400, 500]];

function subIndex(concentration: number, bands: readonly Band[]): number {
  for (const [lo, hi, indexLo, indexHi] of bands) {
    if (concentration <= hi) return Math.round(indexLo + ((indexHi - indexLo) / (hi - lo)) * (concentration - lo));
  }
  return 500;
}

export type Tone = "ok" | "warn" | "bad";
export interface Naqi {
  index: number;
  label: string;
  tone: Tone;
  advice: string;
}

const CATEGORIES: ReadonlyArray<readonly [max: number, label: string, tone: Tone, advice: string]> = [
  [50, "Good", "ok", "Air is fine for normal routines."],
  [100, "Satisfactory", "ok", "Fine for most people. Unusually sensitive people may want to go easy on long outdoor exertion."],
  [200, "Moderate", "warn", "Children, older adults and people with lung or heart conditions should limit long or heavy outdoor activity."],
  [300, "Poor", "bad", "Avoid long outdoor activity. Keep windows closed except in clean-air windows, and filter indoor air."],
  [400, "Very poor", "bad", "Stay indoors where you can and avoid outdoor exercise. Wear a fitted N95 if you must go out."],
  [500, "Severe", "bad", "Treat this as an emergency day: stay in filtered air, skip outdoor exertion, and wear a fitted N95 outside."],
];

/** The Indian AQI is the worse of the PM2.5 and PM10 sub-indices. */
export function naqi(pm25: number, pm10: number): Naqi {
  const index = Math.max(subIndex(pm25, PM25_BANDS), subIndex(pm10, PM10_BANDS));
  const [, label, tone, advice] = CATEGORIES.find(([max]) => index <= max) ?? (CATEGORIES[CATEGORIES.length - 1] as (typeof CATEGORIES)[number]);
  return { index, label, tone, advice };
}

/** What the smog is mostly made of, from the PM2.5 to PM10 ratio. */
export function smogCharacter(pm25: number, pm10: number): string {
  if (pm10 <= 0) return "";
  return pm25 / pm10 >= 0.6
    ? "Mostly fine particles from combustion (traffic, burning, heating). These get deep into the lungs and drift indoors."
    : "Mostly coarse dust (roads, construction). It settles faster, and damp mopping helps.";
}

// ---------- Day view and ventilation windows ----------

export type Slot = "open" | "seal" | "neutral";

export interface Day {
  pm25: number[];
  pbl: number[] | null;
}

/** After 8 pm the useful plan is tomorrow's, so show the next 24 hours of the 48. */
export function dayOffset(nowIndex: number): number {
  return nowIndex >= 20 ? 24 : 0;
}

export function sliceDay(data: Hourly): Day {
  const offset = dayOffset(data.nowIndex);
  return { pm25: data.pm25.slice(offset, offset + 24), pbl: data.pbl ? data.pbl.slice(offset, offset + 24) : null };
}

const OPEN_PM_LIMIT = 60; // above this (CPCB "Satisfactory" ceiling) no hour is worth airing out
const MIN_OPEN_PBL = 400; // metres: a shallow layer traps pollution near the ground
const SEAL_PBL = 200;

export interface Windows {
  slots: Slot[];
  bestOutdoorHour: number;
  bestOutdoorPm: number;
  /** Contiguous open windows, e.g. "2 pm to 4 pm". Empty on days with no clean hour. */
  openRanges: string[];
}

export function hourLabel(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  return `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;
}

export function slotRanges(slots: readonly Slot[], wanted: Slot): string[] {
  const ranges: string[] = [];
  for (let h = 0; h < slots.length; h++) {
    if (slots[h] !== wanted) continue;
    let end = h;
    while (slots[end + 1] === wanted) end++;
    ranges.push(h === end ? hourLabel(h) : `${hourLabel(h)} to ${hourLabel(end + 1)}`);
    h = end;
  }
  return ranges;
}

/**
 * Marks each hour "open" (worth airing the home), "seal" (keep it shut) or
 * "neutral", using the day's own PM2.5 pattern plus the boundary-layer height:
 * the lowest-third hours with a deep layer are open; the worst quarter and
 * shallow night-time layers are sealed. O(n log n) for the 24-value sort.
 */
export function planVentilation(day: Day): Windows {
  const { pm25, pbl } = day;
  const sorted = [...pm25].sort((a, b) => a - b);
  const low = sorted[Math.floor(pm25.length * 0.3)] ?? 0;
  const high = sorted[Math.floor(pm25.length * 0.75)] ?? 0;

  const slots = pm25.map<Slot>((pm, h) => {
    const layer = pbl?.[h];
    if ((layer !== undefined && layer < SEAL_PBL) || pm >= high) return "seal";
    if (pm <= low && pm <= OPEN_PM_LIMIT && (layer === undefined || layer >= MIN_OPEN_PBL)) return "open";
    return "neutral";
  });

  let bestOutdoorHour = 6;
  for (let h = 6; h <= 19; h++) if ((pm25[h] ?? Infinity) < (pm25[bestOutdoorHour] ?? Infinity)) bestOutdoorHour = h;
  return { slots, bestOutdoorHour, bestOutdoorPm: pm25[bestOutdoorHour] ?? 0, openRanges: slotRanges(slots, "open") };
}

// ---------- Indoor air and inhaled dose ----------

// Typical-range modelling assumptions (documented in the README); the UI labels results as estimates.
const CEILING_M = 2.7;
const PENETRATION = 0.8; // share of outdoor fine particles that gets in through the envelope
const DEPOSITION = 0.2; // per hour, settling onto surfaces
const AIR_CHANGES = { mostly: 2.5, sometimes: 1.2, rarely: 0.6 } as const; // per hour, by window habit
const AIR_CHANGES_SEALED = 0.5;
const AIR_CHANGES_AIRED = 3;
const COOKING_UG_PER_H = { lpg: 1500, induction: 0, biomass: 6000 } as const; // during cooking hours
const COOKING_HOURS: readonly number[] = [7, 19];
const INCENSE_UG_PER_H = 3000;
const INCENSE_HOUR = 7;
/** A four-filter Corsi-Rosenthal box delivers about 401 CFM in testing (1 CFM = 1.699 m³/h). */
export const CR_BOX_CADR_M3H = Math.round(401 * 1.699);

/** Steady-state mass balance: the indoor level where what comes in equals what is removed. µg/m³. */
export function indoorLevel(outdoor: number, airChanges: number, volumeM3: number, cadrM3h: number, sourceUgPerH: number): number {
  return (PENETRATION * airChanges * outdoor + sourceUgPerH / volumeM3) / (airChanges + DEPOSITION + cadrM3h / volumeM3);
}

const MASK_PENETRATION = { none: 1, cloth: 0.75, n95: 0.05 } as const; // n95 only when sealed to the face
const ROUTE_FACTOR = 0.67; // side streets: roughly 17% to 50% lower exposure than main roads
const BREATHING = { sleep: 0.3, rest: 0.6, exercise: 3 } as const; // m³/h, adult
const MIN_PER_KM: Record<Mode, number> = { car: 3, two_wheeler: 2.5, bus: 4, metro: 2.5, walk: 12, cycle: 4, wfh: 0 };
const COMMUTE_BREATHING: Record<Mode, number> = { car: 1.2, two_wheeler: 1.2, bus: 1.2, metro: 1.2, walk: 1.5, cycle: 2.5, wfh: 0 };
const CIGARETTE_PM25 = 22; // µg/m³ of 24-hour exposure ≈ one cigarette a day (Berkeley Earth heuristic)

export interface Simulation {
  /** Fine particles inhaled over the day, µg. */
  doseUg: number;
  /** Average concentration of what you breathe, µg/m³. */
  avgConc: number;
  cigarettes: number;
  indoorMean: number;
}

const commuteMode = (profile: Profile, choices: Choices): Mode =>
  choices.swap === "bus" ? "bus" : choices.swap === "walk_cycle" ? "cycle" : profile.mode;

/** Models one day of exposure for a profile under a set of choices. O(24). */
export function simulate(profile: Profile, day: Day, windows: Windows, choices: Choices): Simulation {
  const volume = profile.homeAreaM2 * CEILING_M;
  const cadr = profile.purifierCadr + (choices.crBox ? CR_BOX_CADR_M3H : 0);

  const indoor = day.pm25.map((outdoor, h) => {
    const airChanges = choices.seal ? (windows.slots[h] === "open" ? AIR_CHANGES_AIRED : AIR_CHANGES_SEALED) : AIR_CHANGES[profile.windows];
    const source = (COOKING_HOURS.includes(h) ? COOKING_UG_PER_H[profile.cooking] : 0) + (profile.incense && h === INCENSE_HOUR ? INCENSE_UG_PER_H : 0);
    return indoorLevel(outdoor, airChanges, volume, cadr, source);
  });
  const mean = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / (values.length || 1);
  const indoorMean = mean(indoor);
  const awakeIndoor = mean(indoor.slice(6, 22));

  let dose = 0;
  let volumeBreathed = 0;
  const add = (hours: number, rate: number, concentration: number) => {
    dose += hours * rate * concentration;
    volumeBreathed += hours * rate;
  };

  const sleepHours = [22, 23, 0, 1, 2, 3, 4, 5];
  add(8, BREATHING.sleep, mean(sleepHours.map((h) => indoor[h] ?? 0)));

  const mode = commuteMode(profile, choices);
  const commuteH = (profile.commuteKm * MIN_PER_KM[mode]) / 60;
  const maskFactor = MASK_PENETRATION[choices.mask];
  if (commuteH > 0) {
    const out = ((day.pm25[profile.commuteHour] ?? 0) + (day.pm25[(profile.commuteHour + 9) % 24] ?? 0)) / 2;
    const route = choices.sideStreets && (mode === "walk" || mode === "cycle") ? ROUTE_FACTOR : 1;
    add(commuteH, COMMUTE_BREATHING[mode], out * route * (mode === "car" ? 1 : maskFactor));
  }

  const exerciseH = profile.exerciseMin / 60;
  if (exerciseH > 0) {
    const hour = choices.shiftExercise ? windows.bestOutdoorHour : profile.exerciseHour;
    const outdoor = (day.pm25[hour] ?? 0) * maskFactor;
    add(exerciseH, BREATHING.exercise, choices.shiftExercise ? Math.min(outdoor, awakeIndoor) : outdoor);
  }

  add(Math.max(0, 24 - 8 - commuteH - exerciseH), BREATHING.rest, awakeIndoor);

  const avgConc = volumeBreathed > 0 ? dose / volumeBreathed : 0;
  return { doseUg: dose, avgConc, cigarettes: avgConc / CIGARETTE_PM25, indoorMean };
}

// ---------- Commute emissions ----------

const WORKING_DAYS = 26;
// kg CO2e per passenger-km: petrol hatchback (WRI India, with uplift) and intra-city bus; carpool figure is
// the emissions avoided per shared passenger-km (Project Drawdown).
const CAR_KG_PER_KM = 0.14;
const BUS_KG_PER_PKM = 0.015161;
const CARPOOL_AVOIDED_KG_PER_PKM = 0.05471;

/** Monthly CO2e saved by the chosen swap, or null when no documented factor exists for the current mode. */
export function co2SavedKgPerMonth(profile: Profile, choices: Choices): number | null {
  if (choices.swap === "none") return 0;
  if (profile.mode !== "car") return profile.mode === "bus" || profile.mode === "walk" || profile.mode === "cycle" || profile.mode === "wfh" ? 0 : null;
  const perKm = choices.swap === "bus" ? CAR_KG_PER_KM - BUS_KG_PER_PKM : choices.swap === "carpool" ? CARPOOL_AVOIDED_KG_PER_PKM : CAR_KG_PER_KM;
  return Math.round(perKm * profile.commuteKm * WORKING_DAYS * 10) / 10;
}

// ---------- Community clean room ----------

export interface CleanRoom {
  volumeM3: number;
  requiredCadrM3h: number;
  units: number;
}

/** Units needed to reach a target air-change rate (4 to 6 per hour is typical for a clean room). */
export function cleanRoomUnits(areaM2: number, ceilingM: number, targetAch: number, unitCadrM3h: number): CleanRoom {
  const volumeM3 = areaM2 * ceilingM;
  const requiredCadrM3h = volumeM3 * targetAch;
  return { volumeM3, requiredCadrM3h, units: unitCadrM3h > 0 ? Math.ceil(requiredCadrM3h / unitCadrM3h) : 0 };
}
