import { ImageResponse } from "next/og";

import { PROVIDER_LIST } from "@/lib/ai/model-ref";
import {
  loadGoogleFont,
  SOCIAL_COLORS as COLORS,
  SOCIAL_IMAGE_SIZE,
  SocialImageLogo,
} from "@/lib/social-image";

export const alt = "Flint — the AI code editor that runs on any model";
export const size = SOCIAL_IMAGE_SIZE;
export const contentType = "image/png";

const HEADLINE = "Ship code with any model at the helm.";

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
      <SocialImageLogo />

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
