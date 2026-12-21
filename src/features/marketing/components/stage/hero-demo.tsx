"use client";

import { useCallback, useState } from "react";

import { CHAT_MODEL_ID } from "@/features/marketing/lib/content";
import {
  sleep,
  usePlayInView,
} from "@/features/marketing/lib/use-play-in-view";

import {
  AgentWindow,
  emptyScene,
  finishedScene,
  type AgentScene,
  type AgentScript,
} from "./agent-window";
import { FauxCursor } from "./chrome";
import { PreviewCard } from "./preview-card";

const SCRIPT: AgentScript = {
  label:
    "Flint's Agent layout: a prompt to start a counter at 10 and add a Reset button, the agent's ticked plan and work log, the one-file diff in Changes, and the live preview showing 10.",
  model: CHAT_MODEL_ID,
  threadTitle: "Counter starts at 10",
  pastThreads: ["Dark mode toggle", "Fix hydration warning"],
  prompt: "Start the counter at 10 and add a Reset button.",
  plan: [
    "Find where the count is set",
    "Start the count at 10",
    "Add a Reset button",
  ],
  log: [
    { running: "Reading", done: "Read", target: "src/App.tsx" },
    {
      running: "Editing",
      done: "Edited",
      target: "src/App.tsx",
      stat: "+2 −1",
    },
  ],
  reply: "Done. The count starts at 10, and Reset puts it back.",
  file: "src/App.tsx",
  stat: "+2 −1",
  diff: [
    { kind: " ", n: 3, text: "export default function App() {" },
    { kind: "-", n: 4, text: "  const [count, setCount] = useState(0);" },
    { kind: "+", n: 4, text: "  const [count, setCount] = useState(10);" },
    { kind: " ", n: 5, text: "  return (" },
    { kind: " ", n: 6, text: "    <main>" },
    { kind: " ", n: 7, text: "      <h1>{count}</h1>" },
    {
      kind: " ",
      n: 8,
      text: "      <button onClick={() => setCount(count + 1)}>",
    },
    { kind: " ", n: 9, text: "        +1" },
    { kind: " ", n: 10, text: "      </button>" },
    {
      kind: "+",
      n: 11,
      text: "      <button onClick={() => setCount(10)}>Reset</button>",
    },
    { kind: " ", n: 12, text: "    </main>" },
  ],
};

const FINAL = finishedScene(SCRIPT);
const EMPTY = emptyScene(SCRIPT);

interface Pointer {
  x: number;
  y: number;
  visible: boolean;
  pressed: boolean;
}

/**
 * The hero's product shot: Flint's Agent layout running one task while a
 * cursor drives it. Server-renders the finished run; plays while on screen.
 */
export const HeroDemo = () => {
  const [scene, setScene] = useState<AgentScene>(FINAL);
  const [preview, setPreview] = useState({ count: 10, hasReset: true });
  const [pointer, setPointer] = useState<Pointer>({
    x: 0,
    y: 0,
    visible: false,
    pressed: false,
  });

  const script = useCallback(
    async (signal: AbortSignal, stage: HTMLElement) => {
      const patch = (next: Partial<AgentScene>) =>
        setScene((current) => ({ ...current, ...next }));
      const wait = (ms: number) => sleep(ms, signal);

      /** Moves the pointer to the centre of a `data-target`, if it is laid out. */
      const moveTo = async (target: string, dx = 0, dy = 0) => {
        const element = stage.querySelector<HTMLElement>(
          `[data-target="${target}"]`,
        );
        if (!element || element.offsetParent === null) return false;
        const box = element.getBoundingClientRect();
        const origin = stage.getBoundingClientRect();
        setPointer((p) => ({
          ...p,
          visible: true,
          x: box.left - origin.left + box.width / 2 + dx,
          y: box.top - origin.top + box.height / 2 + dy,
        }));
        await wait(760);
        return true;
      };
      const click = async () => {
        setPointer((p) => ({ ...p, pressed: true }));
        await wait(140);
        setPointer((p) => ({ ...p, pressed: false }));
        await wait(120);
      };

      await wait(1400);

      // Beat 1: a new thread clears the window (the reset has a visible cause).
      if (await moveTo("new-thread")) await click();
      setScene(EMPTY);
      setPreview({ count: 0, hasReset: false });
      await wait(500);

      // Beat 2: the prompt is typed and sent.
      const box = stage.querySelector<HTMLElement>('[data-target="composer"]');
      const left = box ? -box.getBoundingClientRect().width / 2 + 60 : 0;
      await moveTo("composer", left, -12);
      await click();
      for (let i = 1; i <= SCRIPT.prompt.length; i++) {
        patch({ composer: SCRIPT.prompt.slice(0, i) });
        await wait(SCRIPT.prompt[i - 1] === " " ? 70 : 34);
      }
      await wait(300);
      await moveTo("send");
      await click();
      patch({ composer: "", sent: true, thinking: true });
      setPointer((p) => ({ ...p, visible: false }));

      // Beat 3: plan, read, edit, diff.
      await wait(1100);
      patch({ thinking: false, plan: 0 });
      await wait(700);
      patch({ log: ["running", "hidden"] });
      await wait(900);
      patch({ log: ["done", "hidden"], plan: 1 });
      await wait(400);
      patch({ log: ["done", "running"] });
      for (let i = 1; i <= SCRIPT.diff.length; i++) {
        patch({ diff: i });
        await wait(85);
      }
      await wait(300);
      patch({ log: ["done", "done"], plan: 2 });
      await wait(450);
      patch({ plan: 3 });
      setPreview({ count: 10, hasReset: true });

      // Beat 4: the reply streams in.
      const words = SCRIPT.reply.split(" ").length;
      for (let i = 1; i <= words; i++) {
        patch({ reply: i });
        await wait(70);
      }

      // Beat 5: the payoff, tried in the preview.
      await wait(500);
      if (await moveTo("increment")) {
        await click();
        setPreview({ count: 11, hasReset: true });
        await wait(500);
        await click();
        setPreview({ count: 12, hasReset: true });
        await wait(500);
        await moveTo("reset");
        await click();
        setPreview({ count: 10, hasReset: true });
      }
      await wait(900);
      setPointer((p) => ({ ...p, visible: false }));
      await wait(4200);
    },
    [],
  );

  const stageRef = usePlayInView<HTMLDivElement>(script, {
    loop: true,
    threshold: 0.3,
  });

  return (
    <div ref={stageRef} className="relative">
      <AgentWindow
        script={SCRIPT}
        scene={scene}
        className="h-[540px] md:h-[600px]"
      />
      <PreviewCard
        count={preview.count}
        hasReset={preview.hasReset}
        className="relative z-10 mt-3 mr-3 ml-auto lg:absolute lg:right-[-28px] lg:-bottom-12 lg:mt-0 lg:mr-0 xl:right-[-48px]"
      />
      <FauxCursor {...pointer} />
    </div>
  );
};
