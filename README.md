# Saans: a smog-smart day plan for your family

**Saans** (सांस, "breath") is a GenAI assistant for families and communities in cities with severe winter smog. It reads **live air data for your location**, then builds a day plan around your household: when to air out the home, when to step outside, how to clean your indoor air and which swaps help the city. Every choice shows its **direct, quantified impact**.

## What it does (mapped to the challenge)

| Challenge requirement | In Saans |
|---|---|
| Tailored to location | Live PM2.5 / PM10 / AQI for any place (search or "use my location"), India AQI (CPCB) alongside US AQI |
| Low-emission daily routines | A 24-hour window chart: when to air out, when to keep sealed, the cleanest hour to be outdoors; commute swaps (bus, carpool, walk or cycle) |
| Indoor air quality hacks | Indoor PM2.5 model for your home (windows, cooking, incense, purifier), Corsi-Rosenthal box, sealing, damp-mopping |
| Sustainable alternatives | Commute CO₂ saved per month using documented emission factors |
| Clearly explain the impact of choices | A before/after table: particles you breathe in per day, cigarette-equivalent, indoor PM2.5, CO₂. Honest about trade-offs (cycling in smog can *raise* your dose) |
| Families and communities | Household profile (infant, child, older adult, asthma or heart condition) plus a community **clean-room sizing** tool for schools and RWAs |
| GenAI | Gemini writes the personalised plan: morning to night routine with reasons, indoor tips, swaps and a myth-buster |

**Design principle: code does the numbers, the model explains them.** All arithmetic is deterministic code in `lib/air.ts`. The model only receives those computed facts and is told never to invent or calculate numbers. If no API key is set, or the model is unavailable, a built-in plan built from the same facts is shown, clearly labelled.

## How it works

```
Browser ── /api/geo  ──► Open-Meteo geocoding
        ── /api/air  ──► Open-Meteo air quality + boundary-layer height (cached 30 min, rounded coordinates)
        ── /api/plan ──► recomputes facts server-side ─► Gemini (JSON schema) ─► validated plan, or built-in fallback
```

The 48 hourly values are small enough that every what-if recomputes instantly in the browser with the same pure functions the server uses (`lib/air.ts`), so the numbers on screen and the numbers given to the AI cannot disagree.

## Efficiency

- Three dependencies at runtime: `next`, `react`, `react-dom`. No UI library, no validation library, no GenAI SDK (plain `fetch` to the Gemini REST API).
- Upstream data is cached for 30 minutes by rounded coordinates; the two Open-Meteo calls run in parallel; the payload is trimmed to 48 rounded numbers per series.
- All calculations are O(24) or O(n log n) over 24 values. Derived values are memoised and recompute only when their inputs change.
- Memory is bounded: the rate limiter table is capped at 1,000 entries and evicts oldest first; nothing else is held server-side. The user's profile lives in `localStorage`.
- About 1.8 KB of CSS (gzipped), system fonts, no images, charts drawn as SVG.

## Security

- Strict per-request **nonce-based CSP** with `strict-dynamic` and no `unsafe-inline` for scripts or styles (verified in a real browser: zero violations), plus HSTS, `X-Frame-Options`, `nosniff`, COOP/CORP, Permissions-Policy.
- The Gemini key is read only on the server. The browser never calls a third party (`connect-src 'self'`).
- Every API route: same-origin check, per-IP rate limit, body-size cap, strict validation. The profile reader clamps numbers and ignores unknown keys. The server **recomputes** every number and trusts nothing numeric from the client.
- Prompt-injection hardening: user text is limited to a sanitised place name; data is wrapped in `<user_data>`; model output must match a schema and is length-capped before it is rendered as plain text.

## Accessibility

Skip link, landmarks, every control labelled, live regions for status, a table alternative for the chart (nothing depends on colour), 44 px targets, visible focus, reduced-motion and forced-colours support, 200% zoom reflow. An axe-core audit (WCAG 2.0 to 2.2 AA plus best practices, including colour contrast) reports **no violations**.

## Assumptions and sources

Estimates are for comparing choices, not measurements or health predictions; the app shows its assumptions under "How these numbers are estimated".

- **India AQI**: CPCB National AQI breakpoints for PM2.5 and PM10 (the worse of the two).
- **Air data**: CAMS ENSEMBLE model via Open-Meteo. It is a forecast for your area and can differ from the nearest ground monitor.
- **Indoor air**: steady-state mass balance (penetration 0.8, deposition 0.2 per hour, air-change rates by window habit, purifier clean-air rate). Cooking and incense emission rates are typical-range assumptions.
- **Breathing rates**: 0.3 m³/h asleep, 0.6 at rest, 3 exercising, 1.2 commuting (adult).
- **Masks**: sealed N95 lets 5% through; cloth about 75%. **Side streets**: about a third lower exposure.
- **Cigarette-equivalent**: 22 µg/m³ over 24 h ≈ 1 cigarette a day (Berkeley Earth heuristic).
- **CO₂**: petrol car 0.140 kg/km (WRI India), intra-city bus 0.0152 kg/passenger-km, carpool avoids 0.0547 kg/passenger-km (Project Drawdown); 26 commuting days a month. No number is shown for modes without a documented factor.
- **Corsi-Rosenthal box**: about 401 CFM (about 680 m³/h) for a four-filter build. **Clean room**: 4 to 6 air changes per hour.

Saans gives general guidance, not medical advice.

## Run it

```bash
npm install
npm run dev          # http://localhost:3000
```

Live air data needs no key. For the Gemini-written plan, add a free key from <https://aistudio.google.com/apikey>:

```bash
cp .env.example .env.local    # set GEMINI_API_KEY
npm run check:ai              # optional: verifies your key and model
```

**Deploy on Vercel:** import the repository and, optionally, add `GEMINI_API_KEY` under Settings, Environment Variables. No other configuration is needed.

```bash
npm test         # 24 tests: calculations, input handling, API behaviour
npm run lint && npm run typecheck
```

## Limitations

- Modelled air data, not a ground monitor; resolution is a few tens of kilometres.
- Rate limiting is in memory, per server instance.
- Hourly forecasts are only as good as the underlying model.
