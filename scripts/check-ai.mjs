// Verifies your Gemini key with the same request shape the app uses:  GEMINI_API_KEY=... npm run check:ai
const key = process.env.GEMINI_API_KEY?.trim();
if (!key) {
  console.error("Set GEMINI_API_KEY first (https://aistudio.google.com/apikey).");
  process.exit(1);
}
for (const model of ["gemini-3.5-flash-lite", "gemini-3.6-flash"]) {
  const started = performance.now();
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: "Give one tip for clean indoor air." }] }],
      generationConfig: { responseMimeType: "application/json", responseJsonSchema: { type: "object", properties: { tip: { type: "string" } }, required: ["tip"] }, maxOutputTokens: 200 },
    }),
  });
  const ms = Math.round(performance.now() - started);
  if (response.ok) {
    console.log(`OK   ${model} (${ms} ms):`, (await response.json()).candidates?.[0]?.content?.parts?.[0]?.text);
    process.exit(0);
  }
  console.log(`FAIL ${model}: HTTP ${response.status} (${ms} ms)`);
}
process.exit(1);
