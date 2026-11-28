import { Assistant } from "@/components/Assistant";

export default function Home() {
  return (
    <>
      <header className="top">
        <div className="wrap">
          <span className="brand">Saans</span> <span className="muted">सांस · a smog-smart day plan</span>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="wrap stack">
        <section className="hero" aria-labelledby="title">
          <h1 id="title">Breathe easier through smog season.</h1>
          <p>
            Tell Saans where you live and how your household lives. It reads today&apos;s live air data and builds a day plan: when to air out the home, when to
            step outside, how to clean your indoor air, and which swaps help the city, with the effect of every choice shown in numbers.
          </p>
        </section>
        <Assistant />
      </main>
      <footer className="wrap footer">
        <p>
          Air data: CAMS ENSEMBLE via Open-Meteo (a model forecast for your area, which can differ from the monitor nearest you). Saans gives general guidance, not medical
          advice: if someone in your home has a breathing or heart condition, follow your doctor&apos;s advice.
        </p>
      </footer>
    </>
  );
}
