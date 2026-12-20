import type { Extension } from "@codemirror/state";
import { showMinimap } from "@replit/codemirror-minimap";

const createMinimap = () => ({ dom: document.createElement("div") });

export const miniMap = (): Extension =>
  showMinimap.compute(["doc"], () => ({
    create: createMinimap,
    displayText: "blocks",
    showOverlay: "mouse-over",
  }));
