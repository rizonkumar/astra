/**
 * The Content-Security-Policy of every page (sent by `src/proxy.ts`).
 *
 * Scripts run only with this request's nonce, or when a script that has it
 * loads them ('strict-dynamic': Next's chunks, Clerk). Styles stay open to
 * inline ones: the editor, React and Clerk set them as they go.
 */

/** Frames and boots the preview's container (StackBlitz' WebContainer). */
const WEBCONTAINER = [
  "https://stackblitz.com",
  "https://*.stackblitz.com",
  "https://*.staticblitz.com",
  "https://*.webcontainer.io",
  "https://*.webcontainer-api.io",
];

/** What Clerk documents for its sign-in, besides the instance's own host. */
const CLERK_FRAMES = ["https://challenges.cloudflare.com"];
const CLERK_CONNECT = [
  "https://clerk-telemetry.com",
  "https://*.clerk-telemetry.com",
  "https://img.clerk.com",
];

interface PolicyOptions {
  nonce: string;
  convexUrl?: string;
  clerkPublishableKey?: string;
  /** React and the dev server need eval and a socket for hot reloading. */
  development?: boolean;
}

/** `https://x.convex.cloud` and the `wss:` address the client syncs over. */
const convexOrigins = (url: string | undefined) => {
  if (!url || !URL.canParse(url)) return [];
  const { origin } = new URL(url);
  return [origin, origin.replace(/^http/, "ws")];
};

/** A Clerk publishable key is its instance's host in base64, ending in "$". */
const clerkOrigins = (key: string | undefined) => {
  const encoded = key?.split("_")[2];
  if (!encoded) return [];
  try {
    const host = atob(encoded).replace(/\$$/, "");
    return /^[a-z0-9.-]+$/i.test(host) ? [`https://${host}`] : [];
  } catch {
    return [];
  }
};

export const createNonce = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
};

export const contentSecurityPolicy = ({
  nonce,
  convexUrl,
  clerkPublishableKey,
  development = false,
}: PolicyOptions) => {
  const convex = convexOrigins(convexUrl);
  const clerk = clerkOrigins(clerkPublishableKey);
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      "'wasm-unsafe-eval'",
      ...(development ? ["'unsafe-eval'"] : []),
    ],
    "style-src": ["'self'", "'unsafe-inline'"],
    // Avatars, and pictures in READMEs and replies, can be on any site.
    "img-src": ["'self'", "data:", "blob:", "https:", ...convex.slice(0, 1)],
    "media-src": ["'self'", "data:", "blob:", "https:", ...convex.slice(0, 1)],
    "font-src": ["'self'", "data:"],
    "connect-src": [
      "'self'",
      "data:",
      "blob:",
      ...convex,
      ...clerk,
      ...(clerk.length > 0 ? CLERK_CONNECT : []),
      ...WEBCONTAINER,
      ...(development ? ["ws:"] : []),
    ],
    "frame-src": [
      "'self'",
      ...WEBCONTAINER,
      ...clerk,
      ...(clerk.length > 0 ? CLERK_FRAMES : []),
    ],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'", ...clerk],
    // Flint is never embedded by another site.
    "frame-ancestors": ["'self'"],
  };
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(" ")}`)
    .join("; ");
};
