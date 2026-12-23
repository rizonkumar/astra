/**
 * The server posts to the address a browser hands it, so only the push
 * services browsers really use are accepted: anything else could point it at
 * a private network or someone else's server.
 */
const PUSH_HOSTS = [
  "fcm.googleapis.com",
  "jmt17.google.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
];
/** Services with one host per region or partition. */
const PUSH_DOMAINS = [".push.apple.com", ".notify.windows.com"];

const MAX_ENDPOINT_LENGTH = 1000;

export const isPushEndpoint = (endpoint: string) => {
  if (endpoint.length > MAX_ENDPOINT_LENGTH || !URL.canParse(endpoint)) {
    return false;
  }
  const url = new URL(endpoint);
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    (PUSH_HOSTS.includes(url.hostname) ||
      PUSH_DOMAINS.some((domain) => url.hostname.endsWith(domain)))
  );
};

const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

/** A browser's public key (65 bytes) and its secret (16 bytes), as base64url. */
export const arePushKeys = (p256dh: string, auth: string) =>
  BASE64URL.test(p256dh) &&
  p256dh.length >= 86 &&
  p256dh.length <= 90 &&
  BASE64URL.test(auth) &&
  auth.length >= 22 &&
  auth.length <= 24;
