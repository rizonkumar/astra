import type { JSONSchema7 } from "ai";
import { describe, expect, it } from "vitest";

import {
  formatRules,
  getSystemPrompt,
} from "@/features/conversations/inngest/prompts";
import {
  coerceToSchema,
  correctiveToolError,
  findTextToolCalls,
  fixToolInput,
  repairToolCall,
  rewriteToolErrors,
} from "@/features/conversations/inngest/tool-repair";
import {
  describeBinaryFile,
  formatBytes,
  imageTypeOf,
} from "@/features/conversations/lib/binary-files";
import {
  cleanReplyText,
  replyTextOf,
} from "@/features/conversations/lib/reply-text";
import {
  asksUser,
  classifyMessage,
  findRepetitionLoop,
  isSmallModel,
  pickSmallModelTools,
  smallModelNotice,
  titleFromMessage,
  wantsChange,
} from "@/features/conversations/lib/run-profile";
import { parseParameterCount } from "@/lib/ai/ollama";

const pathsSchema: JSONSchema7 = {
  type: "object",
  properties: {
    paths: {
      type: "array",
      items: { type: "string", minLength: 1 },
      minItems: 1,
      maxItems: 20,
    },
  },
  required: ["paths"],
};

const updateFileSchema: JSONSchema7 = {
  type: "object",
  properties: {
    path: { type: "string" },
    edits: {
      type: "array",
      items: {
        type: "object",
        properties: { find: { type: "string" }, replace: { type: "string" } },
        required: ["find", "replace"],
      },
    },
    content: { type: "string" },
  },
  required: ["path"],
};

describe("tool argument repair", () => {
  it("wraps a single path where readFiles wants a list", () => {
    expect(coerceToSchema({ paths: "src/app/page.tsx" }, pathsSchema)).toEqual({
      paths: ["src/app/page.tsx"],
    });
  });

  it("renames a singular or near-miss key to the schema's", () => {
    for (const key of ["path", "file", "file_path", "filePath", "files"]) {
      expect(
        coerceToSchema({ [key]: "public/images/a.png" }, pathsSchema),
      ).toEqual({ paths: ["public/images/a.png"] });
    }
    expect(
      coerceToSchema(
        {
          file_path: "src/a.ts",
          edits: [{ old_text: "a", new_text: "b" }],
        },
        updateFileSchema,
      ),
    ).toEqual({ path: "src/a.ts", edits: [{ find: "a", replace: "b" }] });
  });

  it("doesn't rename a key the schema already has", () => {
    expect(
      coerceToSchema({ path: "a.ts", content: "x" }, updateFileSchema),
    ).toEqual({ path: "a.ts", content: "x" });
  });

  it("repairs a whole readFiles call from the SDK", async () => {
    const repaired = await repairToolCall({
      toolCall: {
        type: "tool-call",
        toolCallId: "1",
        toolName: "readfiles",
        input: '{"path": "public/images/tinder/dates-dark.png"}',
      },
      tools: { readFiles: {} } as never,
      inputSchema: async () => pathsSchema,
      instructions: undefined,
      system: undefined,
      messages: [],
      error: new Error("invalid") as never,
    });
    expect(repaired).toMatchObject({
      toolName: "readFiles",
      input: '{"paths":["public/images/tinder/dates-dark.png"]}',
    });
  });

  it("keeps updateFile's edits when a model also sends content", () => {
    expect(
      fixToolInput("updateFile", {
        path: "README.md",
        edits: [{ find: "wether", replace: "weather" }],
        content: "",
      }),
    ).toEqual({
      path: "README.md",
      edits: [{ find: "wether", replace: "weather" }],
    });
    expect(
      fixToolInput("updateFile", { path: "a", edits: [], content: "x" }),
    ).toEqual({ path: "a", content: "x" });
    expect(fixToolInput("readFiles", { paths: ["a"] })).toEqual({
      paths: ["a"],
    });
  });

  it("finds calls written in OpenAI's function wrapper", () => {
    const text =
      '{"type":"function","function":{"name":"readFiles","parameters":{"paths":["README.md"]}}}';
    expect(findTextToolCalls(text, ["readFiles"])).toMatchObject([
      { toolName: "readFiles", input: { paths: ["README.md"] } },
    ]);
  });
});

