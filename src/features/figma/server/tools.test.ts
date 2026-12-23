import { randomBytes } from "node:crypto";

import { getFunctionName } from "convex/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { parseToolInput } from "@/features/conversations/inngest/tool-kit";

const mocks = vi.hoisted(() => ({
  mutation: vi.fn(),
  query: vi.fn(),
  requireFigmaToken: vi.fn(),
  renderLayers: vi.fn(),
  readImageFills: vi.fn(),
  downloadImage: vi.fn(),
}));
vi.mock("@/lib/convex-server", () => ({
  convex: { mutation: mocks.mutation, query: mocks.query },
  getInternalKey: () => "key",
}));
vi.mock("./token", () => ({ requireFigmaToken: mocks.requireFigmaToken }));
vi.mock("./storage", () => ({ storeBytes: async () => "stored" }));
vi.mock("./client", () => ({
  renderLayers: mocks.renderLayers,
  readImageFills: mocks.readImageFills,
  downloadImage: mocks.downloadImage,
}));

import { figmaTools } from "./tools";

const token = randomBytes(20).toString("hex");
const ctx = {
  internalKey: "key",
  projectId: "p" as never,
  messageId: "m" as never,
  runId: "run",
  mode: "agent" as const,
  userId: "user_1",
  figmaFiles: ["KEY1"],
};

const run = (input: unknown, over: object = {}) => {
  const tool = figmaTools.saveFigmaImages;
  const parsed = parseToolInput(tool.inputSchema, input, "saveFigmaImages");
  if (!parsed.success) throw parsed.error;
  return tool.run(parsed.data, { ...ctx, ...over });
};

const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0]);
const SVG = new TextEncoder().encode("<svg><path/></svg>");
const FILL = "abcdef1234567890";

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.requireFigmaToken.mockResolvedValue(token);
  mocks.query.mockImplementation(async (_fn, { paths }) =>
    paths.map((path: string) =>
      path === "taken.svg" ? { path, content: "" } : { path, error: "none" },
    ),
  );
  mocks.mutation.mockImplementation(async (_fn, { path }) => path);
  mocks.renderLayers.mockResolvedValue({
    "1:2": "https://f/svg",
    "1:3": "https://f/svg",
  });
  mocks.readImageFills.mockResolvedValue({ [FILL]: "https://f/jpg" });
  mocks.downloadImage.mockImplementation(async (link: string) =>
    link.endsWith("svg") ? SVG : JPG,
  );
});

describe("saveFigmaImages", () => {
  it("saves icons as text and pictures as what they are", async () => {
    const result = await run({
      files: [
        { id: "node:1:2", path: "public/logo.svg" },
        { id: "node:1:3", path: "public/icon.svg" },
        { id: `fill:${FILL}`, path: "public/hero.png" },
      ],
    });
    expect(mocks.requireFigmaToken).toHaveBeenCalledWith("user_1");
    expect(mocks.renderLayers).toHaveBeenCalledTimes(1);
    expect(result.paths).toEqual([
      "public/logo.svg",
      "public/icon.svg",
      "public/hero.jpg",
    ]);
    const names = mocks.mutation.mock.calls.map(([fn]) => getFunctionName(fn));
    expect(names).toContain("system:createImageFile");
    expect(JSON.stringify([result, mocks.mutation.mock.calls])).not.toContain(
      token,
    );
  });

  it("doesn't ask Figma for what can't be saved", async () => {
    const result = await run(
      {
        files: [
          { id: "node:1:2", path: "taken.svg" },
          { id: "node:1:3", path: "photo.png" },
          { id: `fill:${FILL}`, path: "fill.svg" },
        ],
      },
      { branchId: "b" as never },
    );
    expect(result.failed).toBe(true);
    expect(result.output).toMatch(/already exists/);
    expect(result.output).toMatch(/branch holds text files only/);
    expect(result.output).toMatch(/a fill is a picture/);
    expect(mocks.requireFigmaToken).not.toHaveBeenCalled();
  });

  it("only reads Figma files the user attached a frame of", async () => {
    const files = [{ id: "node:1:2", path: "a.svg" }];
    await expect(run({ files }, { figmaFiles: [] })).rejects.toThrow(
      /no Figma frame/,
    );
    await expect(run({ files, file: "OTHER" })).rejects.toThrow(/KEY1/);
    expect(mocks.requireFigmaToken).not.toHaveBeenCalled();
  });

  it("reports the images it couldn't save next to the others", async () => {
    mocks.renderLayers.mockResolvedValue({ "1:2": "https://f/svg" });
    const result = await run({
      files: [
        { id: "node:1:2", path: "a.svg" },
        { id: "node:9:9", path: "b.svg" },
      ],
    });
    expect(result.paths).toEqual(["a.svg"]);
    expect(result.output).toMatch(/node:9:9 → b\.svg.*couldn't draw/);
  });
});
