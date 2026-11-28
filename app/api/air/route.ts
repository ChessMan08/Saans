import { guard, json } from "@/lib/guard";
import { fetchAir } from "@/lib/openmeteo";

export async function GET(request: Request): Promise<Response> {
  const refused = guard(request);
  if (refused) return refused;

  const params = new URL(request.url).searchParams;
  const lat = Number(params.get("lat"));
  const lon = Number(params.get("lon"));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return json({ error: "Invalid coordinates." }, 400);
  }
  try {
    const data = await fetchAir(lat, lon);
    return data ? json(data) : json({ error: "No air-quality data for this location yet." }, 404);
  } catch {
    return json({ error: "Air-quality data is unavailable right now. Please try again shortly." }, 502);
  }
}
