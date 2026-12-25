import { describe, expect, it } from "vitest";

import { isLoopbackHost, isPrivateAddress } from "./private-address";

describe("isPrivateAddress", () => {
  it.each([
    "::1",
    "::",
    "::0",
    "0:0:0:0:0:0:0:1",
    "0000:0000:0000:0000:0000:0000:0000:0001",
    "::127.0.0.1",
    "::7f00:1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "0:0:0:0:0:ffff:127.0.0.1",
    "0:0:0:0:0:ffff:7f00:1",
    "::ffff:10.0.0.1",
    "::ffff:a9fe:a9fe",
    "[::1]",
    "fe80::1",
    "FD00::1",
    "ff02::1",
    "64:ff9b::7f00:1",
    "::ffff:0:7f00:1",
    "::ffff:0:10.0.0.1",
    "2002:7f00:1::",
    "2001:0:4136:e378::1",
  ])("flags %s", (address) => expect(isPrivateAddress(address)).toBe(true));

  it.each([
    "8.8.8.8",
    "2606:4700:4700::1111",
    "::ffff:8.8.8.8",
    "::808:808",
    "2001:db8::1",
  ])("allows %s", (address) => expect(isPrivateAddress(address)).toBe(false));
});

describe("isLoopbackHost", () => {
  it.each([
    "localhost",
    "app.localhost",
    "127.0.0.1",
    "::1",
    "[::1]",
    "0:0:0:0:0:0:0:1",
    "::ffff:127.0.0.1",
    "::127.0.0.1",
    "0:0:0:0:0:ffff:7f00:1",
  ])("treats %s as loopback", (host) =>
    expect(isLoopbackHost(host)).toBe(true),
  );

  it.each(["example.com", "8.8.8.8", "::ffff:8.8.8.8", "::2", "fe80::1"])(
    "does not treat %s as loopback",
    (host) => expect(isLoopbackHost(host)).toBe(false),
  );
});
