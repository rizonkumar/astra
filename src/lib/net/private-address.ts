import "server-only";

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/** `[::1]` → `::1`: URL hostnames wrap IPv6 literals in brackets. */
export const stripIpv6Brackets = (host: string) => host.replace(/^\[|\]$/g, "");

const PRIVATE_V4 = [
  /^0\./,
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^192\.168\./,
  // IETF protocol assignments (192.0.0.0/24).
  /^192\.0\.0\./,
  // CGNAT (100.64.0.0/10).
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  // Benchmarking (198.18.0.0/15).
  /^198\.1[89]\./,
  // Multicast and reserved (224.0.0.0/3).
  /^(22[4-9]|2[3-5]\d)\./,
];

/** `::ffff:7f00:1` → `127.0.0.1`; returns null for other IPv6 addresses. */
const mappedV4 = (address: string) => {
  const match = /^::ffff:(?:0:)?(.+)$/.exec(address);
  if (!match) return null;
  if (isIP(match[1]) === 4) return match[1];
  const hex = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(match[1]);
  if (!hex) return null;
  const [high, low] = [parseInt(hex[1], 16), parseInt(hex[2], 16)];
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
};

/**
 * Loopback, private, link-local, unique-local, CGNAT, multicast and other
 * special-use IPs, including IPv6 forms that tunnel to IPv4 (NAT64, 6to4,
 * Teredo), which could reach a private address through a gateway.
 */
export const isPrivateAddress = (raw: string): boolean => {
  const address = stripIpv6Brackets(raw).toLowerCase();
  const version = isIP(address);
  if (version === 4) return PRIVATE_V4.some((range) => range.test(address));
  if (version !== 6) return false;

  const v4 = mappedV4(address);
  if (v4) return isPrivateAddress(v4);
  return (
    address === "::1" ||
    address === "::" ||
    /^f[cd]/.test(address) ||
    /^fe[89abcdef]/.test(address) || // link-local fe80::/10, site-local fec0::/10
    address.startsWith("ff") ||
    address.startsWith("64:ff9b:") || // NAT64
    address.startsWith("2002:") || // 6to4
    address.startsWith("2001:0:") || // Teredo
    address.startsWith("2001::")
  );
};

/** `localhost`, `*.localhost` and `*.internal` names, with any trailing dot ignored. */
export const isPrivateName = (raw: string) => {
  const host = raw.replace(/\.+$/, "").toLowerCase();
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".internal")
  );
};

/** `localhost`, a loopback name, or an address in 127.0.0.0/8 or `::1`. */
export const isLoopbackHost = (raw: string) => {
  const host = stripIpv6Brackets(raw).replace(/\.+$/, "").toLowerCase();
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "::1" ||
    /^127\./.test(host)
  );
};

/**
 * True if `hostname` is, or currently resolves to, a private address. A name
 * that doesn't resolve is treated as private so it can't be swapped later.
 */
export const resolvesToPrivate = async (hostname: string) => {
  const host = stripIpv6Brackets(hostname).replace(/\.+$/, "").toLowerCase();
  if (isPrivateName(host)) return true;
  if (isIP(host)) return isPrivateAddress(host);
  try {
    const addresses = await lookup(host, { all: true });
    return (
      addresses.length === 0 ||
      addresses.some(({ address }) => isPrivateAddress(address))
    );
  } catch {
    return true;
  }
};
