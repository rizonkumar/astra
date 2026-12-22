/** Keep the replay buffer bounded; long dev sessions can print a lot. */
const MAX_OUTPUT_LENGTH = 200_000;

export interface TerminalSink {
  write: (data: string) => void;
  clear: () => void;
}

export interface TerminalSource {
  attachTerminal: (sink: TerminalSink) => () => void;
  clearOutput: () => void;
}

/** What processes printed, replayed to every terminal that attaches. */
export class OutputLog implements TerminalSource {
  private readonly sinks = new Set<TerminalSink>();
  text = "";

  write = (data: string) => {
    this.text = (this.text + data).slice(-MAX_OUTPUT_LENGTH);
    this.sinks.forEach((sink) => sink.write(data));
  };

  attachTerminal = (sink: TerminalSink) => {
    if (this.text) sink.write(this.text);
    this.sinks.add(sink);
    return () => {
      this.sinks.delete(sink);
    };
  };

  clearOutput = () => {
    this.text = "";
    this.sinks.forEach((sink) => sink.clear());
  };
}
