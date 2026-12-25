import { describe, expect, it } from "vitest";

import {
  newManifest,
  readPackages,
  removePackage,
  setPackage,
} from "./manifest";

const FILE = `{
  "name": "app",
  "scripts": { "dev":   "vite" },
  "dependencies": {
    "react": "^19.0.0",
    "zod": "^4.0.0"
  },
  "files": ["a", {"b": 1}]
}
`;

describe("package.json", () => {
  it("lists packages in both sections, and nothing for what isn't JSON", () => {
    expect(
      readPackages(
        '{"devDependencies":{"b":"1"},"dependencies":{"a":"2","x":3}}',
      ),
    ).toEqual([
      { name: "a", range: "2", section: "dependencies" },
      { name: "b", range: "1", section: "devDependencies" },
    ]);
    for (const text of ["", "[]", '{"a": ', "null"]) {
      expect(readPackages(text)).toBeNull();
    }
  });

  it("changes a version and leaves every other character", () => {
    expect(setPackage(FILE, "react", "^20.0.0", "dependencies")).toBe(
      FILE.replace("^19.0.0", "^20.0.0"),
    );
  });

  it("adds in alphabetical order, or at the end of a list that has none", () => {
    expect(setPackage(FILE, "@a/b", "1", "dependencies")).toBe(
      FILE.replace('    "react"', '    "@a/b": "1",\n    "react"'),
    );
    expect(setPackage(FILE, "vite", "^8", "dependencies")).toBe(
      FILE.replace('    "zod"', '    "vite": "^8",\n    "zod"'),
    );
    const unsorted = FILE.replace("react", "zz");
    expect(setPackage(unsorted, "ky", "2", "dependencies")).toBe(
      unsorted.replace('"^4.0.0"', '"^4.0.0",\n    "ky": "2"'),
    );
  });

  it("makes a missing or empty section in the file's own layout", () => {
    expect(setPackage(FILE, "vitest", "^4", "devDependencies")).toBe(
      FILE.replace(
        '  },\n  "files"',
        '  },\n  "devDependencies": {\n    "vitest": "^4"\n  },\n  "files"',
      ),
    );
    const tabs = '{\r\n\t"name": "a",\r\n\t"dependencies": {}\r\n}\r\n';
    expect(setPackage(tabs, "ky", "2", "dependencies")).toBe(
      '{\r\n\t"name": "a",\r\n\t"dependencies": {\r\n\t\t"ky": "2"\r\n\t}\r\n}\r\n',
    );
    expect(setPackage('{"name":"a"}', "ky", "2", "dependencies")).toBe(
      '{"name":"a","dependencies":{"ky":"2"}}',
    );
    expect(setPackage("{}\n", "ky", "2", "devDependencies")).toBe(
      '{\n  "devDependencies": {\n    "ky": "2"\n  }\n}\n',
    );
  });

  it("moves a package that is added to the other section", () => {
    const moved = setPackage(FILE, "zod", "^4.0.0", "devDependencies");
    expect(readPackages(moved)).toEqual([
      { name: "react", range: "^19.0.0", section: "dependencies" },
      { name: "zod", range: "^4.0.0", section: "devDependencies" },
    ]);
  });

  it("removes a package with its comma, and a section with its last package", () => {
    const one = removePackage(FILE, "zod", "dependencies");
    expect(one).toBe(FILE.replace(',\n    "zod": "^4.0.0"', ""));
    expect(removePackage(FILE, "react", "dependencies")).toBe(
      FILE.replace('"react": "^19.0.0",\n    ', ""),
    );
    const none = removePackage(one, "react", "dependencies");
    expect(none).toBe(
      '{\n  "name": "app",\n  "scripts": { "dev":   "vite" },\n  "files": ["a", {"b": 1}]\n}\n',
    );
    expect(removePackage(FILE, "nope", "dependencies")).toBe(FILE);
  });

  it("names a new one after the project", () => {
    expect(JSON.parse(newManifest("My Shop! ☕"))).toMatchObject({
      name: "my-shop",
      private: true,
    });
    expect(JSON.parse(newManifest("☕")).name).toBe("app");
  });
});
