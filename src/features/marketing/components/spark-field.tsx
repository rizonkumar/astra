"use client";

import { useEffect, useRef } from "react";

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  peak: number;
  /** Hot sparks are brighter and draw a short streak. */
  hot: boolean;
}

/** Sparks born along the strike line, denser near the centre. */
const spawn = (width: number, horizon: number): Spark => {
  const spread = (Math.random() + Math.random() + Math.random()) / 3;
  const hot = Math.random() < 0.12;
  return {
    x: width * (0.04 + spread * 0.92),
    y: horizon + (Math.random() - 0.5) * 6,
    vx: (Math.random() - 0.5) * (hot ? 0.9 : 0.35),
    vy: -(0.12 + Math.random() * (hot ? 1.1 : 0.45)),
    age: 0,
    life: 160 + Math.random() * 320,
    size: hot ? 1.1 + Math.random() * 0.9 : 0.5 + Math.random() * 0.9,
    peak: hot ? 0.75 + Math.random() * 0.25 : 0.18 + Math.random() * 0.4,
    hot,
  };
};

/**
 * Greyscale sparks drifting up off the product window's top edge, as if the
 * window were the flint being struck. A cheap 2D canvas: it starts after the
 * first paint, pauses off screen and in hidden tabs, and never runs under
 * reduced motion (the CSS light field behind it stays).
 */
export const SparkField = ({
  horizonOffset = 24,
}: {
  horizonOffset?: number;
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    let frame = 0;
    let running = false;
    let width = 0;
    let height = 0;
    let sparks: Spark[] = [];
    let target = 0;

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      target = Math.round(Math.min(140, Math.max(36, width / 11)));
    };

    const tick = () => {
      if (!running) return;
      const horizon = height - horizonOffset;
      context.clearRect(0, 0, width, height);
      while (sparks.length < target) {
        const spark = spawn(width, horizon);
        spark.age = Math.random() * spark.life * (sparks.length < 4 ? 0 : 1);
        sparks.push(spark);
      }
      sparks = sparks.filter((spark) => spark.age < spark.life);
      for (const spark of sparks) {
        spark.age += 1;
        spark.vy *= 0.996;
        spark.vx += (Math.random() - 0.5) * 0.02;
        spark.x += spark.vx;
        spark.y += spark.vy;
        const t = spark.age / spark.life;
        // Flare in fast, cool slowly; fade as they rise into the headline.
        const envelope = Math.min(1, t * 8) * (1 - t) ** 1.6;
        const altitude = Math.min(
          1,
          Math.max(0, (spark.y - height * 0.15) / (height * 0.5)),
        );
        const alpha = spark.peak * envelope * (0.35 + 0.65 * altitude);
        if (alpha <= 0.01) continue;
        context.fillStyle = `rgba(255,255,255,${alpha})`;
        if (spark.hot) {
          context.strokeStyle = `rgba(255,255,255,${alpha * 0.55})`;
          context.lineWidth = spark.size * 0.8;
          context.beginPath();
          context.moveTo(spark.x, spark.y);
          context.lineTo(spark.x - spark.vx * 7, spark.y - spark.vy * 7);
          context.stroke();
        }
        context.beginPath();
        context.arc(spark.x, spark.y, spark.size, 0, Math.PI * 2);
        context.fill();
      }
      frame = window.requestAnimationFrame(tick);
    };

    const play = () => {
      if (running) return;
      running = true;
      frame = window.requestAnimationFrame(tick);
    };
    const pause = () => {
      running = false;
      window.cancelAnimationFrame(frame);
    };

    let visible = false;
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible && !document.hidden) play();
      else pause();
    });
    const onVisibility = () => (document.hidden || !visible ? pause() : play());
    const resizeObserver = new ResizeObserver(resize);

    // Start after first paint so the canvas never competes with LCP.
    const init = () => {
      resize();
      resizeObserver.observe(canvas);
      observer.observe(canvas);
      canvas.dataset.ready = "true";
    };
    const hasIdle = "requestIdleCallback" in window;
    const handle = hasIdle
      ? window.requestIdleCallback(init, { timeout: 1200 })
      : window.setTimeout(init, 300);

    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      if (hasIdle) window.cancelIdleCallback(handle);
      else window.clearTimeout(handle);
      pause();
      observer.disconnect();
      resizeObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [horizonOffset]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className="mk-sparks pointer-events-none absolute inset-0 size-full"
    />
  );
};
