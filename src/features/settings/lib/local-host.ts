/**
 * Loopback, private-network and `.local`-style hosts, checked by name only.
 * Good enough to tell "this server can't reach your laptop" apart; the
 * server does the real (DNS-resolving) check.
 */
export const isLocalHost = (hostname: string) => {
  const host = hostname
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "")
    .toLowerCase();
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "::1" ||
    host === "0.0.0.0" ||
    // IPv6 unique-local (fc00::/7) and link-local (fe80::/10); the colon keeps
    // public names like fdc.example.com out.
    /^f[cd][0-9a-f]{2}:/.test(host) ||
    /^fe[89ab][0-9a-f]:/.test(host) ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)
  );
};