describe("tool errors", () => {
  it("gives the model a short corrective error with an example", () => {
    const error = correctiveToolError(
      "readFiles",
      "Invalid input: expected array, received string (at paths).",
    );
    expect(error).toMatch(/^Error: invalid input for readFiles\./);
    expect(error).toContain('{"paths": ["src/app/page.tsx"]}');
    expect(error).toContain("don't mention it in your reply");
  });

  it("swaps the SDK's long validation errors for corrective ones", () => {
    const raw =
      'Invalid input for tool readFiles: Type validation failed: Value: {"paths":"a.png"}.\nError message: [{"code":"invalid_type","expected":"array","message":"Invalid input: expected array, received string","path":["paths"]}]';
    const [message] = rewriteToolErrors(
      [
        {
          role: "tool",
          content: [
            {
              type: "tool-result",
              toolCallId: "1",
              toolName: "readFiles",
              output: { type: "error-text", value: raw },
            },
          ],
        },
      ],
      ["listFiles", "readFiles"],
    );
    const value = (message.content as { output: { value: string } }[])[0].output
      .value;
    expect(value).toContain("Invalid input: expected array, received string");
    expect(value).toContain('at "paths"');
    expect(value).not.toContain("Type validation failed");
  });

  it("reads the issues out of a multi-line SDK error", () => {
    const raw =
      'Invalid input for tool updateFile: Type validation failed: Value: {"path":"README.md","edits":[],"content":""}.\nError message: [\n  {\n    "code": "custom",\n    "path": [],\n    "message": "Provide exactly one of \\"edits\\" or \\"content\\""\n  }\n]';
    const [message] = rewriteToolErrors([
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "1",
            toolName: "updateFile",
            output: { type: "error-text", value: raw },
          },
        ],
      },
    ]);
    const value = (message.content as { output: { value: string } }[])[0].output
      .value;
    expect(value).toContain(
      'Error: invalid input for updateFile. Provide exactly one of "edits" or "content".',
    );
  });

  it("names the real tools when the model calls one that doesn't exist", () => {
    const [message] = rewriteToolErrors(
      [
        {
          role: "tool",
          content: [
            {
              type: "tool-result",
              toolCallId: "1",
              toolName: "readBinaryFile",
              output: {
                type: "error-text",
                value: "Model tried to call unavailable tool 'readBinaryFile'.",
              },
            },
          ],
        },
      ],
      ["listFiles", "readFiles"],
    );
    const value = (message.content as { output: { value: string } }[])[0].output
      .value;
    expect(value).toContain('unknown tool "readBinaryFile"');
    expect(value).toContain("listFiles, readFiles");
  });

  it("leaves other messages and results alone", () => {
    const messages = [
      { role: "assistant", content: "hi" },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "1",
            toolName: "readFiles",
            output: { type: "text", value: "=== a.ts ===" },
          },
        ],
      },
    ];
    expect(rewriteToolErrors(messages)).toEqual(messages);
  });
});

describe("reply cleaning", () => {
  it("drops talk about tool inputs that blames the user", () => {
    const reply =
      "It looks like the readFiles tool is expecting an array of paths, but you provided a single path. Can you try providing an array of paths, separated by commas?\n\nThe page renders a weather card.";
    expect(cleanReplyText(reply)).toBe("The page renders a weather card.");
  });

  it("drops suggestions to use tools that don't exist", () => {
    const reply =
      "This is an image. You could use the `readBinaryFile` tool to read it. It shows a dating app screen.";
    expect(cleanReplyText(reply)).toBe(
      "This is an image. It shows a dating app screen.",
    );
  });

  it("drops the model talking about the user in the third person", () => {
    const reply =
      "Since the user asked for multiple choices, I should have answered directly. Here's the corrected response:\n\nI'm doing well, thanks for asking!";
    expect(cleanReplyText(reply)).toBe("I'm doing well, thanks for asking!");
  });

  it("drops a tool call written in the function wrapper", () => {
    const reply =
      'Sure.\n```\n{"type":"function","function":{"name":"createPlan","parameters":{"steps":[]}}}\n```';
    expect(cleanReplyText(reply)).toBe("Sure.");
  });

  it("drops a tool call cut off at the end, with its open fence", () => {
    expect(
      cleanReplyText(
        'Adding it now.\n```json\n{"name": "createFiles", "parameters": {"files": "[{\\"path\\": \\"src/app/layout.tsx\\", \\"content\\": \\"\\n\\n',
      ),
    ).toBe("Adding it now.");
  });

  it("keeps a complete JSON object with a name in a code block", () => {
    const reply =
      'Your package.json:\n\n```json\n{"name": "chatq", "version": "0.1.0"}\n```\n\nThat is all.';
    expect(cleanReplyText(reply)).toBe(reply);
  });

  it("drops the debris of a botched tool call", () => {
    expect(cleanReplyText('md"}]"}}')).toBe("");
    expect(cleanReplyText('Fixed it.\n"}]}')).toBe("Fixed it.");
    expect(cleanReplyText('Use `{"a": [1]}` here.')).toBe(
      'Use `{"a": [1]}` here.',
    );
  });

  it("drops code blocks that only name a tool", () => {
    expect(
      cleanReplyText(
        'First, list the files:\n```\nlistFiles\n```\nThen:\n```\nupdateFile "src/a.tsx"\n```',
      ),
    ).toBe("First, list the files:\n\nThen:");
  });

  it("drops echoed corrective errors", () => {
    expect(
      cleanReplyText(
        'Done.\nA valid call looks like: {"paths": ["a"]}\nThis message is for you, not the user: fix it.',
      ),
    ).toBe("Done.");
  });

  it("keeps normal explanations, function names and code blocks", () => {
    const reply =
      "The `getForecast` function fetches the weather. `WeatherCard` renders it.\n\n```ts\n// the readFiles tool expects an array\nconst a = 1;\n```";
    expect(cleanReplyText(reply)).toBe(reply);
  });
});

