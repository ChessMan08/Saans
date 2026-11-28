/** The household profile and the "what if I..." choices. Plain data plus total (never-throwing) readers. */

export const MODES = ["car", "two_wheeler", "bus", "metro", "walk", "cycle", "wfh"] as const;
export const WINDOW_HABITS = ["mostly", "sometimes", "rarely"] as const;
export const COOKING = ["lpg", "induction", "biomass"] as const;
export const MASKS = ["none", "cloth", "n95"] as const;
export const SWAPS = ["none", "bus", "carpool", "walk_cycle"] as const;

export type Mode = (typeof MODES)[number];
export type WindowHabit = (typeof WINDOW_HABITS)[number];
export type Cooking = (typeof COOKING)[number];
export type Mask = (typeof MASKS)[number];
export type Swap = (typeof SWAPS)[number];

export interface Profile {
  infant: boolean;
  child: boolean;
  senior: boolean;
  respiratory: boolean;
  homeAreaM2: number;
  windows: WindowHabit;
  cooking: Cooking;
  incense: boolean;
  /** Clean-air delivery rate of an existing purifier in m³/h (0 = none). */
  purifierCadr: number;
  mode: Mode;
  /** Round-trip commute distance per day, in km. */
  commuteKm: number;
  commuteHour: number;
  exerciseMin: number;
  exerciseHour: number;
}

export interface Choices {
  /** Seal the home except in clean-air windows. */
  seal: boolean;
  /** Build a Corsi-Rosenthal box. */
  crBox: boolean;
  /** Exercise at the cleanest hour (or indoors if that is cleaner). */
  shiftExercise: boolean;
  /** Use side streets for walking or cycling. */
  sideStreets: boolean;
  mask: Mask;
  swap: Swap;
}

export const DEFAULT_PROFILE: Profile = {
  infant: false,
  child: true,
  senior: false,
  respiratory: false,
  homeAreaM2: 60,
  windows: "sometimes",
  cooking: "lpg",
  incense: false,
  purifierCadr: 0,
  mode: "car",
  commuteKm: 20,
  commuteHour: 9,
  exerciseMin: 30,
  exerciseHour: 7,
};

export const NO_CHOICES: Choices = { seal: false, crBox: false, shiftExercise: false, sideStreets: false, mask: "none", swap: "none" };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const bool = (value: unknown, fallback: boolean): boolean => (typeof value === "boolean" ? value : fallback);
const oneOf = <T extends string>(value: unknown, list: readonly T[], fallback: T): T =>
  typeof value === "string" && (list as readonly string[]).includes(value) ? (value as T) : fallback;
const num = (value: unknown, min: number, max: number, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

/** Coerces untrusted input into a valid Profile: unknown keys are ignored, bad values fall back to defaults, numbers are clamped. */
export function readProfile(raw: unknown): Profile {
  const d = DEFAULT_PROFILE;
  const r = isRecord(raw) ? raw : {};
  return {
    infant: bool(r.infant, d.infant),
    child: bool(r.child, d.child),
    senior: bool(r.senior, d.senior),
    respiratory: bool(r.respiratory, d.respiratory),
    homeAreaM2: num(r.homeAreaM2, 10, 400, d.homeAreaM2),
    windows: oneOf(r.windows, WINDOW_HABITS, d.windows),
    cooking: oneOf(r.cooking, COOKING, d.cooking),
    incense: bool(r.incense, d.incense),
    purifierCadr: num(r.purifierCadr, 0, 2000, d.purifierCadr),
    mode: oneOf(r.mode, MODES, d.mode),
    commuteKm: num(r.commuteKm, 0, 200, d.commuteKm),
    commuteHour: Math.round(num(r.commuteHour, 0, 23, d.commuteHour)),
    exerciseMin: num(r.exerciseMin, 0, 240, d.exerciseMin),
    exerciseHour: Math.round(num(r.exerciseHour, 0, 23, d.exerciseHour)),
  };
}

export function readChoices(raw: unknown): Choices {
  const r = isRecord(raw) ? raw : {};
  return {
    seal: bool(r.seal, false),
    crBox: bool(r.crBox, false),
    shiftExercise: bool(r.shiftExercise, false),
    sideStreets: bool(r.sideStreets, false),
    mask: oneOf(r.mask, MASKS, "none"),
    swap: oneOf(r.swap, SWAPS, "none"),
  };
}
