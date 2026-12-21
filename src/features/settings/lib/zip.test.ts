import { describe, expect, it } from "vitest";

import { createZip, isSafeZipPath } from "./zip";

const bytes = (text: string) => new TextEncoder().encode(text);

describe("isSafeZipPath", () => {
  it.each(["a.txt", "src/app/page.tsx", "my folder/ünï.md"])(
    "accepts %s",
    (path) => expect(isSafeZipPath(path)).toBe(true),
  );

  it.each([
    "",
    "/etc/passwd",
    "../secret",
    "a/../../b",
    "a/./b",
    "a//b",
    "a\\b",
    "a/b/",
    "nul\u0000.txt",
    "new\nline",
  ])("rejects %j", (path) => expect(isSafeZipPath(path)).toBe(false));
});

describe("createZip", () => {
  it("writes the end record with the entry count", async () => {
    const zip = createZip([
      { path: "a.txt", data: bytes("hello") },
      { path: "dir/b.txt", data: bytes("world") },
    ]);
    const buffer = new Uint8Array(await zip.arrayBuffer());
    const end = new DataView(buffer.buffer, buffer.length - 22);
    expect(end.getUint32(0, true)).toBe(0x06054b50);
    expect(end.getUint16(10, true)).toBe(2);
  });

  it("refuses a path that would escape the extraction folder", () => {
    expect(() =>
      createZip([{ path: "../evil.txt", data: bytes("x") }]),
    ).toThrow(/Unsafe path/);
  });

  it("refuses more entries than the format can count", () => {
    const entries = Array.from({ length: 0x10000 }, (_, i) => ({
      path: `f${i}`,
      data: new Uint8Array(0),
    }));
    expect(() => createZip(entries)).toThrow(/Too many files/);
  });

  it("refuses a path whose UTF-8 name overflows the 16-bit length field", () => {
    expect(() =>
      createZip([{ path: "a".repeat(0x10000), data: bytes("x") }]),
    ).toThrow(/too long/);
    expect(() =>
      createZip([{ path: "é".repeat(0x8000), data: bytes("x") }]),
    ).toThrow(/too long/);
    expect(() =>
      createZip([{ path: "a".repeat(0xffff), data: bytes("x") }]),
    ).not.toThrow();
  });
});
