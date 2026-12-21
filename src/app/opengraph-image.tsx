import { ImageResponse } from "next/og";

import { MARK_PATHS } from "@/components/brand/logo";
import { PROVIDER_LIST } from "@/lib/ai/model-ref";

export const alt = "Flint — the AI code editor that runs on any model";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const FONT_TIMEOUT_MS = 3000;

const HEADLINE = "Ship code with any model at the helm.";

const COLORS = {
  background: "#0d0e11",
  foreground: "#e6e8ea",
  muted: "#8e9398",
  border: "#292c2f",
  spark: "#f2f2f2",
};

/** Fetches a subset of a Google font as TTF; returns null offline so the image still renders. */
const loadGoogleFont = async (family: string, weight: number, text: string) => {
  try {
    const query = `family=${encodeURIComponent(family)}:wght@${weight}&text=${encodeURIComponent(text)}`;
    const css = await (
      await fetch(`https://fonts.googleapis.com/css2?${query}`, {
        signal: AbortSignal.timeout(FONT_TIMEOUT_MS),
      })
    ).text();
    const url = css.match(
      /src: url\((.+?)\) format\('(?:opentype|truetype)'\)/,
    )?.[1];
    return url
      ? await (
          await fetch(url, { signal: AbortSignal.timeout(FONT_TIMEOUT_MS) })
        ).arrayBuffer()
      : null;
  } catch {
    return null;
  }
};

const OpengraphImage = async () => {
  const providers = PROVIDER_LIST.map((provider) => provider.label).join(
    "  ·  ",
  );
  const [display, mono] = await Promise.all([
    loadGoogleFont("Bricolage Grotesque", 700, `flint${HEADLINE}`),
    loadGoogleFont("JetBrains Mono", 500, `RUNS ON${providers.toUpperCase()}`),
  ]);

  const fonts = [
    display && { name: "Bricolage", data: display, weight: 700 as const },
    mono && { name: "JetBrains Mono", data: mono, weight: 500 as const },
  ].filter((font) => font !== null);

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "72px 80px",
        background: COLORS.background,
        color: COLORS.foreground,
        fontFamily: "Bricolage",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <svg viewBox="0 0 32 32" width="56" height="56" fill={COLORS.spark}>
          {MARK_PATHS.map((d) => (
            <path key={d} d={d} />
          ))}
        </svg>
        <span
          style={{ fontSize: 52, fontWeight: 700, letterSpacing: "-0.03em" }}
        >
          flint
        </span>
      </div>

      <div
        style={{
          display: "flex",
          fontSize: 84,
          fontWeight: 700,
          lineHeight: 1,
          letterSpacing: "-0.03em",
          maxWidth: 940,
        }}
      >
        {HEADLINE}
      </div>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 14,
          paddingTop: 28,
          borderTop: `1px solid ${COLORS.border}`,
          fontFamily: "JetBrains Mono",
          fontSize: 20,
          color: COLORS.muted,
          textTransform: "uppercase",
          letterSpacing: "0.08em",
        }}
      >
        <span style={{ color: COLORS.spark }}>Runs on</span>
        <span>{providers}</span>
      </div>
    </div>,
    { ...size, fonts },
  );
};

export default OpengraphImage;
