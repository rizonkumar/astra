import { describe, expect, it } from "vitest";

import {
  canStep,
  emptyHistory,
  reportLocation,
  resolveAddress,
  step,
  toPath,
  visit,
  type LocationKind,
} from "./preview-history";

const at = (path: string) => `https://app.test${path}`;

const after = (...reports: [LocationKind, string][]) =>
  reports.reduce(
    (history, [kind, path]) => reportLocation(history, kind, at(path)),
    emptyHistory,
  );

describe("preview history", () => {
  it("records in-app navigation and ignores a reload", () => {
    const history = after(["load", "/"], ["push", "/a"], ["load", "/a"]);
    expect(history.entries).toEqual([at("/"), at("/a")]);
    expect(canStep(history, -1)).toBe(true);
    expect(canStep(history, 1)).toBe(false);
  });

  it("goes back without adding an entry, then forward", () => {
    const back = step(after(["load", "/"], ["push", "/a"]), -1);
    const arrived = reportLocation(back, "load", at("/"));
    expect(arrived).toMatchObject({ index: 0, pending: false });
    expect(arrived.entries).toHaveLength(2);
    expect(canStep(arrived, 1)).toBe(true);
  });

  it("takes a redirect of its own navigation as that entry", () => {
    const visiting = visit(after(["load", "/"]), at("/admin"));
    const arrived = reportLocation(visiting, "load", at("/login"));
    expect(arrived.entries).toEqual([at("/"), at("/login")]);
  });

  it("drops the forward entries when a new page opens", () => {
    const back = reportLocation(
      step(after(["load", "/"], ["push", "/a"], ["push", "/b"]), -1),
      "load",
      at("/a"),
    );
    expect(reportLocation(back, "push", at("/c")).entries).toEqual([
      at("/"),
      at("/a"),
      at("/c"),
    ]);
  });

  it("follows the app's own history.back()", () => {
    const history = after(["load", "/"], ["push", "/a"], ["pop", "/"]);
    expect(history.index).toBe(0);
    expect(history.entries).toHaveLength(2);
  });

  it("treats an #anchor click as a new entry", () => {
    expect(after(["load", "/"], ["pop", "/#faq"]).entries).toHaveLength(2);
  });

  it("replaces the entry on replaceState", () => {
    expect(after(["load", "/"], ["replace", "/home"]).entries).toEqual([
      at("/home"),
    ]);
  });
});

describe("addresses", () => {
  it("shows the part after the host", () => {
    expect(toPath(at("/a?b=1#c"))).toBe("/a?b=1#c");
  });

  it("resolves paths and same-app URLs only", () => {
    const base = "https://app.test/";
    expect(resolveAddress("about", base)).toBe(at("/about"));
    expect(resolveAddress(" /a?b=1 ", base)).toBe(at("/a?b=1"));
    expect(resolveAddress(at("/x"), base)).toBe(at("/x"));
    expect(resolveAddress("https://evil.test/", base)).toBeNull();
    expect(resolveAddress("//evil.test/", base)).toBe(at("/evil.test/"));
    expect(resolveAddress("javascript:alert(1)", base)).toBe(
      at("/javascript:alert(1)"),
    );
  });

  it("opens the address the dev server prints, but no other local one", () => {
    const base =
      "https://abc--5173--x.local-credentialless.webcontainer-api.io";
    expect(resolveAddress("http://localhost:5173/a?b#c", base)).toBe(
      `${base}/a?b#c`,
    );
    expect(resolveAddress("localhost:5173", base)).toBe(`${base}/`);
    expect(resolveAddress("127.0.0.1:5173/a", base)).toBe(`${base}/a`);
    expect(resolveAddress("localhost:3000/a", base)).toBeNull();
    expect(resolveAddress("/localhost", base)).toBe(`${base}/localhost`);
  });
});
