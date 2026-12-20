import { Kbd } from "@/components/ui/kbd";
import { COMPLETION_MODEL_ID } from "@/features/marketing/lib/content";

import { CodeLine, CodeTokens, type Token } from "./code";
import { ModelChip, WindowFrame } from "./window-frame";
import { Section } from "./section";

const SUGGEST_CODE: Token[][] = [
  [
    { text: "export", tone: "kw" },
    { text: " " },
    { text: "const", tone: "kw" },
    { text: " " },
    { text: "formatPrice", tone: "fn" },
    { text: " = (cents: " },
    { text: "number", tone: "kw" },
    { text: ") =>" },
  ],
];

const SUGGEST_GHOST = [
  '  new Intl.NumberFormat("en-US", {',
  '    style: "currency",',
  '    currency: "USD",',
  "  }).format(cents / 100);",
];

const EDIT_BEFORE: Token[][] = [
  [
    { text: "export", tone: "kw" },
    { text: " " },
    { text: "const", tone: "kw" },
    { text: " " },
    { text: "total", tone: "fn" },
    { text: " = (items: Item[]) => {" },
  ],
];

/** The lines the quick edit rewrote; tide marks AI-authored text. */
const EDIT_AI = [
  "  if (items.length === 0) return 0;",
  "  return items.reduce((sum, item) => sum + item.price, 0);",
];

const EDIT_AFTER: Token[][] = [[{ text: "};" }]];

const SuggestionShot = () => (
  <WindowFrame
    label="An inline suggestion in tide ghost text after the cursor, accepted with Tab"
    path="src/lib/format.ts"
    meta={<ModelChip model={COMPLETION_MODEL_ID} />}
    className="h-full"
  >
    <div className="flex-1 py-3 font-mono text-[11.5px] leading-[1.8]">
      {SUGGEST_CODE.map((line, index) => (
        <CodeLine key={index} n={index + 1}>
          <CodeTokens tokens={line} />
          <span
            aria-hidden
            className="bg-primary ml-px inline-block h-[1.1em] w-px align-middle"
          />
        </CodeLine>
      ))}
      {SUGGEST_GHOST.map((text, index) => (
        <CodeLine key={text} n={SUGGEST_CODE.length + index + 1}>
          <span className="text-ai/75">{text}</span>
          {index === SUGGEST_GHOST.length - 1 ? (
            <Kbd className="ml-3 h-4 align-middle text-[10px]">Tab</Kbd>
          ) : null}
        </CodeLine>
      ))}
    </div>
  </WindowFrame>
);

const QuickEditShot = () => (
  <WindowFrame
    label="A quick edit: the instruction, the rewritten lines in tide, and Accept or Reject buttons"
    path="src/lib/cart.ts"
    className="h-full"
  >
    <div className="flex-1 py-3 font-mono text-[11.5px] leading-[1.8]">
      {EDIT_BEFORE.map((line, index) => (
        <CodeLine key={index} n={index + 1}>
          <CodeTokens tokens={line} />
        </CodeLine>
      ))}
      {EDIT_AI.map((text, index) => (
        <CodeLine
          key={text}
          n={EDIT_BEFORE.length + index + 1}
          className="bg-ai/10"
        >
          <span className="text-ai">{text}</span>
        </CodeLine>
      ))}
      {EDIT_AFTER.map((line, index) => (
        <CodeLine
          key={index}
          n={EDIT_BEFORE.length + EDIT_AI.length + index + 1}
        >
          <CodeTokens tokens={line} />
        </CodeLine>
      ))}
      <div className="bg-popover shadow-overlay mx-3 mt-3 flex flex-col gap-2 rounded-lg border p-2 font-sans text-[12px] sm:ml-11">
        <p className="bg-muted text-foreground rounded-sm border px-2 py-1.5">
          Return 0 for an empty cart
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="label-micro text-ai px-1">AI edit</span>
          <span className="bg-primary text-primary-foreground ml-auto inline-flex h-6 items-center gap-1.5 rounded-sm px-2 font-medium">
            Accept{" "}
            <Kbd className="bg-primary-foreground/15 text-primary-foreground border-transparent">
              ⌘↵
            </Kbd>
          </span>
          <span className="inline-flex h-6 items-center gap-1.5 rounded-sm border px-2 font-medium">
            Reject <Kbd>Esc</Kbd>
          </span>
        </div>
      </div>
    </div>
  </WindowFrame>
);

const PANELS = [
  {
    title: "Inline suggestions",
    body: "Ghost text from a fast model appears at the cursor. Press Tab to accept it.",
    Shot: SuggestionShot,
  },
  {
    title: "Quick edit with ⌘K",
    body: "Select code, describe the change, then accept or reject the result. Paste a URL and the model can read the page.",
    Shot: QuickEditShot,
  },
];

export const EditorSection = () => (
  <Section
    id="editor"
    index="03"
    name="Editor"
    readout="CodeMirror 6 · tabs · minimap"
    title="Inline suggestions and quick edits in a real editor"
    lede="Syntax highlighting, tabs and a minimap from CodeMirror 6, with two AI tools that stay inside the file you're working on."
  >
    <div className="grid grid-cols-1 gap-12 md:grid-cols-2 md:gap-8 lg:gap-12">
      {PANELS.map(({ title, body, Shot }) => (
        <div key={title} className="flex flex-col">
          <h3 className="text-[15px] font-semibold">{title}</h3>
          <p className="text-foreground/80 mt-1.5 max-w-md text-sm leading-relaxed">
            {body}
          </p>
          <div className="mt-6 h-[250px]">
            <Shot />
          </div>
        </div>
      ))}
    </div>
  </Section>
);