describe("replies of hosted models", () => {
  it("keep JSON that looks like a tool call, and every sentence", () => {
    const reply =
      'Since the user asked, the API returns:\n```json\n{"name": "deploy", "arguments": {}}\n```';
    expect(replyTextOf(reply, "openai:gpt-5")).toBe(reply);
    expect(replyTextOf(reply, "ollama:llama3.2")).not.toContain("deploy");
  });

  it("a dotfile at the start of a line keeps its dot", () => {
    expect(cleanReplyText(".gitignore now lists dist. Done.")).toBe(
      ".gitignore now lists dist. Done.",
    );
  });
});

describe("binary files", () => {
  it("describes an image in one line", () => {
    expect(
      describeBinaryFile("public/images/tinder/dates-dark.png", {
        size: 120 * 1024,
        contentType: "image/png",
      }),
    ).toBe(
      "dates-dark.png is a 120 KB PNG image; its contents can't be read as text.",
    );
  });

  it("uses the right article and leaves out unknown sizes", () => {
    expect(describeBinaryFile("fonts/a.woff2", { size: 8 * 1024 })).toBe(
      "a.woff2 is an 8 KB WOFF2 font; its contents can't be read as text.",
    );
    expect(describeBinaryFile("data.bin")).toBe(
      "data.bin is a binary file; its contents can't be read as text.",
    );
  });

  it("formats sizes", () => {
    expect(formatBytes(830)).toBe("830 bytes");
    expect(formatBytes(1536)).toBe("2 KB");
    expect(formatBytes(1.4 * 1024 * 1024)).toBe("1.4 MB");
  });

  it("finds the image type from the stored type or the extension", () => {
    expect(imageTypeOf("a.png")).toBe("image/png");
    expect(imageTypeOf("a.bin", { size: 1, contentType: "image/jpeg" })).toBe(
      "image/jpeg",
    );
    expect(imageTypeOf("a.svg")).toBeUndefined();
    expect(imageTypeOf("a.woff2", { size: 1 })).toBeUndefined();
  });
});

