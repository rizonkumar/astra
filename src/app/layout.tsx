import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";

import { Providers } from "@/components/providers";
import { Toaster } from "@/components/ui/sonner";
import { appearanceScript } from "@/lib/appearance/script";
import { THEMES } from "@/lib/themes";
import { themesToCss } from "@/lib/themes/css";
import { cn } from "@/lib/utils";

import { fontVariables } from "./fonts";
import "./globals.css";

/** Every colour theme's tokens, keyed by `data-theme` on <html>. */
const themeCss = themesToCss(THEMES);

/** The site's origin as a URL; a value without a scheme gets https, and an unusable one falls back to localhost. */
const resolveSiteUrl = () => {
  const configured =
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (!configured) return new URL("http://localhost:3000");
  try {
    return new URL(
      /^https?:\/\//i.test(configured) ? configured : `https://${configured}`,
    );
  } catch {
    return new URL("http://localhost:3000");
  }
};

const description =
  "Flint is an AI-native code editor in the browser. Bring your own model: Gemini, OpenAI, Claude, Grok, or local Ollama.";

export const metadata: Metadata = {
  metadataBase: resolveSiteUrl(),
  title: {
    default: "Flint — the AI code editor that runs on any model",
    template: "%s · Flint",
  },
  description,
  applicationName: "Flint",
  openGraph: {
    type: "website",
    siteName: "Flint",
    title: "Flint — the AI code editor that runs on any model",
    description,
  },
  twitter: {
    card: "summary_large_image",
    title: "Flint — the AI code editor that runs on any model",
    description,
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0d0e11" },
    { media: "(prefers-color-scheme: light)", color: "#f6f7f9" },
  ],
  colorScheme: "dark light",
};

/** Reads the request for the nonce of its security policy, so no page is prerendered. */
export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html
      lang="en"
      data-theme="flint-dark"
      className={cn("dark", fontVariables)}
      suppressHydrationWarning
    >
      <head>
        <style
          id="flint-themes"
          dangerouslySetInnerHTML={{ __html: themeCss }}
        />
        {/* Browsers hide a nonce from the page, so React sees another value. */}
        <script
          nonce={nonce}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: appearanceScript }}
        />
      </head>
      <body>
        <Providers nonce={nonce}>
          {children}
          <Toaster />
        </Providers>
      </body>
    </html>
  );
}
