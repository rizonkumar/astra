import { describe, expect, it } from "vitest";

import type { Signature, SignatureHelp } from "../lib/protocol";
import { keepPicked, signatureText, spokenHint } from "./parameter-hints";

const signature = (
  name: string,
  labels: string[],
  variadic = false,
): Signature => ({
  prefix: `${name}(`,
  parameters: labels.map((label) => ({ label, documentation: "" })),
  separator: ", ",
  suffix: "): void",
  documentation: "",
  variadic,
});

const help = (
  signatures: Signature[],
  argument = 0,
  selected = 0,
): SignatureHelp => ({ signatures, argument, selected, from: 4 });

const shown = (one: Signature, argument: number) => {
  const { text, strong } = signatureText(one, argument);
  return strong
    ? `${text.slice(0, strong.from)}[${text.slice(strong.from, strong.to)}]${text.slice(strong.to)}`
    : text;
};

describe("the current parameter", () => {
  it("is pointed out, and every extra argument is the rest", () => {
    const add = signature("add", ["a: number", "b: number"]);
    expect(shown(add, 0)).toBe("add([a: number], b: number): void");
    expect(shown(add, 1)).toBe("add(a: number, [b: number]): void");
    expect(shown(add, 2)).toBe("add(a: number, b: number): void");
    const log = signature("log", ["text: string", "...rest: any[]"], true);
    expect(shown(log, 5)).toBe("log(text: string, [...rest: any[]]): void");
    expect(shown(signature("now", []), 0)).toBe("now(): void");
  });
});

describe("the signature shown", () => {
  const two = [signature("a", ["x: 1"]), signature("a", ["y: 1", "z: 1"])];

  it("follows TypeScript until one is picked", () => {
    const first = keepPicked(help(two), null);
    expect(first.index).toBe(0);
    expect(keepPicked(help(two, 1, 1), first).index).toBe(1);
    const picked = { ...first, index: 1, picked: true };
    expect(keepPicked(help(two), picked).index).toBe(1);
    expect(keepPicked(help([two[0]]), picked)).toMatchObject({
      index: 0,
      picked: false,
    });
  });

  it("is read out once, then only the parameter that changed", () => {
    const first = keepPicked(help(two, 0, 1), null);
    expect(spokenHint(first, null)).toBe(
      "Signature 2 of 2: a(y: 1, z: 1): void. Parameter y: 1",
    );
    expect(spokenHint(first, first)).toBe("");
    const next = keepPicked(help(two, 1, 1), first);
    expect(spokenHint(next, first)).toBe("Parameter z: 1");
  });
});
