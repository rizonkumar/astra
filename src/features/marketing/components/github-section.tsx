import { FaGithub } from "react-icons/fa";

import { LogoMark } from "@/components/brand/logo";
import { cn } from "@/lib/utils";

import { Section, SPLIT, SPLIT_PICTURE, SPLIT_TEXT } from "./section";

interface NodeProps {
  label: string;
  value: string;
  status: string;
  active?: boolean;
  icon: React.ReactNode;
}

const FlowNode = ({ label, value, status, active, icon }: NodeProps) => (
  <div
    className={cn(
      "bg-card flex flex-col gap-3 rounded-lg border p-4",
      active && "keel-top",
    )}
  >
    <div className="flex items-center gap-2">
      {icon}
      <span className="label-micro">{label}</span>
    </div>
    <p className="truncate font-mono text-[12.5px]">{value}</p>
    <span className="text-muted-foreground bg-muted w-fit rounded-sm px-1.5 py-0.5 font-mono text-[10.5px]">
      {status}
    </span>
  </div>
);

/** A connector between two nodes with a pulse travelling along it (decorative). */
const Connector = () => (
  <div aria-hidden className="relative flex items-center justify-center">
    <div className="bg-border h-8 w-px md:h-px md:w-full" />
    <div className="absolute inset-0 hidden overflow-hidden md:block">
      <div className="animate-travel absolute inset-y-0 left-0 flex w-full items-center justify-end">
        <span className="bg-foreground/60 h-px w-8" />
      </div>
    </div>
  </div>
);

/** The dashboard's real import dialog, as a still. */
const ImportDialogShot = () => (
  <div
    role="img"
    aria-label="The Import from GitHub dialog with a repository URL filled in"
    className="bg-popover flex w-full max-w-lg flex-col gap-4 rounded-lg border p-5"
  >
    <div className="flex items-center justify-between gap-4">
      <p className="font-display text-lg font-semibold">Import from GitHub</p>
      <span className="text-muted-foreground flex gap-1 font-mono text-[11px]">
        <span className="bg-muted rounded-xs border px-1">⌘</span>
        <span className="bg-muted rounded-xs border px-1">I</span>
      </span>
    </div>
    <div className="flex flex-col gap-2">
      <span className="text-[13px] font-medium">Repository URL</span>
      <span className="bg-muted flex h-9 items-center rounded-sm border px-3 font-mono text-[12px]">
        https://github.com/you/landing-page
      </span>
    </div>
    <div className="flex justify-end gap-2 text-[13px] font-medium">
      <span className="flex h-8 items-center rounded-sm border px-3">
        Cancel
      </span>
      <span className="bg-primary text-primary-foreground flex h-8 items-center rounded-sm px-3">
        Import
      </span>
    </div>
  </div>
);

const STEPS = [
  {
    title: "Import from GitHub",
    body: "Paste a GitHub URL and Flint copies the files into a new project. The dashboard shows the import while it runs.",
  },
  {
    title: "Export to a new repository",
    body: "Push a project to a fresh repository on your account through the GitHub connection you signed in with.",
  },
];

export const GithubSection = () => (
  <Section
    id="github"
    index="05"
    name="GitHub"
    readout="⌘I import · repo scope"
    title="Bring a repository in, send the project back out"
  >
    <div className={SPLIT}>
      <ul className={cn(SPLIT_TEXT, "gap-6")}>
        {STEPS.map(({ title, body }) => (
          <li key={title}>
            <h3 className="text-[15px] font-semibold">{title}</h3>
            <p className="text-foreground/80 mt-1.5 text-sm leading-relaxed">
              {body}
            </p>
          </li>
        ))}
      </ul>
      <div className={cn(SPLIT_PICTURE, "flex flex-col gap-8")}>
        <div
          role="img"
          aria-label="A GitHub repository imported into a Flint project, then exported to a new GitHub repository"
          className="grid grid-cols-1 items-center md:grid-cols-[minmax(0,1fr)_40px_minmax(0,1fr)_40px_minmax(0,1fr)]"
        >
          <FlowNode
            label="GitHub"
            value="you/landing-page"
            status="source"
            icon={
              <FaGithub aria-hidden className="text-muted-foreground size-4" />
            }
          />
          <Connector />
          <FlowNode
            label="Flint"
            value="brave-teal-otter"
            status="imported · 38 files"
            active
            icon={<LogoMark className="size-4" />}
          />
          <Connector />
          <FlowNode
            label="GitHub"
            value="you/landing-page-v2"
            status="exported"
            icon={
              <FaGithub aria-hidden className="text-muted-foreground size-4" />
            }
          />
        </div>
        <ImportDialogShot />
      </div>
    </div>
  </Section>
);
