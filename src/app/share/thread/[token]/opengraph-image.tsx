import { ImageResponse } from "next/og";

import { getSharedThread } from "@/features/sharing/server/shared-thread";
import {
  loadGoogleFont,
  SOCIAL_COLORS as COLORS,
  SOCIAL_IMAGE_SIZE,
  SocialImageLogo,
} from "@/lib/social-image";

export const alt = "A thread shared from Flint";
export const size = SOCIAL_IMAGE_SIZE;
export const contentType = "image/png";
/** Never kept: the link can be turned off. */
export const dynamic = "force-dynamic";

const MAX_TITLE = 90;
/** What the font has. For other letters a font is asked for by the letters. */
const LATIN = /^[\u0020-\u024f\u2010-\u2026]+$/;

const SharedThreadImage = async ({
  params,
}: {
  params: Promise<{ token: string }>;
}) => {
  const shared = await getSharedThread((await params).token);
  if (!shared) return new Response(null, { status: 404 });
  const title = LATIN.test(shared.title) ? shared.title : "A shared thread";
  const display = await loadGoogleFont("Bricolage Grotesque", 700);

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
          fontSize: title.length > 45 ? 60 : 80,
          fontWeight: 700,
          lineHeight: 1.05,
          letterSpacing: "-0.03em",
          maxWidth: 1040,
          wordBreak: "break-word",
        }}
      >
        {title.length > MAX_TITLE
          ? `${title.slice(0, MAX_TITLE).trimEnd()}…`
          : title}
      </div>
      <div
        style={{
          display: "flex",
          paddingTop: 28,
          borderTop: `1px solid ${COLORS.border}`,
          fontSize: 26,
          color: COLORS.muted,
        }}
      >
        Shared thread, read-only
      </div>
    </div>,
    {
      ...size,
      fonts: display
        ? [{ name: "Bricolage", data: display, weight: 700 as const }]
        : undefined,
      headers: { "Cache-Control": "no-store" },
    },
  );
};

export default SharedThreadImage;
