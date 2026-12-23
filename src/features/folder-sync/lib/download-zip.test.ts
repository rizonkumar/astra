import { describe, expect, it } from "vitest";

import { isLeftOutOfZip } from "./download-zip";

describe("isLeftOutOfZip", () => {
  it("leaves out files that may hold secrets", () => {
    for (const path of [".env", "api/.env.local", ".ssh/config", "a/key.pem"]) {
      expect(isLeftOutOfZip(path), path).toBe(true);
    }
  });

  it("keeps code and env templates", () => {
    for (const path of [".env.example", "src/env.ts", "README.md"]) {
      expect(isLeftOutOfZip(path), path).toBe(false);
    }
  });
});