describe("run profile", () => {
  it("treats local models under 8B as small", () => {
    expect(
      isSmallModel("ollama:llama3.2:latest", parseParameterCount("3.2B")),
    ).toBe(true);
    expect(
      isSmallModel("ollama:gemma3:270m", parseParameterCount("268.10M")),
    ).toBe(true);
    expect(
      isSmallModel("ollama:gemma4:31b", parseParameterCount("31.3B")),
    ).toBe(false);
    expect(isSmallModel("ollama:mystery", 0)).toBe(false);
    expect(isSmallModel("openai:gpt-5-mini", 1e9)).toBe(false);
  });

  it("routes conversation without tools and everything else as a task", () => {
    for (const text of [
      "how are you doing?",
      "How are you?",
      "hi",
      "Hello!",
      "thanks",
      "thank you so much",
      "great job",
      "who are you?",
      "what can you do?",
    ]) {
      expect(classifyMessage(text), text).toBe("chat");
    }
    for (const text of [
      "explain me the code",
      "what does src/app/page.tsx do?",
      "add a footer with the year",
      "fix the typo in README",
      "list the files",
      "yes",
      "go ahead",
      "continue",
      "thanks, now add a dark mode toggle",
      "hi, can you fix the build?",
      "hey the login is broken",
      "thanks, the sidebar still flickers",
    ]) {
      expect(classifyMessage(text), text).toBe("task");
    }
    expect(classifyMessage("hi", { hasContext: true })).toBe("task");
    expect(classifyMessage("ok", { afterQuestion: true })).toBe("task");
    expect(asksUser({ content: "All done.\n\nShall I add tests?" })).toBe(true);
    expect(asksUser({ content: "Why? Because.\nDone." })).toBe(false);
  });

  it("gives small models the core file tools plus what the request asks for", () => {
    const all = [
      "listFiles",
      "readFiles",
      "searchFiles",
      "createFiles",
      "updateFile",
      "createFolder",
      "renameFile",
      "deleteFiles",
      "updateRules",
      "updatePlan",
      "runCommand",
      "askUser",
      "scrapeUrls",
    ];
    expect(pickSmallModelTools(all, "fix the typo in README")).toEqual([
      "listFiles",
      "readFiles",
      "searchFiles",
      "createFiles",
      "updateFile",
    ]);
    expect(pickSmallModelTools(all, "remember: always use pnpm")).toContain(
      "updateRules",
    );
    expect(pickSmallModelTools(all, "delete the old logo")).toContain(
      "deleteFiles",
    );
    expect(pickSmallModelTools(all, "make a plan first")).toContain(
      "updatePlan",
    );
    expect(
      pickSmallModelTools([...all, "searchWeb"], "search the web for vite 7"),
    ).toEqual(expect.arrayContaining(["searchWeb", "scrapeUrls"]));
    expect(pickSmallModelTools(["readFiles", "proposePlan"], "x")).toEqual([
      "readFiles",
      "proposePlan",
    ]);
  });

  it("knows a change request from a question", () => {
    expect(wantsChange("add a footer with the year")).toBe(true);
    expect(wantsChange("fix the typo in README")).toBe(true);
    expect(wantsChange("what does src/app/page.tsx do?")).toBe(false);
    expect(wantsChange("list the files")).toBe(false);
  });

  it("says plainly when a model is too small", () => {
    expect(smallModelNotice("llama3.2")).toBe(
      "llama3.2 is a small model; for code changes try a larger model.",
    );
  });

  it("spots a model stuck repeating itself, and nothing else", () => {
    const start = "Here is the footer:\n";
    expect(findRepetitionLoop(start + "```\n".repeat(80))).toBe(start.length);
    expect(findRepetitionLoop("ok " + "ab".repeat(200))).toBe(3);
    expect(findRepetitionLoop("| a | b |\n|" + "-".repeat(60) + "|")).toBe(-1);
    expect(findRepetitionLoop("const x = 1;\n".repeat(5))).toBe(-1);
    expect(findRepetitionLoop("A normal reply that just ends.")).toBe(-1);
    expect(findRepetitionLoop(" ".repeat(500))).toBe(-1);
  });

  it("titles small talk from the message itself", () => {
    expect(titleFromMessage("how are you doing?")).toBe("How are you doing");
    expect(titleFromMessage("  hi  there!! ")).toBe("Hi there");
  });
});

describe("prompts", () => {
  it("gives small models a short prompt that answers small talk directly", () => {
    const small = getSystemPrompt("agent", { small: true });
    expect(small.length).toBeLessThan(getSystemPrompt("agent").length / 2);
    expect(small).toMatch(/greeting, thanks or small talk/);
    expect(small).toMatch(/Do not call tools/);
    expect(getSystemPrompt("ask", { small: true })).toMatch(/Ask mode/);
    // Plan mode needs its full instructions to call proposePlan.
    expect(getSystemPrompt("plan", { small: true })).toBe(
      getSystemPrompt("plan"),
    );
  });

  it("marks project rules as reference for small models", () => {
    const rules = [{ path: "AGENTS.md", content: "Read the docs first." }];
    const reference = formatRules(rules, "Answer in English.", {
      reference: true,
    });
    expect(reference).toMatch(/^\n\n# Reference: project rules/);
    expect(reference).toMatch(/not a task and not a message from the user/);
    expect(reference).toContain('<rules path="AGENTS.md">');
    expect(reference).toContain('<rules source="user settings">');
    expect(formatRules([], "", { reference: true })).toBe("");
    expect(formatRules(rules, "")).toMatch(/# Project rules/);
  });
});
