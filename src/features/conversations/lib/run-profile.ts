/**
 * How a run is set up for its model and message: small local models get a
 * short prompt and a few core tools, and a message that is plain
 * conversation ("how are you?") is answered without tools by every model.
 * Pure, so the agent loop and the tests share it.
 */

/** Local models under this many parameters get the small-model setup. */
export const SMALL_MODEL_PARAMETERS = 8e9;

/** True for a local (Ollama) model. */
export const isLocalModelRef = (modelRef: string) =>
  modelRef.startsWith("ollama:");

/** True for a local (Ollama) model known to be under 8B parameters. */
export const isSmallModel = (modelRef: string, parameterCount?: number) =>
  isLocalModelRef(modelRef) &&
  parameterCount !== undefined &&
  parameterCount > 0 &&
  parameterCount < SMALL_MODEL_PARAMETERS;

/** Words that mean the user wants something done with the project. */
const CODE_INTENT =
  /\b(?:code|file|files|folder|dir|directory|project|repo|app|page|component|function|class|method|variable|type|bug|error|errors|fix|add|create|make|build|implement|write|change|update|edit|rename|move|delete|remove|refactor|explain|describe|show|list|read|open|find|search|where|run|test|tests|install|deploy|style|css|html|readme|footer|header|button|api|route|import|export|todo|plan|remember|always|never|use|setup|set up|config|lint|typo|feature|hook|state|props?)\b/i;

/** A path, a file name with an extension, code or a URL. */
const CODE_SHAPE = /[/\\`{}()<>=;]|\.\w{1,5}\b|https?:/;

/** Greetings, thanks, small talk and questions about the assistant itself. */
const SMALL_TALK =
  /\b(?:hi|hey|hello|yo|hiya|howdy|sup|thanks|thank you|thx|ty|cheers|good (?:morning|afternoon|evening|night)|bye|goodbye|see you|how are you(?: doing| today)*|how(?:'s| is) it going|how do you do|what's up|whats up|who are you|what are you|what can you do|are you there|lol|haha)\b/gi;

/** Words that add nothing to small talk ("thank you so much", "hi there"). */
const FILLER =
  /\b(?:there|flint|again|so|very|much|a|lot|for|that|this|the|your|help|and|you|today|all|everyone|later|soon|tomorrow|really|man|buddy|mate|friend|please|to|me|just|well|then|now)\b/gi;

/** Words that only acknowledge, when they are the whole message. */
const ACKNOWLEDGEMENT =
  /^(?:ok|okay|cool|nice|great|awesome|perfect|good|wow|lol|haha|thanks|thank you|thx|ty|cheers)(?: (?:job|work|one|thanks|thank you|a lot|so much))?[\s!.]*$/i;

/**
 * "chat" for a message that is plain conversation (greetings, thanks, small
 * talk) with no sign of wanting work done; "task" for everything else.
 * Attached files or images always mean a task. Short replies like "yes" or
 * "go ahead" are tasks: they usually answer the agent's question, and so does
 * "ok" when the last reply asked one (`afterQuestion`).
 */
export const classifyMessage = (
  text: string,
  {
    hasContext = false,
    afterQuestion = false,
  }: { hasContext?: boolean; afterQuestion?: boolean } = {},
): "chat" | "task" => {
  const message = text.trim();
  if (hasContext || !message) return "task";
  if (ACKNOWLEDGEMENT.test(message)) return afterQuestion ? "task" : "chat";
  if (CODE_SHAPE.test(message) || CODE_INTENT.test(message)) return "task";
  // Small talk and nothing else: "hey the login is broken" is work.
  const rest = message.replace(SMALL_TALK, "");
  return rest !== message && !/\w/.test(rest.replace(FILLER, ""))
    ? "chat"
    : "task";
};

/** Whether a reply left the user something to answer: a question or a plan. */
export const asksUser = (
  reply: { content: string; proposal?: unknown } | undefined,
) =>
  Boolean(reply?.proposal) ||
  /\?["'”)*_`]*\s*$/.test(
    reply?.content.trim().split("\n").at(-1)?.trim() ?? "",
  );

/** The user asked to save a rule ("remember…", "from now on…", "always…", "never…"). */
export const wantsRules = (text: string) =>
  /\b(?:remember|from now on|always|never|rule|rules)\b/i.test(text);

