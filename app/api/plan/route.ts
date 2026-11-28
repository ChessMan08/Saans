import { generatePlan } from "@/lib/gemini";
import { guard, json } from "@/lib/guard";
import { fetchAir } from "@/lib/openmeteo";
import { buildFacts, fallbackPlan } from "@/lib/plan";
import { readChoices, readProfile } from "@/lib/profile";

export const maxDuration = 30;
const MAX_BODY_BYTES = 8 * 1024;

export async function POST(request: Request): Promise<Response> {
  const refused = guard(request);
  if (refused) return refused;

  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return json({ error: "Request too large." }, 413);
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return json({ error: "Request too large." }, 413);

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    body = typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return json({ error: "Invalid JSON." }, 400);
  }
  const lat = Number(body.lat);
  const lon = Number(body.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return json({ error: "Invalid coordinates." }, 400);

  try {
    const data = await fetchAir(lat, lon);
    if (!data) return json({ error: "No air-quality data for this location yet." }, 404);
    // The server recomputes every number itself; nothing numeric from the browser is trusted.
    const place = typeof body.place === "string" ? body.place.slice(0, 80) : "your area";
    const facts = buildFacts(place, data, readProfile(body.profile), readChoices(body.choices));
    const ai = await generatePlan(facts, process.env.GEMINI_API_KEY);
    return json(ai ? { source: "ai", plan: ai } : { source: "fallback", plan: fallbackPlan(facts) });
  } catch {
    return json({ error: "Could not build your plan right now. Please try again." }, 502);
  }
}
