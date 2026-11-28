import { guard, json } from "@/lib/guard";
import { searchPlaces } from "@/lib/openmeteo";

export async function GET(request: Request): Promise<Response> {
  const refused = guard(request);
  if (refused) return refused;

  const query = (new URL(request.url).searchParams.get("q") ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (query.length < 2 || query.length > 80) return json({ error: "Enter a place name of 2 to 80 characters." }, 400);
  try {
    return json({ results: await searchPlaces(query) });
  } catch {
    return json({ error: "Place search is unavailable right now." }, 502);
  }
}
