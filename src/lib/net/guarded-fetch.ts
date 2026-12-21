import "server-only";

import { lookup } from "node:dns";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { Readable } from "node:stream";

import {
  isPrivateAddress,
  isPrivateName,
  stripIpv6Brackets,
} from "./private-address";

const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

/**
 * `dns.lookup` that refuses private results. Node calls it for the one
 * resolution that the socket actually connects with, so a DNS record that
 * changes between a pre-check and the request (rebinding) can't reach a
 * private address.
 */
export const guardedLookup: typeof lookup = ((
  hostname: string,
  options: unknown,
  callback: (...args: unknown[]) => void,
) => {
  // Resolve with the caller's address family (a number or `{ family }`), so
  // the socket never gets an address of a family it didn't ask for.
  const requested =
    typeof options === "number"
      ? options
      : (options as { family?: number | string } | undefined)?.family;
  const FAMILY_NAMES: Record<string, number> = { IPv4: 4, IPv6: 6 };
  const family =
    typeof requested === "string" ? FAMILY_NAMES[requested] : requested;
  lookup(
    hostname,
    family === 4 || family === 6 ? { all: true, family } : { all: true },
    (error, addresses) => {
      if (error) return callback(error);
      if (
        addresses.length === 0 ||
        addresses.some((a) => isPrivateAddress(a.address))
      ) {
        return callback(
          Object.assign(new Error("Refusing to connect to a private address"), {
            code: "EPRIVATE",
          }),
        );
      }
      const wanted = (options as { all?: boolean } | undefined)?.all;
      if (wanted) return callback(null, addresses);
      return callback(null, addresses[0].address, addresses[0].family);
    },
  );
}) as typeof lookup;

const toBuffer = async (body: BodyInit | null | undefined) => {
  if (body === null || body === undefined) return undefined;
  if (typeof body === "string") return Buffer.from(body);
  if (body instanceof Uint8Array) return Buffer.from(body);
  if (body instanceof ArrayBuffer) return Buffer.from(body);
  if (body instanceof URLSearchParams) return Buffer.from(body.toString());
  throw new TypeError("guardedFetch: unsupported request body type");
};

/**
 * `fetch` for URLs a user chose: the connection itself is made only to a
 * public address (checked at connect time, so DNS rebinding can't swap it
 * afterwards), TLS and the Host header still use the real hostname, and
 * redirects are errors. Only string/bytes request bodies are supported.
 */
export const guardedFetch: typeof fetch = async (input, init) => {
  const source = input instanceof Request ? input : undefined;
  const url = new URL(source?.url ?? (input as string | URL).toString());
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new TypeError(`guardedFetch: unsupported protocol ${url.protocol}`);
  }
  const host = stripIpv6Brackets(url.hostname);
  // Node doesn't call `lookup` for IP literals, so check those here.
  if (isPrivateName(host) || (isIP(host) && isPrivateAddress(host))) {
    throw new TypeError("Refusing to connect to a private address");
  }

  const method = init?.method ?? source?.method ?? "GET";
  const headers = new Headers(init?.headers ?? source?.headers);
  const body = await toBuffer(
    init?.body ??
      (source?.body ? new Uint8Array(await source.arrayBuffer()) : undefined),
  );
  const signal = init?.signal ?? source?.signal ?? undefined;
  if (body && !headers.has("content-length")) {
    headers.set("content-length", String(body.length));
  }

  return new Promise<Response>((resolve, reject) => {
    const send = url.protocol === "https:" ? httpsRequest : httpRequest;
    const req = send(
      url,
      {
        method,
        headers: Object.fromEntries(headers),
        lookup: guardedLookup,
        signal,
      },
      (res) => {
        const status = res.statusCode ?? 502;
        if (status >= 300 && status < 400) {
          res.resume();
          reject(new TypeError("Redirects are not followed"));
          return;
        }
        const responseHeaders = new Headers();
        for (const [name, value] of Object.entries(res.headers)) {
          if (value === undefined) continue;
          for (const v of Array.isArray(value) ? value : [value]) {
            responseHeaders.append(name, v);
          }
        }
        if (NULL_BODY_STATUSES.has(status)) {
          res.resume();
          resolve(new Response(null, { status, headers: responseHeaders }));
          return;
        }
        resolve(
          new Response(Readable.toWeb(res) as ReadableStream<Uint8Array>, {
            status,
            statusText: res.statusMessage,
            headers: responseHeaders,
          }),
        );
      },
    );
    req.on("error", reject);
    req.end(body);
  });
};
