import { describe, expect, it } from "vitest";

import { envNameError, parseEnvText, redactEnv } from "./env-vars";

describe("parseEnvText", () => {
  it("reads names, quotes, comments, exports and empty values", () => {
    expect(
      parseEnvText(
        [
          "# a comment",
          "PLAIN=one two # note",
          'export QUOTED="a # b\\nc"',
          "SINGLE='raw\\n'",
          "EMPTY=",
          "URL=postgres://u:p@h/db?x=1",
          "",
        ].join("\r\n"),
      ),
    ).toEqual([
      { name: "PLAIN", value: "one two" },
      { name: "QUOTED", value: "a # b\nc" },
      { name: "SINGLE", value: "raw\\n" },
      { name: "EMPTY", value: "" },
      { name: "URL", value: "postgres://u:p@h/db?x=1" },
    ]);
  });

  it("keeps a quoted value that spans lines", () => {
    expect(parseEnvText('KEY="-----BEGIN\nabc\n-----END"\nB=2')).toEqual([
      { name: "KEY", value: "-----BEGIN\nabc\n-----END" },
      { name: "B", value: "2" },
    ]);
  });
});

describe("envNameError", () => {
  it("refuses names a shell can't hold and the container's own", () => {
    expect(envNameError("DATABASE_URL")).toBeNull();
    for (const name of ["", "1A", "A-B", "A B", "PATH", "FLINT_X"]) {
      expect(envNameError(name)).not.toBeNull();
    }
  });
});

describe("redactEnv", () => {
  it("removes secret values, longest first", () => {
    expect(
      redactEnv("a=supersecret b=supersecret-long", {
        A: "supersecret",
        B: "supersecret-long",
      }),
    ).toBe("a=[redacted] b=[redacted]");
  });

  it("leaves short, public and localhost values readable", () => {
    const text = "production http://localhost:3000 https://api.example.com";
    expect(
      redactEnv(text, {
        NODE_ENV: "product",
        APP_URL: "http://localhost:3000",
        VITE_API: "https://api.example.com",
      }),
    ).toBe(text);
  });
});
