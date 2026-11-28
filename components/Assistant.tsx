"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { Hourly } from "@/lib/air";
import type { Place } from "@/lib/openmeteo";
import { COOKING, DEFAULT_PROFILE, MODES, NO_CHOICES, WINDOW_HABITS, readChoices, readProfile, type Choices, type Profile } from "@/lib/profile";
import { Check, HourPick, Num, Pick } from "./fields";
import { Results } from "./Results";

const STORAGE_KEY = "saans:v1";
const MODE_LABELS = { car: "Car", two_wheeler: "Two-wheeler", bus: "Bus", metro: "Metro", walk: "Walk", cycle: "Cycle", wfh: "Work from home" } as const;
const WINDOW_LABELS = { mostly: "Mostly open", sometimes: "Open for part of the day", rarely: "Mostly closed" } as const;
const COOKING_LABELS = { lpg: "LPG gas", induction: "Induction or electric", biomass: "Wood, coal or dung cakes" } as const;
const DELHI: Place = { name: "Delhi", region: "Delhi, India", lat: 28.64, lon: 77.22 };

interface Status {
  kind: "idle" | "loading" | "error" | "ready";
  message: string;
}

const pairs = <T extends string>(list: readonly T[], labels: Record<T, string>) => list.map((value) => [value, labels[value]] as const);

