"use client";

import { SearchAddon, type ISearchOptions } from "@xterm/addon-search";
import type { ILink, Terminal } from "@xterm/xterm";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

import { FindBar } from "@/components/find-bar";
import { isApplePlatform } from "@/features/keybindings/core";
import { matchesCommand } from "@/features/keybindings/use-shortcuts";
import { cn } from "@/lib/utils";

import type { TerminalLinks } from "../hooks/use-terminal-links";
import { readAll, readWrappedLine } from "../lib/terminal-buffer";
import { matchColors } from "../lib/terminal-colors";
import type { FoundLink } from "../lib/terminal-links";
import type { TerminalControls } from "./terminal-actions";

interface Tools {
  terminal: Terminal;
  element: HTMLElement;
  search: SearchAddon;
}

interface Hint {
  text: string;
  /** Where the pointer is, from the terminal's corner. */
  x: number;
  y: number;
  /** The terminal's size, to keep the hint inside. */
  width: number;
}

/** After typing stops. */
const TYPING_MS = 100;
/** The search addon stops counting here. */
const MAX_COUNT = 1000;

/** Makes the addresses and files the terminal prints open on ⌘/Ctrl-click. */
const addLinks = (
  { terminal, element }: Tools,
  getLinks: () => TerminalLinks | undefined,
  showHint: (hint: Hint | null) => void,
) => {
  const apple = isApplePlatform();
  // The mouse events a tap makes come after its pointer event.
  let byMouse = true;
  const onPointer = (event: PointerEvent) => {
    byMouse = event.pointerType === "mouse";
  };
  element.addEventListener("pointerdown", onPointer, { capture: true });
  element.addEventListener("pointermove", onPointer, { capture: true });

  const isAsked = (event: MouseEvent) =>
    event.button === 0 && (!byMouse || (apple ? event.metaKey : event.ctrlKey));

  const hover = (event: MouseEvent, link: FoundLink) => {
    const links = getLinks();
    if (!byMouse || !links) return;
    const box = element.getBoundingClientRect();
    showHint({
      text: `${apple ? "⌘-click" : "Ctrl-click"} to open ${links.describe(link)}`,
      x: event.clientX - box.left,
      y: event.clientY - box.top,
      width: box.width,
    });
  };
  const leave = () => showHint(null);

  const provider = terminal.registerLinkProvider({
    provideLinks: (line, callback) => {
      const { text, cells } = readWrappedLine(
        terminal.buffer.active,
        line - 1,
        terminal.cols,
      );
      const found = getLinks()?.find(text) ?? [];
      callback(
        found.flatMap((link): ILink[] => {
          const first = cells[link.start];
          const last = cells[link.end - 1];
          if (!first || !last) return [];
          return [
            {
              text: text.slice(link.start, link.end),
              range: {
                start: { x: first.column + 1, y: first.row + 1 },
                end: { x: last.column + last.width, y: last.row + 1 },
              },
              activate: (event) => {
                if (isAsked(event)) getLinks()?.open(link);
              },
              hover: (event) => hover(event, link),
              leave,
            },
          ];
        }),
      );
    },
  });

  // Links a program marks itself (OSC 8). Their text can say anything, so the
  // hint shows where they really go. Without this, xterm asks and opens them.
  const marked = (url: string): FoundLink | null =>
    getLinks()?.canOpen(url)
      ? { kind: "url", url, start: 0, end: url.length }
      : null;
  terminal.options.linkHandler = {
    activate: (event, url) => {
      const link = marked(url);
      if (link && isAsked(event)) getLinks()?.open(link);
    },
    hover: (event, url) => {
      const link = marked(url);
      if (link) hover(event, link);
    },
    leave,
  };

  return () => {
    provider.dispose();
    element.removeEventListener("pointerdown", onPointer, { capture: true });
    element.removeEventListener("pointermove", onPointer, { capture: true });
    leave();
  };
};

const NOTHING = { query: "", count: 0, current: -1 };

const describeResult = (query: string, result: typeof NOTHING) => {
  if (!query || result.query !== query) return "";
  if (result.count === 0) return "No matches";
  const total = `${result.count}${result.count >= MAX_COUNT ? "+" : ""}`;
  return result.current < 0 ? total : `${result.current + 1} of ${total}`;
};

