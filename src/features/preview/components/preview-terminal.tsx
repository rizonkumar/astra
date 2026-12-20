"use client";

import { useEffect, useRef } from "react";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal, type ITheme } from "@xterm/xterm";

import "@xterm/xterm/css/xterm.css";

import type { TerminalSource } from "../lib/preview-runtime";

/**
 * Resolves a CSS color token (any syntax, e.g. oklch) to `rgba()` by painting
 * it on a 1px canvas — xterm only understands hex/rgb colors.
 */
const createColorResolver = (element: HTMLElement) => {
  const styles = getComputedStyle(element);
  const context = document
    .createElement("canvas")
    .getContext("2d", { willReadFrequently: true });

  return (token: string, alpha = 1) => {
    const value = styles.getPropertyValue(token).trim();
    if (!context || !value) return undefined;
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = value;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  };
};

const themeFromTokens = (element: HTMLElement): ITheme => {
  const color = createColorResolver(element);
  return {
    background: color("--background"),
    foreground: color("--foreground"),
    cursor: color("--primary"),
    cursorAccent: color("--background"),
    selectionBackground: color("--primary", 0.3),
    black: color("--muted"),
    brightBlack: color("--muted-foreground"),
    red: color("--destructive"),
    brightRed: color("--destructive"),
    green: color("--success"),
    brightGreen: color("--success"),
    yellow: color("--warning"),
    brightYellow: color("--warning"),
    blue: color("--ai"),
    brightBlue: color("--ai"),
    cyan: color("--ai"),
    brightCyan: color("--ai"),
    magenta: color("--primary"),
    brightMagenta: color("--primary"),
    white: color("--foreground"),
    brightWhite: color("--foreground"),
  };
};

export const PreviewTerminal = ({ source }: { source: TerminalSource }) => {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    const terminal = new Terminal({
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

    const fit = () => {
      if (element.clientWidth > 0 && element.clientHeight > 0) fitAddon.fit();
    };
    fit();
    const resizeObserver = new ResizeObserver(fit);
    resizeObserver.observe(element);

    const detach = source.attachTerminal({
      write: (data) => terminal.write(data),
      clear: () => terminal.reset(),
    });

    return () => {
      detach();
      resizeObserver.disconnect();
      terminal.dispose();
    };
  }, [source]);

  return (
    <div
      ref={containerRef}
      role="log"
      aria-label="Terminal output"
      className="bg-background min-h-0 flex-1 px-3 py-2 font-mono [&_.xterm]:h-full [&_.xterm-viewport]:bg-transparent!"
    />
  );
};