export function Assistant() {
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Place[]>([]);
  const [place, setPlace] = useState<Place | null>(null);
  const [air, setAir] = useState<Hourly | null>(null);
  const [rawProfile, setRawProfile] = useState<Profile>(DEFAULT_PROFILE);
  const [rawChoices, setRawChoices] = useState<Choices>(NO_CHOICES);
  const [status, setStatus] = useState<Status>({ kind: "idle", message: "" });
  const loader = useRef<AbortController | null>(null);
  const restored = useRef(false);

  // Raw state may hold half-typed values; everything downstream uses the sanitised copies.
  const profile = useMemo(() => readProfile(rawProfile), [rawProfile]);
  const choices = useMemo(() => readChoices(rawChoices), [rawChoices]);

  async function loadAir(target: Place) {
    loader.current?.abort();
    const controller = new AbortController();
    loader.current = controller;
    setPlace(target);
    setAir(null);
    setMatches([]);
    setStatus({ kind: "loading", message: `Loading live air quality for ${target.name}…` });
    try {
      const response = await fetch(`/api/air?lat=${target.lat}&lon=${target.lon}`, { signal: controller.signal });
      const body = (await response.json()) as Hourly & { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load air quality.");
      setAir(body);
      setStatus({ kind: "ready", message: `Air quality loaded for ${target.name}.` });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setStatus({ kind: "error", message: error instanceof Error ? error.message : "Could not load air quality." });
    }
  }

  // Restore the household and last place once on arrival (deferred a tick so it is not a synchronous set-state in an effect).
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as { place?: Place; profile?: unknown; choices?: unknown } | null;
        if (saved) {
          setRawProfile(readProfile(saved.profile));
          setRawChoices(readChoices(saved.choices));
          const p = saved.place;
          if (p && typeof p.name === "string" && Number.isFinite(p.lat) && Number.isFinite(p.lon)) void loadAir({ name: p.name.slice(0, 80), region: String(p.region ?? "").slice(0, 80), lat: p.lat, lon: p.lon });
        }
      } catch {
        /* a corrupted entry just means a fresh start */
      }
      restored.current = true;
    }, 0);
    return () => {
      clearTimeout(timer);
      loader.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!restored.current) return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ place, profile, choices }));
      } catch {
        /* storage blocked or full: the page still works */
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [place, profile, choices]);

  async function search(event: FormEvent) {
    event.preventDefault();
    if (query.trim().length < 2) {
      setStatus({ kind: "error", message: "Type at least two letters of your city or area." });
      return;
    }
    setStatus({ kind: "loading", message: "Searching…" });
    try {
      const response = await fetch(`/api/geo?q=${encodeURIComponent(query.trim())}`);
      const body = (await response.json()) as { results?: Place[]; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Search failed.");
      setMatches(body.results ?? []);
      setStatus(
        body.results?.length ? { kind: "ready", message: `${body.results.length} place${body.results.length === 1 ? "" : "s"} found. Choose yours below.` } : { kind: "error", message: "No places found. Try a nearby city." },
      );
    } catch (error) {
      setStatus({ kind: "error", message: error instanceof Error ? error.message : "Search failed." });
    }
  }

  function useMyLocation() {
    if (!navigator.geolocation) {
      setStatus({ kind: "error", message: "Your browser cannot share its location. Search for your city instead." });
      return;
    }
    setStatus({ kind: "loading", message: "Asking your browser for your location…" });
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => void loadAir({ name: "Your location", region: "", lat: Math.round(coords.latitude * 100) / 100, lon: Math.round(coords.longitude * 100) / 100 }),
      () => setStatus({ kind: "error", message: "Location was not shared. Search for your city instead." }),
      { timeout: 10_000, maximumAge: 600_000 },
    );
  }

  const set = <K extends keyof Profile>(key: K, value: Profile[K]) => setRawProfile((current) => ({ ...current, [key]: value }));

  return (
    <>
      <section className="card" aria-labelledby="where">
        <h2 id="where">1. Where do you live?</h2>
        <form onSubmit={search} role="search">
          <label className="field">
            <span>City or area</span>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} maxLength={80} autoComplete="off" placeholder="For example Delhi, Lucknow, Noida" />
          </label>
        </form>
        <div className="row">
          <button type="button" className="btn" onClick={search}>
            Search
          </button>
          <button type="button" className="btn quiet" onClick={useMyLocation}>
            Use my location
          </button>
          <button type="button" className="btn quiet" onClick={() => void loadAir(DELHI)}>
            Try Delhi
          </button>
        </div>
        {matches.length > 0 ? (
          <ul aria-label="Matching places" className="row plain">
            {matches.map((match) => (
              <li key={`${match.lat},${match.lon}`}>
                <button type="button" className="btn quiet" onClick={() => void loadAir(match)}>
                  {match.name}
                  {match.region ? `, ${match.region}` : ""}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <p role={status.kind === "error" ? "alert" : "status"} className={status.kind === "error" ? "banner bad" : "muted small"} aria-live="polite">
          {status.message}
        </p>
      </section>

      <section className="card" aria-labelledby="household">
        <h2 id="household">2. Your household</h2>
        <p className="muted">Saved only in this browser. Change anything and the plan below updates instantly.</p>
        <div className="grid">
          <fieldset>
            <legend>Who is at home?</legend>
            <Check label="An infant or toddler" checked={rawProfile.infant} onChange={(v) => set("infant", v)} />
            <Check label="A child" checked={rawProfile.child} onChange={(v) => set("child", v)} />
            <Check label="An older adult (60+)" checked={rawProfile.senior} onChange={(v) => set("senior", v)} />
            <Check label="Someone with asthma, a lung or a heart condition" checked={rawProfile.respiratory} onChange={(v) => set("respiratory", v)} />
          </fieldset>
          <fieldset>
            <legend>Your home</legend>
            <Num label="Floor area (m²)" value={rawProfile.homeAreaM2} onChange={(v) => set("homeAreaM2", v)} min={10} max={400} />
            <Pick label="Windows are" value={rawProfile.windows} onChange={(v) => set("windows", v)} options={pairs(WINDOW_HABITS, WINDOW_LABELS)} />
            <Pick label="You cook with" value={rawProfile.cooking} onChange={(v) => set("cooking", v)} options={pairs(COOKING, COOKING_LABELS)} />
            <Check label="Incense or dhoop is burned at home" checked={rawProfile.incense} onChange={(v) => set("incense", v)} />
            <Num label="Air purifier clean-air rate (m³/h)" hint="0 if you have none. Look for CADR on the box." value={rawProfile.purifierCadr} onChange={(v) => set("purifierCadr", v)} min={0} max={2000} />
          </fieldset>
          <fieldset>
            <legend>Daily routine</legend>
            <Pick label="Main way of getting around" value={rawProfile.mode} onChange={(v) => set("mode", v)} options={pairs(MODES, MODE_LABELS)} />
            <Num label="Round-trip distance per day (km)" value={rawProfile.commuteKm} onChange={(v) => set("commuteKm", v)} min={0} max={200} />
            <HourPick label="You usually leave at" value={rawProfile.commuteHour} onChange={(v) => set("commuteHour", v)} />
            <Num label="Outdoor exercise (minutes a day)" value={rawProfile.exerciseMin} onChange={(v) => set("exerciseMin", v)} min={0} max={240} />
            <HourPick label="Usually exercise at" value={rawProfile.exerciseHour} onChange={(v) => set("exerciseHour", v)} />
          </fieldset>
        </div>
      </section>

      {place && air ? <Results place={place} air={air} profile={profile} choices={choices} onChoices={setRawChoices} /> : null}
    </>
  );
}
