import { describe, expect, it } from "vitest";

import { TEMPLATE_CATALOG } from "./catalog";
import { STARTERS } from "./registry";

describe("starter previews", () => {
  it.each(TEMPLATE_CATALOG)(
    "$id: the card preview matches the starter's entry file",
    ({ id, preview }) => {
      const file = STARTERS[id].files.find((f) => f.path === preview.file);
      expect(file, `${preview.file} exists`).toBeDefined();
      const body = file!.content;
      for (const line of preview.lines) expect(body).toContain(line);
    },
  );
});
