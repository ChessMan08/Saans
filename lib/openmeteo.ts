import type { Hourly } from "./air";

const AIR_URL = "https://air-quality-api.open-meteo.com/v1/air-quality";
const WEATHER_URL = "https://api.open-meteo.com/v1/forecast";
const GEO_URL = "https://geocoding-api.open-meteo.com/v1/search";
const CACHE_SECONDS = 1800; // the underlying model updates a few times a day; 30 minutes is plenty fresh
const TIMEOUT_MS = 8000;

export interface Place {
  name: string;
  region: string;
  lat: number;
  lon: number;
}

const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits;

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, { next: { revalidate: CACHE_SECONDS }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`upstream ${response.status}`);
  return response.json();
}

export async function searchPlaces(query: string): Promise<Place[]> {
  const params = new URLSearchParams({ name: query, count: "5", language: "en", format: "json" });
  const body = (await getJson(`${GEO_URL}?${params}`)) as { results?: Array<{ name: string; admin1?: string; country?: string; latitude: number; longitude: number }> };
  return (body.results ?? []).map((r) => ({
    name: r.name,
    region: [r.admin1, r.country].filter(Boolean).join(", "),
    lat: round(r.latitude, 2),
    lon: round(r.longitude, 2),
  }));
}

/** Fills gaps (nulls) from the nearest known value; null if the series has no data at all. */
function fill(series: ReadonlyArray<number | null> | undefined, length: number): number[] | null {
  if (!series || series.length < length) return null;
  const out: number[] = [];
  let last: number | null = series.find((v): v is number => typeof v === "number") ?? null;
  if (last === null) return null;
  for (let i = 0; i < length; i++) {
    const value = series[i];
    if (typeof value === "number") last = value;
    out.push(round(last as number, 1));
  }
  return out;
}

interface AirResponse {
  utc_offset_seconds?: number;
  hourly?: { time?: string[]; pm2_5?: Array<number | null>; pm10?: Array<number | null>; us_aqi?: Array<number | null> };
}
interface WeatherResponse {
  hourly?: { boundary_layer_height?: Array<number | null> };
}

/**
 * Two upstream calls in parallel, each cached by coordinates. Coordinates are
 * rounded to 2 decimals (about 1 km): that is finer than the model's own
 * resolution, makes cache hits likely, and avoids passing a precise location on.
 * Boundary-layer height is optional; the plan degrades gracefully without it.
 */
export async function fetchAir(lat: number, lon: number): Promise<Hourly | null> {
  const location = { latitude: String(round(lat, 2)), longitude: String(round(lon, 2)), timezone: "auto", forecast_days: "2" };
  const [air, weather] = await Promise.all([
    getJson(`${AIR_URL}?${new URLSearchParams({ ...location, hourly: "pm2_5,pm10,us_aqi" })}`) as Promise<AirResponse>,
    getJson(`${WEATHER_URL}?${new URLSearchParams({ ...location, hourly: "boundary_layer_height" })}`).catch(() => null) as Promise<WeatherResponse | null>,
  ]);

  const pm25 = fill(air.hourly?.pm2_5, 48);
  const pm10 = fill(air.hourly?.pm10, 48);
  const usAqi = fill(air.hourly?.us_aqi, 48);
  if (!pm25 || !pm10 || !usAqi) return null;

  const localHour = new Date(Date.now() + (air.utc_offset_seconds ?? 0) * 1000).toISOString().slice(0, 13);
  const found = (air.hourly?.time ?? []).findIndex((t) => t.startsWith(localHour));
  return { pm25, pm10, usAqi, pbl: fill(weather?.hourly?.boundary_layer_height, 48), nowIndex: found >= 0 ? found % 24 : 12 };
}
