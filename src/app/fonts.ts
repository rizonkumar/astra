import {
  Bricolage_Grotesque,
  Cascadia_Code,
  Fira_Code,
  Geist,
  Geist_Mono,
  IBM_Plex_Mono,
  IBM_Plex_Sans,
  Inter,
  JetBrains_Mono,
} from "next/font/google";

import { cn } from "@/lib/utils";

/*
 * Every font Settings → Appearance offers. The defaults (Bricolage, IBM Plex
 * Sans, JetBrains Mono) are preloaded; the rest only declare @font-face, so
 * the browser fetches their files the first time a user picks them.
 */

const display = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin"],
  weight: ["600", "700"],
  display: "swap",
});

const sans = IBM_Plex_Sans({
  variable: "--font-plex-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

const mono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
});

const geist = Geist({
  variable: "--font-geist",
  subsets: ["latin"],
  display: "swap",
  preload: false,
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
  preload: false,
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
  preload: false,
});

const firaCode = Fira_Code({
  variable: "--font-fira-code",
  subsets: ["latin"],
  display: "swap",
  preload: false,
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
  preload: false,
});

const cascadia = Cascadia_Code({
  variable: "--font-cascadia-code",
  subsets: ["latin"],
  display: "swap",
  preload: false,
});

/** The `--font-*` variable classes, set on <html> so theme variables can use them. */
export const fontVariables = cn(
  display.variable,
  sans.variable,
  mono.variable,
  geist.variable,
  inter.variable,
  geistMono.variable,
  firaCode.variable,
  plexMono.variable,
  cascadia.variable,
);
