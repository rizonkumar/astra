import type { ThemeDefinition } from "@/lib/themes";

/**
 * A small live picture of a theme, drawn from its own tokens (not the app's):
 * a sidebar strip with a quiet active row, and a few code lines in its
 * syntax colours.
 */
export const ThemePreview = ({ theme }: { theme: ThemeDefinition }) => {
  const { ui, syntax } = theme;
  return (
    <div
      aria-hidden
      className="flex aspect-[16/9] w-full overflow-hidden font-mono text-[9px] leading-[14px]"
      style={{ backgroundColor: ui.background, color: ui.foreground }}
    >
      <div
        className="flex w-[26%] shrink-0 flex-col gap-1 px-1.5 py-2"
        style={{ backgroundColor: ui.sidebar }}
      >
        <span
          className="h-1 w-3/4 rounded-full"
          style={{ backgroundColor: ui.mutedForeground, opacity: 0.6 }}
        />
        <span
          className="flex h-2.5 items-center rounded-[3px] px-1"
          style={{ backgroundColor: ui.muted }}
        >
          <span
            className="h-1 w-full rounded-full"
            style={{ backgroundColor: ui.foreground }}
          />
        </span>
        <span
          className="h-1 w-2/3 rounded-full"
          style={{ backgroundColor: ui.mutedForeground, opacity: 0.6 }}
        />
        <span
          className="h-1 w-1/2 rounded-full"
          style={{ backgroundColor: ui.mutedForeground, opacity: 0.6 }}
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-center px-2 whitespace-pre">
        <span className="truncate">
          <span style={{ color: syntax.keyword }}>const</span>{" "}
          <span style={{ color: syntax.variable }}>spark</span>{" "}
          <span style={{ color: syntax.operator }}>=</span>{" "}
          <span style={{ color: syntax.string }}>&quot;flint&quot;</span>
        </span>
        <span className="truncate">
          <span style={{ color: syntax.function }}>strike</span>
          <span style={{ color: syntax.punctuation }}>(</span>
          <span style={{ color: syntax.number }}>42</span>
          <span style={{ color: syntax.punctuation }}>,</span>{" "}
          <span style={{ color: syntax.type }}>Edge</span>
          <span style={{ color: syntax.punctuation }}>)</span>
        </span>
        <span className="truncate" style={{ color: syntax.comment }}>
          {"// ship the rest"}
        </span>
        <span className="mt-1 flex gap-1">
          <span
            className="h-1.5 w-5 rounded-full"
            style={{ backgroundColor: ui.primary }}
          />
          <span
            className="h-1.5 w-3 rounded-full"
            style={{ backgroundColor: ui.ai }}
          />
        </span>
      </div>
    </div>
  );
};
