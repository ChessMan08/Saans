import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Saans: a smog-smart day plan for your family",
  description:
    "Live air-quality data turned into a low-emission daily routine, indoor air hacks and sustainable swaps for your family, with the impact of every choice explained.",
};
export const viewport: Viewport = { themeColor: "#0b5d63", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Renders each request so the CSP nonce from proxy.ts can be applied to Next.js's own scripts and styles.
  await connection();
  return (
    <html lang="en">
      <body>
        <a className="skip" href="#main">
          Skip to main content
        </a>
        {children}
      </body>
    </html>
  );
}
