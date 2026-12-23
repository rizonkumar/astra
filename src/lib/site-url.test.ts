import { beforeEach, describe, expect, it, vi } from "vitest";

import { publicSiteUrl, resolveSiteUrl } from "./site-url";

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
  vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
});

describe("publicSiteUrl", () => {
  it("is the configured address", () => {
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "flint.vercel.app");
    expect(publicSiteUrl()?.href).toBe("https://flint.vercel.app/");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://flint.test");
    expect(publicSiteUrl()?.href).toBe("https://flint.test/");
  });

  it("is null when unknown, where metadata falls back to localhost", () => {
    expect(publicSiteUrl()).toBeNull();
    expect(resolveSiteUrl().href).toBe("http://localhost:3000/");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://");
    expect(publicSiteUrl()).toBeNull();
  });

  it("takes localhost only while developing", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
    expect(publicSiteUrl()?.host).toBe("localhost:3000");
    vi.stubEnv("NODE_ENV", "production");
    expect(publicSiteUrl()).toBeNull();
  });
});
