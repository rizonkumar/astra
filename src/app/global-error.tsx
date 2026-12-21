"use client";

import { useEffect } from "react";
import * as Sentry from "@sentry/nextjs";

import { MARK_PATHS } from "@/components/brand/logo";

interface GlobalErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/**
 * Replaces the root layout when it crashes, so it can't rely on globals.css,
 * fonts or providers. Inline styles mirror the dark tokens.
 */
const GlobalError = ({ error }: GlobalErrorProps) => {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "grid",
          placeItems: "center",
          background: "oklch(0.155 0 0)",
          color: "oklch(0.94 0 0)",
          fontFamily: "ui-sans-serif, sans-serif",
        }}
      >
        <main style={{ maxWidth: 440, padding: 24 }}>
          <svg
            viewBox="0 0 32 32"
            width="28"
            height="28"
            fill="oklch(0.94 0 0)"
            aria-hidden
          >
            {MARK_PATHS.map((d) => (
              <path key={d} d={d} />
            ))}
          </svg>
          <h1 style={{ fontSize: 24, margin: "20px 0 8px" }}>
            Flint failed to load
          </h1>
          <p
            style={{
              color: "oklch(0.7 0 0)",
              lineHeight: 1.6,
              margin: "0 0 20px",
            }}
          >
            Something broke before the app could start. Your files are saved.
            Reload to try again.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              background: "oklch(0.96 0 0)",
              color: "oklch(0.17 0 0)",
              border: 0,
              borderRadius: 6,
              padding: "8px 14px",
              font: "inherit",
              fontWeight: 500,
              cursor: "pointer",
            }}
          >
            Reload
          </button>
        </main>
      </body>
    </html>
  );
};

export default GlobalError;
