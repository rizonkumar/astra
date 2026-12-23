import type { Metadata } from "next";

/** Drawn by `app/opengraph-image.tsx`. */
const IMAGE = { url: "/opengraph-image", width: 1200, height: 630 };

/**
 * How a pasted link looks. A page that sets any of this replaces the layout's
 * whole `openGraph` and `twitter`, so everything they need is here. Pass
 * `image: false` where the page has an `opengraph-image.tsx` of its own.
 */
export const socialMetadata = (
  title: string,
  description: string,
  { image = true }: { image?: boolean } = {},
): Pick<Metadata, "openGraph" | "twitter"> => ({
  openGraph: {
    type: "website",
    siteName: "Flint",
    title,
    description,
    ...(image && { images: IMAGE }),
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    ...(image && { images: IMAGE }),
  },
});
