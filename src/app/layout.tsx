import type { Metadata } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { ThemeScript } from "@/components/theme/ThemeScript";
import "./globals.css";

// Self-hosted so a build never depends on reaching Google Fonts.
const nunito = localFont({
  src: "./fonts/nunito-latin-wght-normal.woff2",
  weight: "200 1000",
  display: "swap",
  variable: "--font-sans",
});

const robotoMono = localFont({
  src: "./fonts/roboto-mono-latin-wght-normal.woff2",
  weight: "100 700",
  display: "swap",
  variable: "--font-mono",
});

export const metadata: Metadata = {
  title: {
    default: "Cadence: interview practice built on a skill graph",
    template: "%s | Cadence",
  },
  description:
    "Cadence tracks 140 interview skills across algorithms, SQL and core CS. It rebuilds your daily queue after every attempt and estimates your pass odds from 1,000 simulated hiring loops.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${nunito.variable} ${robotoMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <meta name="color-scheme" content="light dark" />
        <ThemeScript />
      </head>
      <body>
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        {children}
      </body>
    </html>
  );
}
