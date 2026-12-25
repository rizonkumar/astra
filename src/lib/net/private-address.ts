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

/**
 * Expands an IPv6 literal into its 8 hextets, whatever the spelling (`::`,
 * leading zeros, an embedded dotted IPv4 tail). Null if it isn't IPv6.
 */
const toHextets = (address: string): number[] | null => {
  const bare = address.split("%")[0];
  if (isIP(bare) !== 6) return null;
  let text = bare;
  const dotted = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (dotted) {
    const [a, b, c, d] = dotted[2].split(".").map(Number);
    text = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = text.split("::");
  const parse = (part: string | undefined) =>
    part ? part.split(":").map((hextet) => parseInt(hextet, 16)) : [];
  const front = parse(head);
  if (tail === undefined) return front.length === 8 ? front : null;
  const back = parse(tail);
  const fill = 8 - front.length - back.length;
  if (fill < 0) return null;
  return [...front, ...new Array<number>(fill).fill(0), ...back];
};

/** The IPv4 address inside `::/96` (compatible) or `::ffff:0:0/96` (mapped) forms. */
const embeddedV4 = (hextets: number[]) => {
  const leadingZero = hextets.slice(0, 5).every((h) => h === 0);
  if (!leadingZero || (hextets[5] !== 0 && hextets[5] !== 0xffff)) return null;
  const [high, low] = [hextets[6], hextets[7]];
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
};

/**
 * Loopback, private, link-local, unique-local, CGNAT, multicast and other
 * special-use IPs, including IPv6 forms that tunnel to IPv4 (mapped,
 * compatible, translated, NAT64, 6to4, Teredo), which could reach a
 * private address through a gateway.
 */
export const isPrivateAddress = (raw: string): boolean => {
  const address = stripIpv6Brackets(raw).toLowerCase();
  const version = isIP(address);
  if (version === 4) return PRIVATE_V4.some((range) => range.test(address));
  if (version !== 6) return false;

  const hextets = toHextets(address);
  if (!hextets) return true;
  const v4 = embeddedV4(hextets);
  // `::` and `::1` fall inside ::/96 and come out as 0.0.0.0 / 0.0.0.1.
  if (v4) return isPrivateAddress(v4);
  const first = hextets[0];
  return (
    (first & 0xfe00) === 0xfc00 || // unique-local fc00::/7
    (first & 0xffc0) === 0xfe80 || // link-local fe80::/10
    (first & 0xffc0) === 0xfec0 || // site-local fec0::/10
    (first & 0xff00) === 0xff00 || // multicast
    (first === 0x64 && hextets[1] === 0xff9b) || // NAT64
    hextets.slice(0, 6).join() === "0,0,0,0,65535,0" || // translated, ::ffff:0:0:0/96
    first === 0x2002 || // 6to4
    (first === 0x2001 && hextets[1] === 0) // Teredo and 2001::/32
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
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (isIP(host) === 6) {
    const hextets = toHextets(host);
    if (!hextets) return false;
    if (hextets.slice(0, 7).every((h) => h === 0) && hextets[7] === 1) {
      return true;
    }
    const v4 = embeddedV4(hextets);
    return v4 !== null && v4.startsWith("127.");
  }
  return /^127\./.test(host);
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
