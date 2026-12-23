import type { MetadataRoute } from "next";

import { HOME_HREF, PRIVACY_HREF, TERMS_HREF } from "@/lib/routes";
import { resolveSiteUrl } from "@/lib/site-url";

/** The public pages; the app itself is behind sign-in. */
const sitemap = (): MetadataRoute.Sitemap =>
  [HOME_HREF, PRIVACY_HREF, TERMS_HREF].map((path) => ({
    url: new URL(path, resolveSiteUrl()).href,
  }));

export default sitemap;
