import { describe, expect, it } from "vitest";

import { isLocalHost } from "./local-host";

describe("isLocalHost", () => {
  it.each([
    "localhost",
    "localhost.",
    "app.localhost",
    "mac.local",
    "db.internal",
    "127.0.0.1",
    "10.1.2.3",
    "192.168.0.5",
    "172.20.0.1",
    "100.64.0.1",
    "[::1]",
    "fd12:3456::1",
    "fe80::1",
  ])("treats %s as local", (host) => {
    expect(isLocalHost(host)).toBe(true);
  });

  it.each([
    "example.com",
    "features.dev",
    "fdc.example.com",
    "fe80.example.org",
    "feb.example.com",
    "8.8.8.8",
    "172.32.0.1",
  ])("treats %s as public", (host) => {
    expect(isLocalHost(host)).toBe(false);
  });
});
