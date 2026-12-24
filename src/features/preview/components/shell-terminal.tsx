"use client";

import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import type { WebContainerProcess } from "@webcontainer/api";
import { useEffect, useRef } from "react";

import "@xterm/xterm/css/xterm.css";

import type { TerminalLinks } from "../hooks/use-terminal-links";
import { getWebContainer } from "../lib/webcontainer";
import {
  fitToElement,
  themeFromTokens,
  useTerminalTheme,
} from "./preview-terminal";
import type { TerminalControls } from "./terminal-actions";
import { useTerminalTools } from "./terminal-tools";

export interface ShellControls extends TerminalControls {
  clear: () => void;
  kill: () => void;
  focus: () => void;
}

interface ShellTerminalProps {
  /** Receives the session's controls once mounted (null on unmount). */
  onControls: (controls: ShellControls | null) => void;
  onExit?: (code: number) => void;
  /** The project's environment variables, read when the shell starts. */
  getEnv: () => Record<string, string>;
  links?: TerminalLinks;
}

const dim = (text: string) => `\u001b[2m${text}\u001b[22m`;

/**
 * An interactive `jsh` shell in the project's WebContainer. The caller makes
 * sure the shared runtime is booting before this mounts, so the container it
 * attaches to already has the project's files.
 */
export const ShellTerminal = ({
  onControls,
  onExit,
  getEnv,
  links,
}: ShellTerminalProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const onExitRef = useRef(onExit);
  const onControlsRef = useRef(onControls);
  const getEnvRef = useRef(getEnv);
  useTerminalTheme(terminalRef, containerRef);
  const { attach, overlay, onKeyDownCapture } = useTerminalTools(links);

  useEffect(() => {
    onExitRef.current = onExit;
    onControlsRef.current = onControls;
    getEnvRef.current = getEnv;
  });

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    const terminal = new Terminal({
      // For the marks on what find found.
      allowProposedApi: true,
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
    const tools = attach(terminal, element);

    let disposed = false;
    let process: WebContainerProcess | null = null;
    let writer: WritableStreamDefaultWriter<string> | null = null;
    // Frees the input stream's lock so the stream isn't left held.
    const releaseWriter = () => {
      try {
        writer?.releaseLock();
      } catch {
        // Already released, or a write is still pending.
      }
    };

    // Refit whenever the panel takes its real size (it can mount while still
    // opening, a few pixels wide), and once the code font has loaded.
    const { observer: resizeObserver, dispose: stopFitting } = fitToElement(
      element,
      fitAddon,
    );
    // The shell wraps its own output at the size it was last told, so it
    // hears every change, including ones made while it was starting.
    const resize = terminal.onResize(({ cols, rows }) =>
      process?.resize({ cols, rows }),
    );

    terminal.write(dim("Starting shell…"));
    void getWebContainer()
      .then(async (container) => {
        if (disposed) return;
        const shell = await container.spawn("jsh", {
          terminal: { cols: terminal.cols, rows: terminal.rows },
          env: getEnvRef.current(),
        });
        if (disposed) {
          shell.kill();
          return;
        }
        process = shell;
        // The panel may have reached its size after the spawn began.
        shell.resize({ cols: terminal.cols, rows: terminal.rows });
        terminal.write("\r\u001b[2K");
        void shell.output
          .pipeTo(
            new WritableStream({
              write: (data) => {
                if (!disposed) terminal.write(data);
              },
            }),
          )
          .catch(() => undefined);
        writer = shell.input.getWriter();
        void shell.exit.then((code) => {
          if (disposed) return;
          process = null;
          releaseWriter();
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
      ...tools.controls,
      clear: () => {
        terminal.clear();
        // Find only looks again after a write.
        terminal.write("");
      },
      kill: () => process?.kill(),
      focus: () => terminal.focus(),
    });

    return () => {
      disposed = true;
      onControlsRef.current(null);
      input.dispose();
      resize.dispose();
      resizeObserver.disconnect();
      stopFitting();
      process?.kill();
      releaseWriter();
      writer = null;
      tools.detach();
      terminal.dispose();
      terminalRef.current = null;
    };
  }, [attach]);

  return (
    <div className="relative size-full" onKeyDownCapture={onKeyDownCapture}>
      <div
        ref={containerRef}
        role="group"
        aria-label="Terminal"
        className="bg-background isolate size-full min-h-0 px-3 py-2 font-mono [&_.xterm]:h-full [&_.xterm-viewport]:bg-transparent!"
      />
      {overlay}
    </div>
  );
};
