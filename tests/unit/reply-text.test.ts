import { describe, expect, it } from "vitest";

import {
  balancedObject,
  cleanReplyText,
  isToolCallShape,
  parseLooseJson,
} from "@/features/conversations/lib/reply-text";

describe("parseLooseJson", () => {
  it("parses plain JSON", () => {
    expect(parseLooseJson('{"a": [1, 2]}')).toEqual({ a: [1, 2] });
  });

  it("accepts Python-style quoting and literals", () => {
    expect(parseLooseJson("{'a': True, 'b': None, 'c': False}")).toEqual({
      a: true,
      b: null,
      c: false,
    });
    expect(parseLooseJson("['src/a.ts', 'b.ts']")).toEqual([
      "src/a.ts",
      "b.ts",
    ]);
  });

  it("keeps double quotes inside single-quoted strings", () => {
    expect(parseLooseJson(`{'text': 'say "hi"'}`)).toEqual({
      text: 'say "hi"',
    });
  });

  it("returns undefined when nothing parses", () => {
    expect(parseLooseJson("not json")).toBeUndefined();
    expect(parseLooseJson("{")).toBeUndefined();
  });
});

describe("balancedObject", () => {
  it("returns the balanced object at the start index", () => {
    const text = 'before {"a": {"b": 1}} after';
    expect(balancedObject(text, text.indexOf("{"))).toBe('{"a": {"b": 1}}');
  });

  it("ignores braces inside strings, including escaped quotes", () => {
    const text = '{"a": "}{\\"}"} tail';
    expect(balancedObject(text, 0)).toBe('{"a": "}{\\"}"}');
  });

  it("returns null when the object never closes", () => {
    expect(balancedObject('{"a": {', 0)).toBeNull();
  });
});

describe("isToolCallShape", () => {
  it("needs a string name and parameters or arguments", () => {
    expect(isToolCallShape({ name: "readFiles", parameters: {} })).toBe(true);
    expect(isToolCallShape({ name: "x", arguments: "{}" })).toBe(true);
    expect(isToolCallShape({ name: "x" })).toBe(false);
    expect(isToolCallShape({ name: 1, parameters: {} })).toBe(false);
    expect(isToolCallShape([{ name: "x", parameters: {} }])).toBe(false);
    expect(isToolCallShape(null)).toBe(false);
    expect(isToolCallShape("x")).toBe(false);
  });
});

describe("cleanReplyText", () => {
  it("leaves ordinary prose and code alone", () => {
    const text = "Here is the fix:\n\n```ts\nconst a = { b: 1 };\n```";
    expect(cleanReplyText(text)).toBe(text);
  });

  it("cuts a tool call written as JSON", () => {
    expect(
      cleanReplyText(
        'Let me look.\n{"name": "readFiles", "parameters": {"paths": ["a.ts"]}}\nDone.',
      ),
    ).toBe("Let me look.\n\nDone.");
  });

  it("cuts calls to tools that don't exist and Python-style calls", () => {
    expect(
      cleanReplyText("A {'name': 'madeUpTool', 'arguments': {'x': None}} B"),
    ).toBe("A  B");
  });

  it("unwraps a code fence that only held a tool call", () => {
    expect(
      cleanReplyText(
        'Reading the file.\n```json\n{"name": "readFiles", "parameters": {}}\n```\nThat is all.',
      ),
    ).toBe("Reading the file.\n\nThat is all.");
  });

  it("drops echoed tool errors", () => {
    const text = [
      "I tried again.",
      'Error: invalid input for tool "writeFile"',
      "✖ Expected string, received number",
      "→ at paths[0]",
      'Error: unknown tool "foo"',
      'Error: "runCommand" is not available',
      "Still working on it.",
    ].join("\n");
    expect(cleanReplyText(text)).toBe("I tried again.\nStill working on it.");
  });

  it("keeps lines that only mention errors in prose", () => {
    expect(cleanReplyText("The Error: invalid input for x is fixed.")).toBe(
      "The Error: invalid input for x is fixed.",
    );
  });

  it("collapses blank runs and stray separators left behind", () => {
    expect(
      cleanReplyText(
        'One.\n{"name": "a", "parameters": {}};\n\n\n\n{"name": "b", "parameters": {}}\nTwo.',
      ),
    ).toBe("One.\n\nTwo.");
  });

  it("hides an unfinished call at the end, streaming or cut off", () => {
    const text = 'Working.\n{"name": "readFi';
    expect(cleanReplyText(text, true)).toBe("Working.");
    expect(cleanReplyText(text)).toBe("Working.");
  });

  it("returns an empty string for a reply that was only a call", () => {
    expect(cleanReplyText('{"name": "x", "parameters": {}}')).toBe("");
  });
});

describe("cleanReplyText with code blocks", () => {
  it("keeps blocks that follow each other apart", () => {
    const reply = "```diff\n-a\n+b\n```\n\n```json\n{}\n```";
    expect(cleanReplyText(reply)).toBe(reply);
  });

  it("keeps a bare fence that follows a block", () => {
    const reply = "```ts\nlet a\n```\n\n```\nplain\n```";
    expect(cleanReplyText(reply)).toBe(reply);
  });

  it("drops fences left empty", () => {
    expect(cleanReplyText("Done.\n\n```json\n\n```\n\nBye.")).toBe(
      "Done.\n\nBye.",
    );
  });
});
