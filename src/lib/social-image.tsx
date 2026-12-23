import { MARK_PATHS } from "@/components/brand/logo";

/** What the generated link images have in common. */

const FONT_TIMEOUT_MS = 3000;

export const SOCIAL_IMAGE_SIZE = { width: 1200, height: 630 };

export const SOCIAL_COLORS = {
  background: "#0d0e11",
  foreground: "#e6e8ea",
  muted: "#8e9398",
  border: "#292c2f",
  spark: "#f2f2f2",
};

/**
 * Fetches a Google font as TTF; returns null offline so the image still
 * renders. `text` gets only the letters in it, and tells Google what they
 * are: leave it out for text that isn't ours.
 */
export const loadGoogleFont = async (
  family: string,
  weight: number,
  text?: string,
) => {
  try {
    const query = `family=${encodeURIComponent(family)}:wght@${weight}${text ? `&text=${encodeURIComponent(text)}` : ""}`;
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

export const SocialImageLogo = () => (
  <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
    <svg viewBox="0 0 32 32" width="56" height="56" fill={SOCIAL_COLORS.spark}>
      {MARK_PATHS.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
    <span style={{ fontSize: 52, fontWeight: 700, letterSpacing: "-0.03em" }}>
      flint
    </span>
  </div>
);
