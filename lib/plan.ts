import { co2SavedKgPerMonth, hourLabel, naqi, planVentilation, simulate, sliceDay, smogCharacter, type Hourly } from "./air";
import { NO_CHOICES, type Choices, type Profile } from "./profile";

/** The facts the AI is allowed to use. Every number is computed by `lib/air.ts`; the model only explains them. */
export interface PlanFacts {
  place: string;
  naqi: number;
  category: string;
  pm25: number;
  pm10: number;
  usAqi: number;
  character: string;
  openWindows: string[];
  bestOutdoor: { hour: string; pm25: number };
  household: string[];
  home: { areaM2: number; windows: string; cooking: string; incense: boolean; hasPurifier: boolean };
  commute: { mode: string; km: number };
  exerciseMin: number;
  choices: Choices;
  baseline: { indoorPm25: number; cigarettes: number };
  withChoices: { indoorPm25: number; cigarettes: number; doseCutPercent: number };
  co2SavedKgPerMonth: number | null;
}

export interface Plan {
  headline: string;
  summary: string;
  routine: Array<{ time: string; action: string; why: string }>;
  indoor: string[];
  swaps: string[];
  myth: { claim: string; truth: string };
}

const r1 = (value: number) => Math.round(value * 10) / 10;

export function buildFacts(place: string, data: Hourly, profile: Profile, choices: Choices): PlanFacts {
  const day = sliceDay(data);
  const windows = planVentilation(day);
  const now = data.nowIndex;
  const index = naqi(data.pm25[now] ?? 0, data.pm10[now] ?? 0);
  const before = simulate(profile, day, windows, NO_CHOICES);
  const after = simulate(profile, day, windows, choices);
  return {
    place,
    naqi: index.index,
    category: index.label,
    pm25: r1(data.pm25[now] ?? 0),
    pm10: r1(data.pm10[now] ?? 0),
    usAqi: Math.round(data.usAqi[now] ?? 0),
    character: smogCharacter(data.pm25[now] ?? 0, data.pm10[now] ?? 0),
    openWindows: windows.openRanges,
    bestOutdoor: { hour: hourLabel(windows.bestOutdoorHour), pm25: r1(windows.bestOutdoorPm) },
    household: (["infant", "child", "senior", "respiratory"] as const).filter((key) => profile[key]),
    home: { areaM2: profile.homeAreaM2, windows: profile.windows, cooking: profile.cooking, incense: profile.incense, hasPurifier: profile.purifierCadr > 0 },
    commute: { mode: profile.mode, km: profile.commuteKm },
    exerciseMin: profile.exerciseMin,
    choices,
    baseline: { indoorPm25: Math.round(before.indoorMean), cigarettes: r1(before.cigarettes) },
    withChoices: {
      indoorPm25: Math.round(after.indoorMean),
      cigarettes: r1(after.cigarettes),
      doseCutPercent: before.doseUg > 0 ? Math.round((1 - after.doseUg / before.doseUg) * 100) : 0,
    },
    co2SavedKgPerMonth: co2SavedKgPerMonth(profile, choices),
  };
}

/** A complete plan built from the same facts with plain rules, used when no AI key is set or the AI is unavailable. */
export function fallbackPlan(f: PlanFacts): Plan {
  const sensitive = f.household.length > 0;
  const who = sensitive ? `Because your household includes ${f.household.map((h) => (h === "respiratory" ? "someone with a breathing condition" : h === "senior" ? "an older adult" : h === "infant" ? "an infant" : "a child")).join(" and ")}, ` : "";
  const window = f.openWindows[0];
  return {
    headline: `${f.category} air in ${f.place} (India AQI ${f.naqi})`,
    summary: `${who}${f.category === "Good" || f.category === "Satisfactory" ? "normal routines are fine today" : "keep exposure low today"}. ${f.character} PM2.5 is ${f.pm25} µg/m³ right now.`,
    routine: [
      { time: "Morning", action: "Keep windows closed and do exercise or yoga indoors.", why: "Overnight smog usually peaks around sunrise, when the air layer near the ground is shallowest." },
      { time: window ? `Air out at ${window}` : "Midday", action: window ? "Open windows for 10 to 15 minutes to flush the home, then close them." : "No clean window is forecast: skip airing out and keep the home sealed.", why: window ? "This is the cleanest stretch of the day with a deeper air layer." : "Even the cleanest hour is not clean enough to be worth letting outdoor air in." },
      { time: `Outdoors at ${f.bestOutdoor.hour}`, action: "If you need to go out or exercise outside, do it in this hour.", why: `Forecast PM2.5 is lowest then (${f.bestOutdoor.pm25} µg/m³).` },
      { time: "Evening", action: f.home.cooking === "induction" ? "Close windows before the evening smog builds up." : "Cook with the exhaust fan on and keep the kitchen door closed.", why: "Cooking adds fine particles indoors on top of what comes in from outside." },
      { time: "Night", action: "Seal the bedroom and run a purifier or a Corsi-Rosenthal box on a quiet setting.", why: "Sleep is eight hours of breathing the same room's air." },
    ],
    indoor: [
      "Build a Corsi-Rosenthal box: a box fan with four MERV-13 filters. It is a low-cost way to clean a room.",
      "Seal gaps around windows and doors with weatherstrip tape.",
      "Damp-mop and wipe surfaces instead of dry sweeping, which lifts settled dust back into the air.",
      f.home.incense ? "Skip incense and dhoop on smog days, or burn them with the window cracked in a clean-air window." : "Avoid burning anything indoors on smog days.",
    ],
    swaps:
      f.commute.mode === "car" && f.commute.km > 0
        ? ["Switch some car trips to the bus or metro: it cuts your commute emissions and a shared ride takes cars off the road.", "Carpool with a neighbour or colleague on the days you must drive."]
        : ["Keep your low-emission commute: it is already one of the most useful choices you can make for city air.", "Work from home on the worst days if your job allows it."],
    myth: { claim: "A cloth or surgical mask is enough on smog days.", truth: "They stop only some fine particles. A well-fitted N95 filters far more, but only if it seals to your face." },
  };
}

const str = (value: unknown, max: number): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const list = (value: unknown, min: number, max: number, each: number): string[] | null => {
  if (!Array.isArray(value)) return null;
  const items = value.map((v) => str(v, each)).filter(Boolean).slice(0, max);
  return items.length >= min ? items : null;
};

/** Accepts the model's JSON only if it has the right shape; text is trimmed and length-capped, never trusted as markup. */
export function readPlan(raw: unknown): Plan | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const routine = Array.isArray(r.routine)
    ? r.routine
        .map((item) => {
          const o = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
          return { time: str(o.time, 40), action: str(o.action, 220), why: str(o.why, 220) };
        })
        .filter((item) => item.time && item.action && item.why)
        .slice(0, 6)
    : [];
  const indoor = list(r.indoor, 3, 5, 200);
  const swaps = list(r.swaps, 2, 4, 200);
  const myth = (typeof r.myth === "object" && r.myth !== null ? r.myth : {}) as Record<string, unknown>;
  const headline = str(r.headline, 140);
  const summary = str(r.summary, 420);
  if (!headline || !summary || routine.length < 4 || !indoor || !swaps || !str(myth.claim, 140) || !str(myth.truth, 260)) return null;
  return { headline, summary, routine, indoor, swaps, myth: { claim: str(myth.claim, 140), truth: str(myth.truth, 260) } };
}