const TerminalFind = ({
  tools: { terminal, element, search },
  asked,
  onClose,
}: {
  tools: Tools;
  asked: number;
  onClose: () => void;
}) => {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState(NOTHING);
  /** What the terminal shows the matches of. */
  const searched = useRef("");

  useEffect(() => {
    const results = search.onDidChangeResults(({ resultIndex, resultCount }) =>
      setResult({
        query: searched.current,
        count: resultCount,
        current: resultIndex,
      }),
    );
    return () => {
      results.dispose();
      searched.current = "";
      try {
        search.clearDecorations();
      } catch {
        // The terminal went away first.
      }
    };
  }, [search]);

  const go = useCallback(
    (text: string, direction: 1 | -1) => {
      const colors = matchColors(element);
      const options: ISearchOptions = {
        decorations: {
          matchBackground: colors.match,
          matchOverviewRuler: colors.match,
          activeMatchBackground: colors.current,
          activeMatchColorOverviewRuler: colors.current,
        },
      };
      if (searched.current !== text) {
        // A new search starts with what was printed last.
        searched.current = text;
        terminal.clearSelection();
        search.clearDecorations();
        if (text) search.findPrevious(text, options);
        else setResult(NOTHING);
      } else if (direction === 1) search.findNext(text, options);
      else search.findPrevious(text, options);
    },
    [terminal, element, search],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (searched.current !== query) go(query, -1);
    }, TYPING_MS);
    return () => window.clearTimeout(timer);
  }, [query, go]);

  return (
    <FindBar
      label="Find in terminal"
      query={query}
      onQueryChange={setQuery}
      asked={asked}
      count={result.query === query ? result.count : 0}
      text={{ count: describeResult(query, result), note: null }}
      onStep={(direction) => {
        if (query) go(query, direction);
      }}
      onClose={() => {
        onClose();
        terminal.focus();
      }}
    />
  );
};

/**
 * Find, links and copying for a terminal. `attach` it once the terminal is
 * open, put `overlay` over it in a `relative` element, and give that element
 * `onKeyDownCapture`, which hears the find key before the terminal does.
 */
export const useTerminalTools = (links: TerminalLinks | undefined) => {
  const linksRef = useRef(links);
  useEffect(() => {
    linksRef.current = links;
  });
  const [tools, setTools] = useState<Tools | null>(null);
  /** How often find was asked for since it was closed. */
  const [asked, setAsked] = useState(0);
  const [hint, setHint] = useState<Hint | null>(null);

  const find = useCallback(() => setAsked((count) => count + 1), []);

  const attach = useCallback(
    (terminal: Terminal, element: HTMLElement) => {
      const search = new SearchAddon({ highlightLimit: MAX_COUNT });
      terminal.loadAddon(search);
      const attached = { terminal, element, search };
      const removeLinks = addLinks(attached, () => linksRef.current, setHint);
      setTools(attached);
      const controls: TerminalControls = {
        find,
        text: () => readAll(terminal.buffer.active),
      };
      return {
        controls,
        detach: () => {
          removeLinks();
          setTools(null);
        },
      };
    },
    [find],
  );

  const onKeyDownCapture = (event: KeyboardEvent) => {
    if (!matchesCommand(event.nativeEvent, "terminal.find")) return;
    event.preventDefault();
    event.stopPropagation();
    find();
  };

  // Above the pointer, or below it on the first lines.
  const above = hint !== null && hint.y > 36;
  const overlay = (
    <>
      {hint && (
        <div
          aria-hidden
          style={{
            top: hint.y,
            left: Math.max(4, Math.min(hint.x, hint.width - 260)),
          }}
          className={cn(
            "bg-popover text-popover-foreground shadow-overlay pointer-events-none absolute z-20 max-w-64 truncate rounded-sm border px-2 py-1 font-sans text-xs",
            above ? "-translate-y-[calc(100%+8px)]" : "translate-y-5",
          )}
        >
          {hint.text}
        </div>
      )}
      {asked > 0 && tools && (
        <TerminalFind tools={tools} asked={asked} onClose={() => setAsked(0)} />
      )}
    </>
  );

  return { attach, overlay, onKeyDownCapture };
};
