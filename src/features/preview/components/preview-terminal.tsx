"use client";

import { useEffect, useRef } from "react";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal, type ITheme } from "@xterm/xterm";

import "@xterm/xterm/css/xterm.css";

import type { TerminalLinks } from "../hooks/use-terminal-links";
import type { TerminalSource } from "../lib/output-log";
import { createColorResolver } from "../lib/terminal-colors";
import type { TerminalControls } from "./terminal-actions";
import { useTerminalTools } from "./terminal-tools";

const ANSI = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
  "bright-black",
  "bright-red",
  "bright-green",
  "bright-yellow",
  "bright-blue",
  "bright-magenta",
  "bright-cyan",
  "bright-white",
] as const;

const camel = (name: string) =>
  name.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());

/** The terminal palette of the active colour theme (`--ansi-*`, set per theme). */
export const themeFromTokens = (element: HTMLElement): ITheme => {
  const color = createColorResolver(element);
  const theme: ITheme = {
    background: color("--background"),
    foreground: color("--foreground"),
    cursor: color("--primary"),
    cursorAccent: color("--background"),
    selectionBackground: color("--primary", 0.3),
  };
  for (const name of ANSI) {
    (theme as Record<string, string | undefined>)[camel(name)] = color(
      `--ansi-${name}`,
    );
  }
  return theme;
};

/**
 * Re-reads the colour tokens and font when the theme or the code font
 * changes (both are written to <html>'s attributes).
 */
export const useTerminalTheme = (
  terminalRef: { current: Terminal | null },
  elementRef: { current: HTMLElement | null },
) => {
  useEffect(() => {
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const terminal = terminalRef.current;
        const element = elementRef.current;
        if (!terminal || !element) return;
        terminal.options.theme = themeFromTokens(element);
        const fontFamily = getComputedStyle(element).fontFamily;
        if (terminal.options.fontFamily !== fontFamily) {
          terminal.options.fontFamily = fontFamily;
        }
      });
    };
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-contrast", "style", "class"],
    });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [terminalRef, elementRef]);
};

/**
 * Keeps a terminal fitted to its element: on every size change (one fit per
 * frame), skipping sizes too small to hold a line (a panel still opening or
 * hidden), and again once web fonts have loaded and the cell width is known.
 */
export const fitToElement = (element: HTMLElement, fitAddon: FitAddon) => {
  let frame = 0;
  let disposed = false;
  const fit = () => {
    if (disposed) return;
    // Under ~10 columns is a layout in motion, not a real terminal size.
    if (element.clientWidth < 80 || element.clientHeight < 20) return;
    try {
      fitAddon.fit();
    } catch {
      // The terminal was disposed or isn't rendered yet.
    }
  };
  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(fit);
  };
  fit();
  const observer = new ResizeObserver(schedule);
  observer.observe(element);
  void document.fonts?.ready.then(schedule);
  return {
    observer,
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(frame);
    },
  };
};

/** Read-only output of main or a branch: install, dev server and agent commands. */
export const PreviewTerminal = ({
  source,
  links,
  onControls,
}: {
  source: TerminalSource;
  links?: TerminalLinks;
  /** Receives what a toolbar needs once mounted (null on unmount). */
  onControls?: (controls: TerminalControls | null) => void;
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const onControlsRef = useRef(onControls);
  useTerminalTheme(terminalRef, containerRef);
  const { attach, overlay, onKeyDownCapture } = useTerminalTools(links);

  useEffect(() => {
    onControlsRef.current = onControls;
  });

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    const terminal = new Terminal({
      // For the marks on what find found.
      allowProposedApi: true,
      convertEol: true,
      disableStdin: true,
      cursorBlink: false,
      fontSize: 12,
      lineHeight: 1.3,
      fontFamily: getComputedStyle(element).fontFamily,
      scrollback: 5000,
      theme: themeFromTokens(element),
    });
    const fitAddon = new FitAddon();
    terminal.loadAddon(fitAddon);
    terminal.open(element);
    terminalRef.current = terminal;
    const tools = attach(terminal, element);
    onControlsRef.current?.(tools.controls);

    const { observer: resizeObserver, dispose: stopFitting } = fitToElement(
      element,
      fitAddon,
    );

    const detach = source.attachTerminal({
      write: (data) => terminal.write(data),
      clear: () => {
        terminal.reset();
        // Find only looks again after a write.
        terminal.write("");
      },
    });

    return () => {
      detach();
      onControlsRef.current?.(null);
      tools.detach();
      resizeObserver.disconnect();
      stopFitting();
      terminal.dispose();
      terminalRef.current = null;
    };
  }, [source, attach]);

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col"
      onKeyDownCapture={onKeyDownCapture}
    >
      <div
        ref={containerRef}
        role="log"
        aria-label="Terminal output"
        className="bg-background isolate min-h-0 flex-1 px-3 py-2 font-mono [&_.xterm]:h-full [&_.xterm-viewport]:bg-transparent!"
      />
      {overlay}
    </div>
  );
};
