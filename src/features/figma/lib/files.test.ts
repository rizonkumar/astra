import { describe, expect, it } from "vitest";

import { shownAttachments } from "../../../../convex/lib/attachments";
import { figmaFilesOf } from "./attached-files";
import { formatWait } from "./errors";
import { imageTypeOf } from "./image-type";
import { readSvg } from "./svg";

const bytes = (text: string) => new TextEncoder().encode(text);
const svg = (inside: string) =>
  readSvg(bytes(`<svg xmlns="http://www.w3.org/2000/svg">${inside}</svg>`));

describe("readSvg", () => {
  it("keeps a drawing", () => {
    expect(
      svg(
        '<defs><path id="a" d="M0 0"/></defs><use href="#a" fill="url(#g)"/>',
      ),
    ).toContain("<use");
  });

  it.each([
    "<script>1</script>",
    '<g onload="x()"/>',
    '<a href="https://evil.test"/>',
    '<a href="javascript:x"/>',
    "<foreignObject/>",
    '<image href="data:image/svg+xml;base64,AA"/>',
    "<style>@import 'x'</style>",
    '<rect fill="url(https://evil.test/a)"/>',
  ])("refuses %s", (inside) => expect(svg(inside)).toBeNull());

  it("refuses what isn't an SVG, quickly", () => {
    expect(readSvg(bytes("<html></html>"))).toBeNull();
    expect(readSvg(bytes("<!---->".repeat(20_000)))).toBeNull();
  });
});

describe("imageTypeOf", () => {
  it("goes by the first bytes", () => {
    expect(imageTypeOf(new Uint8Array([0xff, 0xd8, 0xff, 0]))).toBe("jpg");
    expect(imageTypeOf(bytes("GIF89a"))).toBe("gif");
    expect(imageTypeOf(bytes("RIFF0000WEBP"))).toBe("webp");
    expect(imageTypeOf(bytes("<svg/>"))).toBeNull();
  });
});

describe("formatWait", () => {
  it.each([
    [0.2, "1 second"],
    [45, "45 seconds"],
    [90, "2 minutes"],
    [3 * 3600, "about 3 hours"],
    [4 * 86_400, "about 4 days"],
  ])("%d s is %s", (seconds, text) => expect(formatWait(seconds)).toBe(text));
});

const figma = { fileKey: "K1", nodeId: "1:2", name: "Sign in" };
const file = (mimeType: string, over: object = {}) => ({
  storageId: "s" as never,
  name: "f",
  size: 1,
  mimeType,
  ...over,
});

describe("shownAttachments", () => {
  it("counts a frame once", () => {
    const picture = file("image/png", { figma });
    const outline = file("text/plain", { figma });
    const notes = file("text/plain");
    expect(shownAttachments([picture, outline, notes])).toEqual([
      picture,
      notes,
    ]);
    expect(shownAttachments([outline])).toEqual([outline]);
  });
});

describe("figmaFilesOf", () => {
  it("only counts frames this person attached", () => {
    const by = (userId: string, fileKey: string) => ({
      role: "user" as const,
      userId,
      attachments: [file("image/png", { figma: { ...figma, fileKey } })],
    });
    const history = [by("me", "K1"), by("other", "K2"), by("me", "K1")];
    expect(figmaFilesOf(history, "me")).toEqual(["K1"]);
  });
});
