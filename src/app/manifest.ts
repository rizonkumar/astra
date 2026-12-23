import type { MetadataRoute } from "next";

import { DASHBOARD_HREF } from "@/lib/routes";

/** What makes Flint installable, with its own window and icon. */
const manifest = (): MetadataRoute.Manifest => ({
  id: "/",
  name: "Flint",
  short_name: "Flint",
  description: "An AI-native code editor in the browser.",
  start_url: DASHBOARD_HREF,
  scope: "/",
  display: "standalone",
  background_color: "#0d0e11",
  theme_color: "#0d0e11",
  icons: [
    { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    {
      src: "/icons/maskable-512.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "maskable",
    },
  ],
});

export default manifest;
