import { afterEach, describe, expect, it, vi } from "vitest";
import type { Hourly } from "@/lib/air";
import { generatePlan } from "@/lib/gemini";
import { fetchAir } from "@/lib/openmeteo";
import { buildFacts, fallbackPlan, readPlan } from "@/lib/plan";
import { DEFAULT_PROFILE, NO_CHOICES } from "@/lib/profile";

const pm25 = Array.from({ length: 48 }, (_, i) => 60 + 100 * Math.abs(Math.cos(((i % 24) / 24) * Math.PI)));
const data: Hourly = { pm25, pm10: pm25.map((v) => v * 1.6), usAqi: pm25.map((v) => v * 1.5), pbl: pm25.map((_, i) => ((i % 24) < 8 ? 150 : 900)), nowIndex: 10 };
const facts = buildFacts("Delhi", data, { ...DEFAULT_PROFILE, senior: true }, { ...NO_CHOICES, seal: true, crBox: true });

afterEach(() => vi.unstubAllGlobals());

describe("plan facts and fallback", () => {
  it("computes every number on the server and reflects the household", () => {
    expect(facts.household).toEqual(["child", "senior"]);
    expect(facts.withChoices.doseCutPercent).toBeGreaterThan(0);
    expect(facts.withChoices.indoorPm25).toBeLessThan(facts.baseline.indoorPm25);
  });
  it("the built-in plan is complete and passes the same validation as the model's output", () => {
    const plan = fallbackPlan(facts);
    expect(readPlan(plan)).toEqual(plan);
    expect(plan.routine.length).toBeGreaterThanOrEqual(4);
  });
});

describe("readPlan", () => {
  it("rejects malformed or incomplete model output and caps text length", () => {
    expect(readPlan(null)).toBeNull();
    expect(readPlan({ headline: "x" })).toBeNull();
    const good = fallbackPlan(facts);
    expect(readPlan({ ...good, summary: "s".repeat(5000) })?.summary.length).toBe(420);
    expect(readPlan({ ...good, routine: good.routine.slice(0, 2) })).toBeNull();
  });
});

describe("generatePlan (Gemini)", () => {
  const ok = (body: unknown, status = 200) => vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));
  const reply = (text: string) => ({ candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }] });

  it("returns null without an API key and never calls the network", async () => {
    const fetchImpl = vi.fn();
    expect(await generatePlan(facts, undefined, fetchImpl)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it("parses a valid structured reply and sends the key as a header, not in the URL", async () => {
    const fetchImpl = ok(reply(JSON.stringify(fallbackPlan(facts))));
    const plan = await generatePlan(facts, "secret-key", fetchImpl);
    expect(plan?.headline).toContain("Delhi");
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).not.toContain("secret-key");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("secret-key");
    expect(String(init.body)).not.toContain("temperature");
  });
  it("falls back (null) on rate limits, invalid JSON and truncated output", async () => {
    expect(await generatePlan(facts, "k", ok({}, 429))).toBeNull();
    expect(await generatePlan(facts, "k", ok(reply("not json")))).toBeNull();
    expect(await generatePlan(facts, "k", ok({ candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: "{}" }] } }] }))).toBeNull();
  });
  it("tries the next model only when a model id is unknown (404)", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(new Response("{}", { status: 404 })).mockResolvedValueOnce(new Response(JSON.stringify(reply(JSON.stringify(fallbackPlan(facts))))));
    expect(await generatePlan(facts, "k", fetchImpl)).not.toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe("fetchAir", () => {
  const hours = Array.from({ length: 48 }, (_, i) => `2026-11-02T${String(i % 24).padStart(2, "0")}:00`);
  it("reads Open-Meteo responses, fills gaps and tolerates missing boundary-layer data", async () => {
    const air = { utc_offset_seconds: 0, hourly: { time: hours, pm2_5: [null, ...Array(47).fill(120)], pm10: Array(48).fill(200), us_aqi: Array(48).fill(180) } };
    vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve(url.includes("air-quality") ? new Response(JSON.stringify(air)) : new Response("{}", { status: 500 }))));
    const result = await fetchAir(28.6389, 77.2191);
    expect(result?.pm25).toHaveLength(48);
    expect(result?.pm25[0]).toBe(120);
    expect(result?.pbl).toBeNull();
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toContain("latitude=28.64");
  });
  it("returns null when the upstream has no data", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify({ hourly: { pm2_5: Array(48).fill(null), pm10: [], us_aqi: [] } })))));
    expect(await fetchAir(1, 1)).toBeNull();
  });
});
