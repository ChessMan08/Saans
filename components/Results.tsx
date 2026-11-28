"use client";

import { useMemo, useState } from "react";
import { CR_BOX_CADR_M3H, cleanRoomUnits, co2SavedKgPerMonth, hourLabel, naqi, planVentilation, simulate, sliceDay, smogCharacter, type Hourly } from "@/lib/air";
import type { Place } from "@/lib/openmeteo";
import type { Plan } from "@/lib/plan";
import { NO_CHOICES, type Choices, type Profile } from "@/lib/profile";
import { Check, Num, Pick } from "./fields";
import { HourChart } from "./HourChart";

interface Props {
  place: Place;
  air: Hourly;
  profile: Profile;
  choices: Choices;
  onChoices: (choices: Choices) => void;
}

const SLOT_TEXT = { open: "Open windows", seal: "Keep sealed", neutral: "Neutral" } as const;
const MASKS = [["none", "No mask"], ["cloth", "Cloth or surgical mask"], ["n95", "Fitted N95 (sealed to the face)"]] as const;
const fmt = (value: number, digits = 0) => value.toLocaleString("en-IN", { maximumFractionDigits: digits });

export function Results({ place, air, profile, choices, onChoices }: Props) {
  // Everything below is derived from the 48 hourly values by tiny pure functions, so it recomputes instantly on every change.
  const day = useMemo(() => sliceDay(air), [air]);
  const windows = useMemo(() => planVentilation(day), [day]);
  const before = useMemo(() => simulate(profile, day, windows, NO_CHOICES), [profile, day, windows]);
  const after = useMemo(() => simulate(profile, day, windows, choices), [profile, day, windows, choices]);

  const pm25 = air.pm25[air.nowIndex] ?? 0;
  const pm10 = air.pm10[air.nowIndex] ?? 0;
  const now = naqi(pm25, pm10);
  const co2 = co2SavedKgPerMonth(profile, choices);
  const doseCut = before.doseUg > 0 ? Math.round((1 - after.doseUg / before.doseUg) * 100) : 0;
  const sensitive = profile.infant || profile.child || profile.senior || profile.respiratory;
  const dayWord = air.nowIndex >= 20 ? "Tomorrow" : "Today";

  const swaps: ReadonlyArray<readonly [Choices["swap"], string]> = [
    ["none", "Keep my current commute"],
    ["bus", "Switch to the bus"],
    ...(profile.mode === "car" ? ([["carpool", "Carpool"]] as const) : []),
    ...(profile.commuteKm <= 10 ? ([["walk_cycle", "Walk or cycle (short trips)"]] as const) : []),
  ];
  const swapValue = swaps.some(([value]) => value === choices.swap) ? choices.swap : "none";

  const [plan, setPlan] = useState<{ source: "ai" | "fallback"; plan: Plan } | null>(null);
  const [planStatus, setPlanStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function writePlan() {
    setBusy(true);
    setPlanStatus("Writing your plan…");
    try {
      const response = await fetch("/api/plan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lat: place.lat, lon: place.lon, place: place.name, profile, choices }),
      });
      const body = (await response.json()) as { source?: "ai" | "fallback"; plan?: Plan; error?: string };
      if (!response.ok || !body.plan || !body.source) throw new Error(body.error ?? "Could not write your plan.");
      setPlan({ source: body.source, plan: body.plan });
      setPlanStatus("Your plan is ready below.");
    } catch (error) {
      setPlanStatus(error instanceof Error ? error.message : "Could not write your plan.");
    } finally {
      setBusy(false);
    }
  }

  const [roomArea, setRoomArea] = useState(60);
  const [roomCeiling, setRoomCeiling] = useState(3);
  const [roomAch, setRoomAch] = useState(5);
  const [roomCadr, setRoomCadr] = useState(CR_BOX_CADR_M3H);
  const safe = (v: number, min: number, max: number, fallback: number) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);
  const room = cleanRoomUnits(safe(roomArea, 5, 2000, 60), safe(roomCeiling, 2, 8, 3), safe(roomAch, 1, 12, 5), safe(roomCadr, 50, 5000, CR_BOX_CADR_M3H));

  return (
    <>
      <section className="card stack" aria-labelledby="now">
        <h2 id="now">Right now in {place.name}</h2>
        <div className="grid">
          <div>
            <p className="big">{now.index}</p>
            <p>
              India AQI <span className={`badge ${now.tone}`}>{now.label}</span>
            </p>
          </div>
          <div>
            <p>
              <strong>PM2.5:</strong> {fmt(pm25, 1)} µg/m³
              <br />
              <strong>PM10:</strong> {fmt(pm10, 1)} µg/m³
              <br />
              <strong>US AQI:</strong> {fmt(air.usAqi[air.nowIndex] ?? 0)}
            </p>
            <p className="muted small">The two scales differ because they use different breakpoints. Saans uses India&apos;s because it is the one you hear on the news.</p>
          </div>
        </div>
        <p className={`banner ${now.tone}`}>{now.advice}</p>
        {sensitive && now.index > 100 ? (
          <p className="banner warn">The people in your household who are most sensitive feel smog first. Treat today as one level worse than the label says.</p>
        ) : null}
        <p>{smogCharacter(pm25, pm10)}</p>
      </section>

      <section className="card stack" aria-labelledby="day">
        <h2 id="day">{dayWord}&apos;s windows</h2>
        <HourChart pm25={day.pm25} slots={windows.slots} />
        <ul className="legend">
          <li><span className="swatch sw-open" aria-hidden="true" />Good time to air out</li>
          <li><span className="swatch sw-seal" aria-hidden="true" />Keep windows sealed</li>
          <li><span className="swatch sw-neutral" aria-hidden="true" />In between</li>
        </ul>
        <ul>
          <li>
            <strong>Air out the home:</strong> {windows.openRanges.length > 0 ? windows.openRanges.join(", ") : "no clean window is forecast, so keep it sealed and filter the air"}.
          </li>
          <li>
            <strong>Best time outdoors:</strong> around {hourLabel(windows.bestOutdoorHour)} (PM2.5 about {fmt(windows.bestOutdoorPm)} µg/m³).
          </li>
        </ul>
        <details>
          <summary>Hour-by-hour table</summary>
          <div className="scroll">
            <table>
              <caption>Forecast PM2.5 by hour</caption>
              <thead>
                <tr>
                  <th scope="col">Hour</th>
                  <th scope="col" className="n">PM2.5 (µg/m³)</th>
                  <th scope="col">What to do</th>
                </tr>
              </thead>
              <tbody>
                {day.pm25.map((value, h) => (
                  <tr key={h}>
                    <th scope="row">{hourLabel(h)}</th>
                    <td className="n">{fmt(value)}</td>
                    <td>{SLOT_TEXT[windows.slots[h] ?? "neutral"]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>

      <section className="card stack" aria-labelledby="try">
        <h2 id="try">3. Try a change and see the effect</h2>
        <fieldset>
          <legend>Your choices</legend>
          <Check label="Seal the home, and air it out only in the clean windows" checked={choices.seal} onChange={(v) => onChoices({ ...choices, seal: v })} />
          <Check label="Build a Corsi-Rosenthal box (box fan with four MERV-13 filters)" hint={`Adds about ${CR_BOX_CADR_M3H} m³/h of clean air to a room.`} checked={choices.crBox} onChange={(v) => onChoices({ ...choices, crBox: v })} />
          <Check label="Exercise at the cleanest time, or indoors if that is cleaner" checked={choices.shiftExercise} disabled={profile.exerciseMin === 0} onChange={(v) => onChoices({ ...choices, shiftExercise: v })} />
          <Check label="Use side streets when walking or cycling" checked={choices.sideStreets} onChange={(v) => onChoices({ ...choices, sideStreets: v })} />
          <Pick label="Mask outdoors" value={choices.mask} onChange={(v) => onChoices({ ...choices, mask: v })} options={MASKS} />
          <Pick label="Commute" value={swapValue} onChange={(v) => onChoices({ ...choices, swap: v })} options={swaps} />
        </fieldset>

        <div className="scroll" aria-live="polite">
          <table>
            <caption>What these choices change on a day like this</caption>
            <thead>
              <tr>
                <th scope="col">Measure</th>
                <th scope="col" className="n">Now</th>
                <th scope="col" className="n">With your choices</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Fine particles you breathe in (µg per day)</th>
                <td className="n">{fmt(before.doseUg)}</td>
                <td className="n">{fmt(after.doseUg)}</td>
              </tr>
              <tr>
                <th scope="row">Cigarette-equivalent per day</th>
                <td className="n">{fmt(before.cigarettes, 1)}</td>
                <td className="n">{fmt(after.cigarettes, 1)}</td>
              </tr>
              <tr>
                <th scope="row">Average PM2.5 indoors (µg/m³)</th>
                <td className="n">{fmt(before.indoorMean)}</td>
                <td className="n">{fmt(after.indoorMean)}</td>
              </tr>
              <tr>
                <th scope="row">Commute CO₂ saved per month</th>
                <td className="n">0 kg</td>
                <td className="n">{co2 === null ? "Not estimated for your vehicle" : `${fmt(co2, 1)} kg`}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className={doseCut < 0 ? "banner warn" : "banner info"}>
          {doseCut > 0
            ? `These choices cut the fine particles you inhale by about ${doseCut}% today.`
            : doseCut < 0
              ? `Careful: on a day like this these choices raise the particles you inhale by about ${-doseCut}%, because you breathe harder and spend more time outdoors when you walk or cycle. Pair them with side streets and a fitted N95.`
              : "Pick a choice above to see what it does."}
        </p>
        <details>
          <summary>How these numbers are estimated</summary>
          <ul className="small">
            <li>Indoor air uses a mass-balance model: outdoor air leaks in (80% of fine particles get through), particles settle at 0.2 per hour, and a purifier removes air at its rated clean-air rate.</li>
            <li>Air-change rates: 2.5 per hour with windows mostly open, 1.2 for part of the day, 0.6 mostly closed; 0.5 sealed; 3 when airing out.</li>
            <li>Breathing rates: 0.3 m³/h asleep, 0.6 at rest, 3 exercising, 1.2 on a commute (1.5 walking, 2.5 cycling), for an adult.</li>
            <li>Masks: a sealed N95 lets 5% through, a cloth mask about 75%. Side streets cut roadside exposure by about a third.</li>
            <li>A 24-hour average of 22 µg/m³ is roughly one cigarette a day (a common heuristic, not a medical measure).</li>
            <li>CO₂: petrol car 0.140 kg per km, intra-city bus 0.0152 kg per passenger-km, carpooling avoids 0.0547 kg per shared passenger-km; 26 commuting days a month.</li>
            <li>These are planning estimates for comparing choices, not measurements or health predictions.</li>
          </ul>
        </details>
      </section>

      <section className="card stack" aria-labelledby="plan">
        <h2 id="plan">4. Your personalised plan</h2>
        <p className="muted">Saans writes a plan around the numbers above: your household, your home, your commute and today&apos;s air.</p>
        <p>
          <button type="button" className="btn" onClick={() => void writePlan()} disabled={busy}>
            {busy ? "Writing…" : plan ? "Write it again" : "Write my plan"}
          </button>
        </p>
        <p role="status" aria-live="polite" className="muted small">
          {planStatus}
        </p>
        {plan ? (
          <article className="stack" aria-label="Your personalised plan">
            <p>
              <span className={`badge ${plan.source === "ai" ? "info" : "ok"}`}>{plan.source === "ai" ? "Written by Gemini" : "Built-in advice (AI unavailable)"}</span>
            </p>
            <h3>{plan.plan.headline}</h3>
            <p>{plan.plan.summary}</p>
            <ol>
              {plan.plan.routine.map((step) => (
                <li key={step.time + step.action}>
                  <strong>{step.time}:</strong> {step.action} <span className="muted">Why: {step.why}</span>
                </li>
              ))}
            </ol>
            <h3>Indoor air</h3>
            <ul>{plan.plan.indoor.map((tip) => <li key={tip}>{tip}</li>)}</ul>
            <h3>Greener swaps</h3>
            <ul>{plan.plan.swaps.map((tip) => <li key={tip}>{tip}</li>)}</ul>
            <p className="banner info">
              <strong>Myth:</strong> {plan.plan.myth.claim} <strong>Reality:</strong> {plan.plan.myth.truth}
            </p>
          </article>
        ) : null}
      </section>

      <section className="card stack" aria-labelledby="community">
        <h2 id="community">For your community: a clean room</h2>
        <p className="muted">Schools, RWAs and community halls can give people a clean-air refuge. Size one here.</p>
        <div className="grid">
          <Num label="Room floor area (m²)" value={roomArea} onChange={setRoomArea} min={5} max={2000} />
          <Num label="Ceiling height (m)" value={roomCeiling} onChange={setRoomCeiling} min={2} max={8} />
          <Num label="Air changes per hour" hint="4 to 6 is typical for a clean room." value={roomAch} onChange={setRoomAch} min={1} max={12} />
          <Num label="Clean-air rate per unit (m³/h)" hint="A Corsi-Rosenthal box is about 680." value={roomCadr} onChange={setRoomCadr} min={50} max={5000} />
        </div>
        <p className="banner info" aria-live="polite">
          A {fmt(room.volumeM3)} m³ room needs {fmt(room.requiredCadrM3h)} m³/h of clean air, which is <strong>{room.units} unit{room.units === 1 ? "" : "s"}</strong>.
        </p>
      </section>
    </>
  );
}
