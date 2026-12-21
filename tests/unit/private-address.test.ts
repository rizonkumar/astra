import { beforeEach, describe, expect, it, vi } from "vitest";

const dns = vi.hoisted(() => ({ lookup: vi.fn() }));
vi.mock("node:dns/promises", () => ({ lookup: dns.lookup }));

const {
  isLoopbackHost,
  isPrivateAddress,
  isPrivateName,
  resolvesToPrivate,
  stripIpv6Brackets,
} = await import("@/lib/net/private-address");

beforeEach(() => {
  dns.lookup.mockReset();
});

describe("isPrivateAddress", () => {
  it.each([
    "0.0.0.0",
    "10.1.2.3",
    "127.0.0.1",
    "127.255.0.9",
    "169.254.169.254",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "192.0.0.8",
    "198.18.0.1",
    "198.19.255.255",
    "100.64.0.1",
    "100.127.0.1",
    "224.0.0.1",
    "255.255.255.255",
    "::1",
    "::",
    "[::1]",
    "fc00::1",
    "fd12:3456::1",
    "fe80::1",
    "febf::1",
    "fec0::1",
    "ff02::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:a00:1",
    "64:ff9b::7f00:1",
    "2002:7f00:1::1",
    "2001:0:4136:e378:8000:63bf:3fff:fdd2",
    "2001::1",
  ])("%s is private", (address) => {
    expect(isPrivateAddress(address)).toBe(true);
  });

  it.each([
    "8.8.8.8",
    "1.1.1.1",
    "172.15.0.1",
    "172.32.0.1",
    "100.63.0.1",
    "100.128.0.1",
    "198.17.0.1",
    "198.20.0.1",
    "2606:4700:4700::1111",
    "2001:4860:4860::8888",
    "::ffff:8.8.8.8",
    "example.com",
  ])("%s is public", (address) => {
    expect(isPrivateAddress(address)).toBe(false);
  });
});

describe("isPrivateName", () => {
  it("matches localhost and .internal names, with or without a trailing dot", () => {
    for (const name of [
      "localhost",
      "LOCALHOST",
      "localhost.",
      "app.localhost",
      "db.internal",
      "service.internal.",
    ]) {
      expect(isPrivateName(name), name).toBe(true);
    }
    expect(isPrivateName("example.com")).toBe(false);
    expect(isPrivateName("notlocalhost.com")).toBe(false);
  });
});

describe("isLoopbackHost / stripIpv6Brackets", () => {
  it("recognizes loopback in any case and form", () => {
    for (const host of [
      "localhost",
      "LOCALHOST",
      "127.0.0.1",
      "127.1.2.3",
      "[::1]",
      "::1",
      "a.localhost",
    ]) {
      expect(isLoopbackHost(host), host).toBe(true);
    }
    expect(isLoopbackHost("10.0.0.1")).toBe(false);
    expect(isLoopbackHost("example.com")).toBe(false);
    expect(stripIpv6Brackets("[::1]")).toBe("::1");
  });
});

describe("resolvesToPrivate", () => {
  it("is true for private literals and names without asking DNS", async () => {
    expect(await resolvesToPrivate("127.0.0.1")).toBe(true);
    expect(await resolvesToPrivate("[::1]")).toBe(true);
    expect(await resolvesToPrivate("localhost.")).toBe(true);
    expect(dns.lookup).not.toHaveBeenCalled();
  });

  it("is false for a public literal", async () => {
    expect(await resolvesToPrivate("8.8.8.8")).toBe(false);
  });

  it("is true when any resolved address is private", async () => {
    dns.lookup.mockResolvedValue([
      { address: "8.8.8.8", family: 4 },
      { address: "10.0.0.5", family: 4 },
    ]);
    expect(await resolvesToPrivate("mixed.example")).toBe(true);
  });

  it("is false when every address is public", async () => {
    dns.lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
    expect(await resolvesToPrivate("example.com")).toBe(false);
  });

  it("treats a name that doesn't resolve (or resolves to nothing) as private", async () => {
    dns.lookup.mockRejectedValue(new Error("ENOTFOUND"));
    expect(await resolvesToPrivate("nope.example")).toBe(true);
    dns.lookup.mockResolvedValue([]);
    expect(await resolvesToPrivate("empty.example")).toBe(true);
  });
});
