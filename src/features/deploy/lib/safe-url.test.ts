import { describe, expect, it } from "vitest";

import { safeHttpUrl } from "./safe-url";

describe("safeHttpUrl", () => {
  it("keeps http and https URLs", () => {
    expect(safeHttpUrl("https://site.netlify.app")).toBe(
      "https://site.netlify.app/",
    );
    expect(safeHttpUrl("http://localhost:3000/x")).toBe(
      "http://localhost:3000/x",
    );
  });
  it("drops other schemes and junk", () => {
    expect(safeHttpUrl("javascript:alert(1)")).toBeUndefined();
    expect(safeHttpUrl("data:text/html,hi")).toBeUndefined();
    expect(safeHttpUrl("not a url")).toBeUndefined();
    expect(safeHttpUrl(undefined)).toBeUndefined();
    expect(safeHttpUrl("")).toBeUndefined();
  });
});
