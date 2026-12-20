"use client";

import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import type { WebContainerProcess } from "@webcontainer/api";
import { useEffect, useRef } from "react";

import "@xterm/xterm/css/xterm.css";

import { getWebContainer } from "../lib/webcontainer";
import { themeFromTokens, useTerminalTheme } from "./preview-terminal";

export interface ShellControls {
  clear: () => void;
  kill: () => void;
  focus: () => void;
}

interface ShellTerminalProps {
  /** Receives the session's controls once mounted (null on unmount). */
  onControls: (controls: ShellControls | null) => void;
  onExit?: (code: number) => void;
}

const dim = (text: string) => `\u001b[2m${text}\u001b[22m`;

/**
 * An interactive `jsh` shell in the project's WebContainer. The caller makes
 * sure the shared runtime is booting before this mounts, so the container it
 * attaches to already has the project's files.
 */
export const ShellTerminal = ({ onControls, onExit }: ShellTerminalProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const onExitRef = useRef(onExit);
  const onControlsRef = useRef(onControls);
  useTerminalTheme(terminalRef, containerRef);

  useEffect(() => {
    onExitRef.current = onExit;
    onControlsRef.current = onControls;
  });

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    const terminal = new Terminal({
      cursorBlink: true,
      fontSize: 12,
      lineHeight: 1.3,
      fontFamily: getComputedStyle(element).fontFamily,
      scrollback: 5000,
      theme: themeFromTokens(element),
    });
    terminalRef.current = terminal;
    const fitAddon = new FitAddon();
    terminal.loadAddon(fitAddon);
    terminal.open(element);

    let disposed = false;
    let process: WebContainerProcess | null = null;
    let writer: WritableStreamDefaultWriter<string> | null = null;

    const fit = () => {
      if (element.clientWidth === 0 || element.clientHeight === 0) return;
      fitAddon.fit();
      process?.resize({ cols: terminal.cols, rows: terminal.rows });
    };
    fit();
    const resizeObserver = new ResizeObserver(fit);
    resizeObserver.observe(element);

    terminal.write(dim("Starting shell…"));
    void getWebContainer()
      .then(async (container) => {
        if (disposed) return;
        const shell = await container.spawn("jsh", {
          terminal: { cols: terminal.cols, rows: terminal.rows },
        });
        if (disposed) {
          shell.kill();
          return;
        }
        process = shell;
        terminal.write("\r\u001b[2K");
        void shell.output
          .pipeTo(new WritableStream({ write: (data) => terminal.write(data) }))
          .catch(() => undefined);
        writer = shell.input.getWriter();
        void shell.exit.then((code) => {
          if (disposed) return;
          process = null;
          writer = null;
          terminal.write(
            `\r\n${dim(`[process exited with code ${code}]`)}\r\n`,
          );
          onExitRef.current?.(code);
        });
      })
      .catch((error: unknown) => {
        if (disposed) return;
        const message = error instanceof Error ? error.message : String(error);
        terminal.write(
          `\r\n\u001b[31mCouldn't start a shell: ${message}\u001b[39m\r\n`,
        );
      });

    const input = terminal.onData((data) => {
      void writer?.write(data).catch(() => undefined);
    });

    onControlsRef.current({
      clear: () => terminal.clear(),
      kill: () => process?.kill(),
      focus: () => terminal.focus(),
    });

    return () => {
      disposed = true;
      onControlsRef.current(null);
      input.dispose();
      resizeObserver.disconnect();
      process?.kill();
      terminal.dispose();
      terminalRef.current = null;
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-label="Terminal"
      className="bg-background size-full min-h-0 px-3 py-2 font-mono [&_.xterm]:h-full [&_.xterm-viewport]:bg-transparent!"
    />
  );
};
