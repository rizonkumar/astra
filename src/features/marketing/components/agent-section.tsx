import { AgentDemo } from "./agent-demo";
import { Section, SPLIT, SPLIT_PICTURE, SPLIT_TEXT } from "./section";

const ABILITIES = [
  {
    title: "File tools",
    body: "The agent reads, creates, renames and deletes files, then lists what it changed.",
  },
  {
    title: "Background runs",
    body: "Runs on Inngest, so closing the browser doesn't stop a task halfway.",
  },
  {
    title: "Cancel and retry",
    body: "Stop a run at any point, or retry any message.",
  },
];

export const AgentSection = () => (
  <Section
    id="agent"
    index="01"
    name="Agent"
    readout="read · create · rename · delete"
    title="An agent that edits the files in your project"
  >
    <div className={SPLIT}>
      <div className={SPLIT_TEXT}>
        <p className="text-foreground/80 text-base leading-relaxed text-pretty">
          Describe the change in the chat. The agent opens the files it needs,
          writes the edit, and the preview reloads with it.
        </p>
        <ul className="mt-8 flex flex-col">
          {ABILITIES.map(({ title, body }) => (
            <li key={title} className="border-t py-4">
              <h3 className="text-[15px] font-semibold">{title}</h3>
              <p className="text-foreground/80 mt-1 text-sm leading-relaxed">
                {body}
              </p>
            </li>
          ))}
        </ul>
      </div>
      <div className={SPLIT_PICTURE}>
        <AgentDemo />
      </div>
    </div>
  </Section>
);
