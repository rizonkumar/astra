import type { MetadataRoute } from "next";

import { DASHBOARD_HREF } from "@/lib/routes";
import { resolveSiteUrl } from "@/lib/site-url";

/**
 * `/share` and `/join` aren't listed: they say "noindex" themselves, which a
 * crawler only sees when it may open them.
 */
const robots = (): MetadataRoute.Robots => ({
  rules: { userAgent: "*", disallow: ["/api/", DASHBOARD_HREF, "/agent"] },
  sitemap: new URL("/sitemap.xml", resolveSiteUrl()).href,
});

export default robots;
