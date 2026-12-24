import { describe, expect, it } from "vitest";

import { placeOf, successorOf, type PlaceNode } from "./focus-place";

interface Node extends PlaceNode {
  name: string;
  parentElement: Node | null;
  children: Node[];
}

/** A small tree; names starting with "b" are buttons. */
const node = (name: string, ...children: Node[]): Node => {
  const made: Node = { name, isConnected: true, parentElement: null, children };
  for (const child of children) child.parentElement = made;
  return made;
};
const cut = (gone: Node) => {
  gone.parentElement!.children = gone.parentElement!.children.filter(
    (child) => child !== gone,
  );
  const mark = (each: Node) => {
    each.isConnected = false;
    each.children.forEach(mark);
  };
  mark(gone);
};
const stopIn = (from: Node): string | null =>
  from.name.startsWith("b")
    ? from.name
    : from.children.reduce<string | null>(
        (found, child) => found ?? stopIn(child),
        null,
      );
const isArea = (each: Node) => each.name === "main";

const list = () => {
  const remove = node("b-remove-2");
  const rows = [
    node("li-1", node("b-open-1"), node("b-remove-1")),
    node("li-2", node("b-open-2"), node("actions", remove)),
    node("li-3", node("b-open-3")),
  ];
  const ul = node("ul", ...rows);
  const main = node("main", node("b-new"), ul);
  return { main, ul, rows, remove, place: placeOf(remove, isArea) };
};

describe("successorOf", () => {
  it("goes to the row that takes a removed row's place", () => {
    const { rows, place } = list();
    cut(rows[1]);
    expect(successorOf(place, stopIn)).toBe("b-open-3");
  });

  it("goes to the row before when the last one was removed", () => {
    const { rows, place } = list();
    cut(rows[2]);
    cut(rows[1]);
    expect(successorOf(place, stopIn)).toBe("b-open-1");
  });

  it("stays in the row when only its button goes", () => {
    const { remove, place } = list();
    cut(remove);
    expect(successorOf(place, stopIn)).toBe("b-open-2");
  });

  it("goes further out with the whole list gone, and nowhere without its area", () => {
    const { main, ul, place } = list();
    cut(ul);
    expect(successorOf(place, stopIn)).toBe("b-new");
    main.isConnected = false;
    expect(successorOf(place, stopIn)).toBeNull();
  });

  it("knows no place outside an area", () => {
    const button = node("b");
    node("body", button);
    expect(placeOf(button, isArea)).toEqual([]);
  });
});
