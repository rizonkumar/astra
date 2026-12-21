"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";

import { cn } from "@/lib/utils";

import { dayLabel, type ChartModel } from "../lib/chart-model";
import {
  formatCost,
  formatCostTick,
  formatTokens,
  formatTokensFull,
  metricValue,
  niceScale,
  type UsageMetric,
} from "../lib/usage";

const HEIGHT = 176;
const AXIS_WIDTH = 44;
const AXIS_HEIGHT = 22;
const TOP_PAD = 8;
const MAX_BAR = 24;
/** The surface gap between stacked segments. */
const GAP = 2;
const RADIUS = 4;

/**
 * Series tones: Flint is monochrome, so series are lightness steps of the
 * theme's own foreground over the card surface. They follow every theme,
 * and identity never rests on the tone alone (legend order, tooltip, table).
 */
const TONES = [92, 66, 46, 30, 18];
export const seriesColor = (index: number) =>
  `color-mix(in oklab, var(--foreground) ${TONES[index] ?? 18}%, var(--card))`;

/** A bar segment with 4px rounded top corners, square at the bottom. */
const roundedTop = (x: number, y: number, w: number, h: number) => {
  const r = Math.min(RADIUS, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
};

const useWidth = () => {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.floor(entry.contentRect.width)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
};

const tickAnchor = (index: number, count: number) => {
  if (index === 0 && count > 1) return "start";
  return index === count - 1 && count > 1 ? "end" : "middle";
};

const formatValue = (value: number, metric: UsageMetric) =>
  metric === "cost" ? formatCost(value) : `${formatTokensFull(value)} tokens`;

export const UsageLegend = ({ model }: { model: ChartModel }) => (
  <ul aria-label="Series" className="flex flex-wrap gap-x-4 gap-y-1">
    {model.series.map((series, index) => (
      <li
        key={series.key}
        className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-xs"
      >
        <span
          aria-hidden
          className="size-2.5 shrink-0 rounded-[2px]"
          style={{ background: seriesColor(index) }}
        />
        <span className="max-w-48 truncate">{series.label}</span>
      </li>
    ))}
  </ul>
);

/** Daily stacked bars with a hover/arrow-key tooltip. */
export const UsageChart = ({
  model,
  metric,
}: {
  model: ChartModel;
  metric: UsageMetric;
}) => {
  const { ref, width } = useWidth();
  const [active, setActive] = useState<number | null>(null);
  // Only keyboard reading is announced; hovering stays silent.
  const [byKeyboard, setByKeyboard] = useState(false);

  const max = useMemo(
    () =>
      Math.max(
        0,
        ...model.days.map((day) => {
          const total = model.totals.get(day);
          return total ? metricValue(total, metric) : 0;
        }),
      ),
    [model, metric],
  );
  const scale = niceScale(max);
  const plotWidth = Math.max(0, width - AXIS_WIDTH);
  const plotHeight = HEIGHT - AXIS_HEIGHT - TOP_PAD;
  const band = model.days.length ? plotWidth / model.days.length : 0;
  const barWidth = Math.max(
    1,
    Math.min(MAX_BAR, band - Math.max(2, band * 0.3)),
  );
  const y = (value: number) => TOP_PAD + plotHeight * (1 - value / scale.max);
  const tick = (value: number) =>
    metric === "cost" ? formatCostTick(value) : formatTokens(value);

  const labelDays = [
    0,
    Math.floor((model.days.length - 1) / 2),
    model.days.length - 1,
  ].filter((index, i, all) => all.indexOf(index) === i && index >= 0);
  const multiYear =
    model.days.length > 0 &&
    model.days[0].slice(0, 4) !== model.days[model.days.length - 1].slice(0, 4);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    setByKeyboard(true);
    const last = model.days.length - 1;
    let step = 0;
    if (event.key === "ArrowRight") step = 1;
    else if (event.key === "ArrowLeft") step = -1;
    if (event.key === "Home") setActive(0);
    else if (event.key === "End") setActive(last);
    else if (event.key === "Escape") setActive(null);
    else if (step)
      setActive((current) =>
        Math.min(
          last,
          Math.max(0, (current ?? (step > 0 ? -1 : last + 1)) + step),
        ),
      );
    else return;
    event.preventDefault();
  };

  const activeDay = active !== null ? model.days[active] : null;
  const activeTotal = activeDay ? model.totals.get(activeDay) : undefined;
  const tooltipLeft =
    active !== null ? AXIS_WIDTH + band * active + band / 2 : 0;

  return (
    <div
      ref={ref}
      role="group"
      tabIndex={0}
      aria-label={`Daily ${metric === "cost" ? "cost" : "tokens"} chart. Use the left and right arrow keys to read each day.`}
      onKeyDown={onKeyDown}
      onBlur={() => setActive(null)}
      onPointerLeave={() => setActive(null)}
      className="focus-visible:outline-ring relative rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4"
      style={{ height: HEIGHT }}
    >
      {width > 0 && (
        <svg
          width={width}
          height={HEIGHT}
          aria-hidden
          className="block overflow-visible"
        >
          {scale.ticks.map((value) => (
            <g key={value}>
              <line
                x1={AXIS_WIDTH}
                x2={width}
                y1={Math.round(y(value)) + 0.5}
                y2={Math.round(y(value)) + 0.5}
                stroke="var(--border)"
                strokeOpacity={value === 0 ? 1 : 0.6}
              />
              <text
                x={AXIS_WIDTH - 8}
                y={y(value)}
                dy="0.32em"
                textAnchor="end"
                className="fill-faint-foreground font-mono text-[10px] tabular-nums"
              >
                {tick(value)}
              </text>
            </g>
          ))}

          {model.days.map((day, index) => {
            const byKey = model.cells.get(day);
            const x = AXIS_WIDTH + band * index + (band - barWidth) / 2;
            let base = y(0);
            const segments = model.series
              .map((series, s) => ({
                s,
                value: byKey?.get(series.key)
                  ? metricValue(byKey.get(series.key)!, metric)
                  : 0,
              }))
              .filter(({ value }) => value > 0);
            const dim = active !== null && active !== index;
            return (
              <g
                key={day}
                opacity={dim ? 0.45 : 1}
                style={{ transition: "opacity var(--duration-fast)" }}
              >
                {segments.map(({ s, value }, i) => {
                  const h = (plotHeight * value) / scale.max;
                  const top = base - h;
                  const isTop = i === segments.length - 1;
                  // The gap sits under every segment but the first.
                  const gap = i > 0 ? Math.min(GAP, h / 2) : 0;
                  const segment = {
                    y: top,
                    h: Math.max(0, h - gap),
                  };
                  base = top;
                  if (segment.h <= 0) return null;
                  return isTop ? (
                    <path
                      key={s}
                      d={roundedTop(x, segment.y, barWidth, segment.h)}
                      fill={seriesColor(s)}
                    />
                  ) : (
                    <rect
                      key={s}
                      x={x}
                      y={segment.y}
                      width={barWidth}
                      height={segment.h}
                      fill={seriesColor(s)}
                    />
                  );
                })}
              </g>
            );
          })}

          {labelDays.map((index) => (
            <text
              key={index}
              x={AXIS_WIDTH + band * index + band / 2}
              y={HEIGHT - 6}
              textAnchor={tickAnchor(index, model.days.length)}
              className="fill-faint-foreground font-mono text-[10px]"
            >
              {dayLabel(model.days[index], multiYear)}
            </text>
          ))}

          {/* Hit targets: the whole column, wider than the bar. */}
          {model.days.map((day, index) => (
            <rect
              key={day}
              x={AXIS_WIDTH + band * index}
              y={0}
              width={band}
              height={HEIGHT - AXIS_HEIGHT}
              fill="transparent"
              onPointerEnter={() => {
                setByKeyboard(false);
                setActive(index);
              }}
              onPointerDown={() => {
                setByKeyboard(false);
                setActive(index);
              }}
            />
          ))}
        </svg>
      )}

      {activeDay && (
        <div
          role={byKeyboard ? "status" : undefined}
          aria-hidden={byKeyboard ? undefined : true}
          className={cn(
            "bg-popover border-border shadow-overlay pointer-events-none absolute top-0 z-10 w-max max-w-60 rounded-lg border px-3 py-2 text-xs",
          )}
          style={
            {
              left: Math.min(Math.max(tooltipLeft, 0), Math.max(0, width)),
              transform:
                tooltipLeft > width / 2
                  ? "translateX(calc(-100% - 12px))"
                  : "translateX(12px)",
            } as CSSProperties
          }
        >
          <p className="font-medium">{dayLabel(activeDay, true)}</p>
          {activeTotal && activeTotal.runs > 0 ? (
            <>
              <ul className="mt-1.5 flex flex-col gap-1">
                {model.series.map((series, s) => {
                  const cell = model.cells.get(activeDay)?.get(series.key);
                  if (!cell || cell.runs === 0) return null;
                  return (
                    <li key={series.key} className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className="size-2 shrink-0 rounded-[2px]"
                        style={{ background: seriesColor(s) }}
                      />
                      <span className="text-muted-foreground min-w-0 flex-1 truncate">
                        {series.label}
                      </span>
                      <span className="tabular-nums">
                        {formatValue(metricValue(cell, metric), metric)}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <p className="text-muted-foreground mt-1.5 border-t pt-1.5 tabular-nums">
                {formatValue(metricValue(activeTotal, metric), metric)} ·{" "}
                {activeTotal.runs} {activeTotal.runs === 1 ? "run" : "runs"}
                {activeTotal.unpricedRuns > 0 &&
                  ` · ${activeTotal.unpricedRuns} price unknown`}
              </p>
            </>
          ) : (
            <p className="text-muted-foreground mt-1">No runs</p>
          )}
        </div>
      )}
    </div>
  );
};
