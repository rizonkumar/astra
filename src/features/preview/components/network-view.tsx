"use client";

import {
  ArrowLeftIcon,
  CheckIcon,
  CopyIcon,
  EraserIcon,
  FilterXIcon,
  NetworkIcon,
  SquareTerminalIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react";
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import { resolveLanguage } from "@/components/ai-elements/code/fence";
import { useHighlight } from "@/components/ai-elements/code/use-highlight";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { askAgentToFix } from "@/features/editor/lib/agent-bridge";
import { useAiFeatures } from "@/features/editor/store/use-editor-preferences";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { useCopy } from "@/hooks/use-copy";
import { formatBytes, plural } from "@/lib/format";
import { handleTablistKeyDown } from "@/lib/tablist";
import { cn } from "@/lib/utils";

import {
  bodyNote,
  describeRequest,
  filterRequests,
  formatDuration,
  readableText,
  shortUrl,
  statusLabel,
  toCurl,
  typeLabel,
} from "../lib/network-text";
import type { NetworkBody } from "../lib/page-data";
import {
  isFailedRequest,
  useNetworkStore,
  type NetworkRequest,
} from "../store/use-network-store";
import { FilterField } from "./filter-field";

const copyFailed = () => toast.error("Couldn't copy. Try again.");

export const NetworkActions = () => {
  const empty = useNetworkStore((store) => store.requests.length === 0);
  return (
    <IconButton
      label="Clear requests"
      className="size-6"
      disabled={empty}
      onClick={() => useNetworkStore.getState().clear()}
    >
      <EraserIcon className="size-3.5 stroke-[1.5]" />
    </IconButton>
  );
};

/** Method, address, status, type, size and time; the narrow panel drops two. */
const COLUMNS =
  "grid grid-cols-[3.25rem_minmax(0,1fr)_3.75rem_4.25rem] items-center gap-2 px-3 @xl/requests:grid-cols-[3.75rem_minmax(0,1fr)_4.5rem_3.75rem_4.25rem_4.5rem]";
const WIDE_ONLY = "@max-xl/requests:hidden";

const RequestRow = ({
  request,
  appOrigin,
  selected,
  focusable,
  onSelect,
}: {
  request: NetworkRequest;
  appOrigin: string | null;
  selected: boolean;
  /** The list is one Tab stop; the arrow keys go through it. */
  focusable: boolean;
  onSelect: () => void;
}) => {
  const failed = isFailedRequest(request);
  const { state, status, size, durationMs } = request;
  return (
    <li>
      <button
        type="button"
        data-request={request.id}
        aria-current={selected || undefined}
        tabIndex={focusable ? 0 : -1}
        title={request.url}
        onClick={onSelect}
        className={cn(
          COLUMNS,
          "focus-visible:outline-ring h-7 w-full text-left font-mono text-xs outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-10",
          selected ? "bg-muted" : "hover:bg-muted/60",
        )}
      >
        <span className="text-muted-foreground truncate">{request.method}</span>
        <span className="truncate">{shortUrl(request.url, appOrigin)}</span>
        <span
          className={cn(
            "truncate tabular-nums",
            failed ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {state === "pending" ? (
            <Spinner aria-label="Waiting for an answer" className="size-3" />
          ) : state === "failed" || state === "aborted" || !status ? (
            statusLabel(request)
          ) : (
            status
          )}
        </span>
        <span className={cn("text-muted-foreground truncate", WIDE_ONLY)}>
          {typeLabel(request) ?? "–"}
        </span>
        <span
          className={cn(
            "text-muted-foreground truncate text-right tabular-nums",
            WIDE_ONLY,
          )}
        >
          {size === null ? "–" : formatBytes(size)}
        </span>
        <span className="text-muted-foreground truncate text-right tabular-nums">
          {durationMs === null ? "…" : formatDuration(durationMs)}
        </span>
      </button>
    </li>
  );
};

const JSON_LANGUAGE = resolveLanguage("json");
/** Longer text shows without colours, which take a while to work out. */
const MAX_COLOURED_CHARS = 30_000;

const BodyText = ({ text, isJson }: { text: string; isJson: boolean }) => {
  const coloured = isJson && text.length <= MAX_COLOURED_CHARS;
  const lines = useHighlight(
    coloured ? text : "",
    coloured ? JSON_LANGUAGE : null,
  );
  return (
    <pre className="font-mono text-xs leading-[18px] break-words whitespace-pre-wrap">
      {coloured
        ? lines.map((tokens, line) => (
            <span key={line}>
              {tokens.map(([part, className], index) => (
                <span key={index} className={className ?? undefined}>
                  {part}
                </span>
              ))}
              {"\n"}
            </span>
          ))
        : text}
    </pre>
  );
};

const Pairs = ({ pairs }: { pairs: [string, ReactNode][] }) => (
  <dl className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-4 gap-y-1 font-mono text-xs leading-[18px] @max-md/details:grid-cols-1 @max-md/details:gap-y-0">
    {pairs.map(([name, value], index) => (
      <div key={index} className="contents">
        <dt className="text-muted-foreground break-words">{name}</dt>
        <dd className="min-w-0 break-words whitespace-pre-wrap @max-md/details:mb-1.5">
          {value}
        </dd>
      </div>
    ))}
  </dl>
);

const BodyView = ({
  body,
  of,
}: {
  body: NetworkBody;
  of: "request" | "response";
}) => {
  const readable = useMemo(
    () => (body.kind === "text" ? readableText(body.text) : null),
    [body],
  );
  const note = bodyNote(body, of);
  if (note) {
    return (
      <p className="text-muted-foreground text-[13px] leading-5">
        {note}
        {body.kind === "binary" &&
          body.size !== null &&
          ` ${formatBytes(body.size)}.`}
      </p>
    );
  }
  if (body.kind === "form") {
    return (
      <Pairs
        pairs={body.fields.map(({ name, value, file }) => [
          name,
          file ? `File: ${value}` : value,
        ])}
      />
    );
  }
  return (
    <>
      {readable && <BodyText {...readable} />}
      {body.kind === "text" && body.truncated && (
        <p className="text-muted-foreground mt-2 text-[12px]">
          Only the start is kept. The app got all of it.
        </p>
      )}
    </>
  );
};

const HeaderSection = ({
  title,
  headers,
  empty,
}: {
  title: string;
  headers: [string, string][];
  empty: string;
}) => (
  <section aria-label={title} className="flex flex-col gap-1.5">
    <h4 className="label-micro">{title}</h4>
    {headers.length > 0 ? (
      <Pairs pairs={headers} />
    ) : (
      <p className="text-muted-foreground text-[13px]">{empty}</p>
    )}
  </section>
);

type DetailTab = "response" | "request" | "headers";
const DETAIL_TABS: { id: DetailTab; label: string }[] = [
  { id: "response", label: "Response" },
  { id: "request", label: "Request" },
  { id: "headers", label: "Headers" },
];

const CopyButton = ({
  label,
  text,
  icon,
  note,
  disabled,
}: {
  label: string;
  text: () => string;
  icon: ReactNode;
  /** What the copy isn't, said once it is made. */
  note?: string;
  disabled?: boolean;
}) => {
  const { copied, copy } = useCopy({ onError: copyFailed });
  return (
    <IconButton
      label={copied ? "Copied" : label}
      className="size-6"
      disabled={disabled}
      onClick={() => {
        void copy(text());
        if (note) toast(note, { id: "network-copy" });
      }}
    >
      {copied ? <CheckIcon className="size-3.5" /> : icon}
    </IconButton>
  );
};

const RequestDetail = ({
  request,
  appOrigin,
  tab,
  onTab,
  onClose,
}: {
  request: NetworkRequest;
  appOrigin: string | null;
  tab: DetailTab;
  onTab: (tab: DetailTab) => void;
  onClose: () => void;
}) => {
  const aiFeatures = useAiFeatures();
  const { requestBody, responseBody } = request;
  const failed = isFailedRequest(request);
  const facts = [
    statusLabel(request),
    typeLabel(request),
    request.size === null ? null : formatBytes(request.size),
    request.durationMs === null ? null : formatDuration(request.durationMs),
  ].filter(Boolean);
  const isCut = requestBody.kind === "text" && requestBody.truncated;
  const hasMissing =
    requestBody.kind !== "none" && bodyNote(requestBody, "request");
  return (
    <section
      aria-label={`${request.method} ${shortUrl(request.url, appOrigin)}`}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      className="@container/details flex min-h-0 min-w-0 flex-1 flex-col @2xl/panel:border-l"
    >
      <header className="flex h-8 shrink-0 items-center gap-0.5 border-b px-1 pointer-coarse:h-11">
        <Button
          variant="ghost"
          size="icon-xs"
          title="Back to the list"
          aria-label="Back to the list"
          data-back=""
          className="@2xl/panel:hidden"
          onClick={onClose}
        >
          <ArrowLeftIcon />
        </Button>
        <div
          role="tablist"
          aria-label="Parts of the request"
          onKeyDown={handleTablistKeyDown}
          className="flex min-w-0 flex-1 gap-0.5 overflow-x-auto [scrollbar-width:none]"
        >
          {DETAIL_TABS.map(({ id, label }) => (
            <button
              key={id}
              id={`network-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={tab === id}
              aria-controls="network-detail"
              tabIndex={tab === id ? 0 : -1}
              onClick={() => onTab(id)}
              className={cn(
                "focus-visible:outline-ring h-6 shrink-0 rounded-sm px-2 text-[12px] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-10",
                tab === id
                  ? "bg-muted text-foreground"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/60",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {failed && aiFeatures && (
          <Button
            variant="outline"
            size="xs"
            title="Ask the agent"
            onClick={() =>
              askAgentToFix({
                title: `${request.method} ${shortUrl(request.url, appOrigin)}`,
                output: describeRequest(request, appOrigin),
                request:
                  "This request from the app in the preview failed. Find out why and fix it.",
              })
            }
          >
            <WrenchIcon />
            <span className="@max-md/details:sr-only">Ask the agent</span>
          </Button>
        )}
        <CopyButton
          label="Copy as cURL"
          text={() => toCurl(request, appOrigin)}
          icon={<SquareTerminalIcon className="size-3.5" />}
          note={
            isCut
              ? "Copied with only the start of the body, which is all that is kept"
              : hasMissing
                ? "Copied without the body, which isn't kept"
                : undefined
          }
        />
        <CopyButton
          label="Copy response"
          text={() => (responseBody.kind === "text" ? responseBody.text : "")}
          icon={<CopyIcon className="size-3.5" />}
          note={
            responseBody.kind === "text" && responseBody.truncated
              ? "Copied the start of the response, which is all that is kept"
              : undefined
          }
          disabled={responseBody.kind !== "text" || !responseBody.text}
        />
        <IconButton
          label="Close details"
          className="size-6 @max-2xl/panel:hidden"
          onClick={onClose}
        >
          <XIcon className="size-3.5" />
        </IconButton>
      </header>
      <div
        id="network-detail"
        role="tabpanel"
        aria-labelledby={`network-tab-${tab}`}
        tabIndex={0}
        className="focus-visible:outline-ring flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2"
      >
        <div className="flex flex-col gap-0.5 font-mono text-xs leading-[18px]">
          <p className="break-all">
            <span className="text-muted-foreground">{request.method}</span>{" "}
            <span title={request.url}>{shortUrl(request.url, appOrigin)}</span>
          </p>
          <p className={failed ? "text-destructive" : "text-muted-foreground"}>
            {facts.join(" · ")}
          </p>
        </div>
        {tab === "response" &&
          (request.state === "pending" ? (
            <p className="text-muted-foreground text-[13px]">
              Waiting for an answer…
            </p>
          ) : request.status === null ? (
            <p className="text-[13px] leading-5 break-words">
              {request.error && request.state === "failed" && (
                <span className="font-mono text-xs">{request.error}. </span>
              )}
              <span className="text-muted-foreground">
                {request.state === "aborted"
                  ? "The app stopped this request before it was answered."
                  : "No answer came back. Often the address is wrong, the server isn't running, or it doesn't allow requests from other sites (CORS)."}
              </span>
            </p>
          ) : (
            <BodyView body={responseBody} of="response" />
          ))}
        {tab === "request" && <BodyView body={requestBody} of="request" />}
        {tab === "headers" && (
          <>
            {request.redirectedTo && (
              <Pairs pairs={[["Redirected to", request.redirectedTo]]} />
            )}
            <HeaderSection
              title="Response headers"
              headers={request.responseHeaders}
              empty={
                request.status === null
                  ? "No answer yet."
                  : "The browser shows the page none."
              }
            />
            <HeaderSection
              title="Request headers"
              headers={request.requestHeaders}
              empty="The app set none. The browser adds its own."
            />
          </>
        )}
      </div>
    </section>
  );
};

/** Close enough to the end to keep following new requests. */
const FOLLOW_DISTANCE = 24;

/** What the previewed app asks for with fetch and XMLHttpRequest. */
export const NetworkView = () => {
  const { requests, skipped, appOrigin } = useNetworkStore();
  const [text, setText] = useState("");
  const [failedOnly, setFailedOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [tab, setTab] = useState<DetailTab>("response");
  const listRef = useRef<HTMLUListElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const shown = useMemo(
    () => filterRequests(requests, text, failedOnly, isFailedRequest),
    [requests, text, failedOnly],
  );
  const selected = requests.find(({ id }) => id === selectedId) ?? null;
  // Another page counts its requests from one again.
  if (requests.length === 0 && selectedId !== null) setSelectedId(null);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (list && following.current) list.scrollTop = list.scrollHeight;
  }, [shown]);

  if (requests.length === 0) {
    return (
      <EmptyState icon={NetworkIcon} className="size-full py-4">
        No requests yet. What the running preview asks for with fetch or
        XMLHttpRequest shows here.
      </EmptyState>
    );
  }

  const rowOf = (id: number) =>
    listRef.current?.querySelector<HTMLElement>(`[data-request="${id}"]`);
  const select = (id: number) => {
    setSelectedId(id);
    // In a narrow panel the details take the list's place.
    requestAnimationFrame(() => {
      const back = rootRef.current?.querySelector<HTMLElement>("[data-back]");
      if (back?.offsetParent) back.focus();
    });
  };
  const close = () => {
    setSelectedId(null);
    if (selectedId === null) return;
    requestAnimationFrame(() => rowOf(selectedId)?.focus());
  };
  const onListKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const rows = [
      ...event.currentTarget.querySelectorAll<HTMLElement>("[data-request]"),
    ];
    const index = rows.indexOf(document.activeElement as HTMLElement);
    const target = {
      ArrowDown: index + 1,
      ArrowUp: index - 1,
      Home: 0,
      End: rows.length - 1,
    }[event.key];
    if (event.key === "Escape" && selected) {
      event.preventDefault();
      close();
    }
    if (target === undefined || index === -1) return;
    event.preventDefault();
    const row = rows[Math.min(Math.max(target, 0), rows.length - 1)];
    row.focus();
    // With the details open beside the list, they follow.
    if (selected) setSelectedId(Number(row.dataset.request));
  };
  const focusableId = shown.some(({ id }) => id === selectedId)
    ? selectedId
    : shown[0]?.id;

  return (
    <div ref={rootRef} className="flex size-full">
      <div
        className={cn(
          "@container/requests flex min-w-0 flex-1 flex-col",
          selected && "@max-2xl/panel:hidden",
        )}
      >
        <div className="flex h-8 shrink-0 items-center gap-1.5 border-b px-1.5 pointer-coarse:h-12">
          <FilterField
            label="Filter requests"
            value={text}
            onChange={setText}
            className="max-w-72 flex-1"
          />
          <Button
            variant="ghost"
            size="xs"
            aria-pressed={failedOnly}
            className={cn(failedOnly && "bg-muted text-foreground")}
            onClick={() => setFailedOnly(!failedOnly)}
          >
            Failed only
          </Button>
          <p
            role="status"
            className="text-faint-foreground ml-auto truncate pr-1.5 text-[11px] tabular-nums"
          >
            <span className="@max-xl/requests:sr-only">
              {shown.length === requests.length
                ? plural(requests.length, "request")
                : `${shown.length} of ${plural(requests.length, "request")}`}
              {skipped > 0 && `, ${skipped} not listed`}
            </span>
          </p>
        </div>
        {shown.length === 0 ? (
          <EmptyState
            icon={FilterXIcon}
            className="py-4"
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setText("");
                  setFailedOnly(false);
                }}
              >
                Show all requests
              </Button>
            }
          >
            {failedOnly && !text.trim()
              ? "No failed requests."
              : "No requests match."}
          </EmptyState>
        ) : (
          <>
            <div
              aria-hidden
              className={cn(
                COLUMNS,
                "text-faint-foreground h-6 shrink-0 text-[11px]",
              )}
            >
              <span>Method</span>
              <span>Address</span>
              <span>Status</span>
              <span className={WIDE_ONLY}>Type</span>
              <span className={cn("text-right", WIDE_ONLY)}>Size</span>
              <span className="text-right">Time</span>
            </div>
            <ul
              ref={listRef}
              aria-label="Requests"
              onKeyDown={onListKeyDown}
              onScroll={({ currentTarget: list }) => {
                following.current =
                  list.scrollHeight - list.scrollTop - list.clientHeight <
                  FOLLOW_DISTANCE;
              }}
              className="min-h-0 flex-1 overflow-y-auto"
            >
              {shown.map((request) => (
                <RequestRow
                  key={request.id}
                  request={request}
                  appOrigin={appOrigin}
                  selected={request.id === selectedId}
                  focusable={request.id === focusableId}
                  onSelect={() => select(request.id)}
                />
              ))}
            </ul>
          </>
        )}
      </div>
      {selected && (
        <RequestDetail
          request={selected}
          appOrigin={appOrigin}
          tab={tab}
          onTab={setTab}
          onClose={close}
        />
      )}
    </div>
  );
};
