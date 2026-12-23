import { describe, expect, it } from "vitest";

import { contentSecurityPolicy, createNonce } from "./csp";

const parse = (policy: string) =>
  Object.fromEntries(
    policy.split("; ").map((directive) => {
      const [name, ...sources] = directive.split(" ");
      return [name, sources];
    }),
  );

const production = parse(
  contentSecurityPolicy({
    nonce: "abc",
    convexUrl: "https://happy-animal-1.convex.cloud",
    clerkPublishableKey: `pk_live_${btoa("clerk.flint.test$")}`,
  }),
);

describe("contentSecurityPolicy", () => {
  it("runs only scripts with the nonce, and what they load", () => {
    expect(production["script-src"]).toEqual([
      "'self'",
      "'nonce-abc'",
      "'strict-dynamic'",
      "'wasm-unsafe-eval'",
    ]);
    expect(production["object-src"]).toEqual(["'none'"]);
    expect(production["base-uri"]).toEqual(["'self'"]);
    expect(production["frame-ancestors"]).toEqual(["'self'"]);
  });

  it("connects to Convex and Clerk, and to no other site at will", () => {
    expect(production["connect-src"]).toEqual(
      expect.arrayContaining([
        "https://happy-animal-1.convex.cloud",
        "wss://happy-animal-1.convex.cloud",
        "https://clerk.flint.test",
      ]),
    );
    for (const open of ["*", "https:", "ws:", "wss:"]) {
      expect(production["connect-src"]).not.toContain(open);
      expect(production["frame-src"]).not.toContain(open);
    }
  });

  it("allows eval and the reload socket in development only", () => {
    const development = parse(
      contentSecurityPolicy({ nonce: "abc", development: true }),
    );
    expect(development["script-src"]).toContain("'unsafe-eval'");
    expect(development["connect-src"]).toContain("ws:");
  });

  it("can't be extended through a broken setting", () => {
    const policy = contentSecurityPolicy({
      nonce: "abc",
      convexUrl: "not a url; script-src *",
      clerkPublishableKey: `pk_test_${btoa("x; script-src *$")}`,
    });
    expect(policy).not.toContain("*;");
    expect(policy.match(/script-src/g)).toHaveLength(1);
  });

  it("makes a new nonce every time", () => {
    expect(createNonce()).not.toBe(createNonce());
    expect(createNonce()).toMatch(/^[A-Za-z0-9+/]{22}==$/);
  });
});
