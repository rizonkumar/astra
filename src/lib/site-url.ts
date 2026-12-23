/** The site's address as configured, or null; a value without a scheme gets https. */
const configuredSiteUrl = () => {
  const configured =
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (!configured) return null;
  try {
    return new URL(
      /^https?:\/\//i.test(configured) ? configured : `https://${configured}`,
    );
  } catch {
    return null;
  }
};

/** The site's origin as a URL; localhost when none is configured. */
export const resolveSiteUrl = () =>
  configuredSiteUrl() ?? new URL("http://localhost:3000");

const LOOPBACK =
  /^(?:localhost|.+\.localhost|127\.[\d.]+|0\.0\.0\.0|\[::1?\])$/;

/**
 * The address for links that are opened elsewhere, such as in Slack. Null
 * when it isn't known: none is configured, or a production server still has
 * the example's localhost, which would lead nowhere.
 */
export const publicSiteUrl = () => {
  const url = configuredSiteUrl();
  if (!url) return null;
  const isLocal = LOOPBACK.test(url.hostname);
  return isLocal && process.env.NODE_ENV === "production" ? null : url;
};