/** The user asked for a plan or checklist. */
export const wantsPlan = (text: string) =>
  /\b(?:plan|checklist|steps|step by step)\b/i.test(text);

/** The user asked to look something up on the web. */
export const wantsWeb = (text: string) =>
  /\b(?:web|online|internet|google)\b/i.test(text);

/** The user asked about the project's database. */
export const wantsDatabase = (text: string) =>
  /\b(?:database|db|sql|postgres|supabase|neon|tables?|rows?|schema|migrations?)\b/i.test(
    text,
  );

/** The message asks for a change to files, not just an answer. */
export const wantsChange = (text: string) =>
  /\b(?:add|create|make|build|implement|write|change|update|edit|fix|rename|move|delete|remove|refactor|replace|insert|convert|set up|setup|install|generate)\b/i.test(
    text,
  );

/** Tools a small model gets in Agent mode: the core file tools. */
const SMALL_CORE_TOOLS = [
  "listFiles",
  "readFiles",
  "searchFiles",
  "searchByMeaning",
  "createFiles",
  "updateFile",
];

/**
 * The subset of `toolNames` a small model gets: the core file tools, plus
 * a tool the request clearly calls for (rules, plan, web, delete, rename) and
 * whatever the mode itself is about (proposePlan in Plan mode).
 */
export const pickSmallModelTools = (toolNames: string[], text: string) => {
  const extra = new Set<string>(["proposePlan"]);
  if (wantsRules(text)) extra.add("updateRules");
  if (wantsPlan(text)) extra.add("updatePlan");
  if (wantsWeb(text)) extra.add("searchWeb").add("scrapeUrls");
  if (wantsDatabase(text)) {
    extra.add("describeDatabase").add("queryDatabase").add("changeDatabase");
  }
  if (/\b(?:dependenc(?:y|ies)|packages?|npm)\b/i.test(text)) {
    extra.add("npmVersions");
  }
  if (/\b(?:delete|remove)\b/i.test(text)) extra.add("deleteFiles");
  if (/\b(?:rename|move)\b/i.test(text)) extra.add("renameFile");
  if (/\bfolder\b/i.test(text)) extra.add("createFolder");
  return toolNames.filter(
    (name) => SMALL_CORE_TOOLS.includes(name) || extra.has(name),
  );
};

/** "llama3.2 is a small model; for code changes try a larger model." */
export const smallModelNotice = (name: string) =>
  `${name} is a small model; for code changes try a larger model.`;

/**
 * A title made from the message itself, for small talk ("How are you
 * doing"): asked to title it, small models answer it instead ("I Am Doing
 * Well"), so two such threads end up with the same, wrong title.
 */
/** Words kept when a title is made from the message itself. */
const TITLE_WORDS = 6;

export const titleFromMessage = (message: string) => {
  const words = message
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .slice(0, TITLE_WORDS);
  const text = words.join(" ").replace(/[\s?!.,;:]+$/, "");
  return text ? text[0].toUpperCase() + text.slice(1) : "";
};

/** A stuck model: one short chunk repeated this often, over this many characters. */
const LOOP_MIN_REPEATS = 8;
const LOOP_MIN_CHARS = 240;
const LOOP_MAX_UNIT = 32;
/** Only the end of the streamed text is searched for a loop. */
const LOOP_WINDOW_CHARS = 2_000;

/**
 * Where a degenerate loop starts in streamed text (the same 1–32 characters
 * repeated at least 8 times over 240+ characters at the end, e.g. "```\n```\n
 * …"), or -1. Real text, even a long Markdown table rule, doesn't do that.
 */
export const findRepetitionLoop = (text: string) => {
  const tail = text.slice(-LOOP_WINDOW_CHARS);
  for (let size = 1; size <= LOOP_MAX_UNIT; size++) {
    if (tail.length < LOOP_MIN_CHARS) break;
    const unit = tail.slice(-size);
    if (!unit.trim()) continue;
    let count = 1;
    let end = tail.length - size;
    while (end >= size && tail.slice(end - size, end) === unit) {
      count += 1;
      end -= size;
    }
    if (count >= LOOP_MIN_REPEATS && count * size >= LOOP_MIN_CHARS) {
      return text.length - tail.length + end;
    }
  }
  return -1;
};
