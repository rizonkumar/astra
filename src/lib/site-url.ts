/** The site's origin as a URL; a value without a scheme gets https, and an unusable one falls back to localhost. */
export const resolveSiteUrl = () => {
  const configured =
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (!configured) return new URL("http://localhost:3000");
  try {
    return new URL(
      /^https?:\/\//i.test(configured) ? configured : `https://${configured}`,
    );
  } catch {
    return new URL("http://localhost:3000");
  }
};
