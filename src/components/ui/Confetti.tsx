// src/components/ui/Confetti.tsx — design system v3 Confetti primitive
//
// Ported from the owner's own reference implementation, mechanics unchanged:
// three shapes (slip, streamer, dot), a flutter that turns each piece
// edge-on, a sideways wobble, gravity and drag, one canvas at devicePixelRatio
// removed from the tree when the burst ends.
//
// Two things the reference is strict about and so is this port:
//   - the burst is fired from the element that celebrates, taken from its
//     bounding rect, never from the viewport;
//   - the palette is the theme's own tokens, so a burst cannot introduce a
//     colour the system does not own.
//
// Reduced motion draws nothing at all.
"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export type ConfettiKind = "pass" | "streak" | "level-up" | "success";

type Shape = "slip" | "streamer" | "dot";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  tilt: number;
  vtilt: number;
  wobble: number;
  shape: Shape;
  colour: string;
}

/** The reference palettes, expressed as the tokens that carry the same meaning. */
const KIND_TOKENS: Record<Exclude<ConfettiKind, "success">, readonly string[]> = {
  pass: ["--action", "--reward", "--action-deep"],
  streak: ["--reward", "--ink", "--confetti-streak-third"],
  "level-up": ["--action", "--info", "--reward"],
};

interface Burst {
  per: number;
  stagger: number;
  life: number;
  fade: number;
  gravity: number;
  drag: number;
}

const BURSTS: Record<"pass" | "other", Burst> = {
  pass: { per: 36, stagger: 0, life: 900, fade: 180, gravity: 0.36, drag: 0.985 },
  other: { per: 32, stagger: 90, life: 1050, fade: 200, gravity: 0.34, drag: 0.988 },
};

const FRAME_MS = 1000 / 60;

function pickShape(roll: number): Shape {
  if (roll < 0.55) return "slip";
  if (roll < 0.8) return "streamer";
  return "dot";
}

function readColours(tokens: readonly string[]): string[] {
  const styles = window.getComputedStyle(document.documentElement);
  return tokens
    .map((token) => styles.getPropertyValue(token).trim())
    .filter((value) => value.length > 0);
}

function spawn(
  originX: number,
  originY: number,
  colours: string[],
  count: number,
  isPass: boolean,
): Particle[] {
  const particles: Particle[] = [];
  for (let index = 0; index < count; index += 1) {
    const angle = ((isPass ? 40 + Math.random() * 100 : 52 + Math.random() * 76) * Math.PI) / 180;
    const speed = isPass ? 7.5 + Math.random() * 6.5 : 9.5 + Math.random() * 7.5;
    const jitter = isPass ? 24 : 16;
    particles.push({
      x: originX + (Math.random() - 0.5) * jitter,
      y: originY + (Math.random() - 0.5) * 10,
      vx: Math.cos(angle) * speed,
      vy: -Math.sin(angle) * speed,
      rot: Math.random() * 6.283,
      vr: (Math.random() - 0.5) * 0.24,
      tilt: Math.random() * 6.283,
      vtilt: 0.16 + Math.random() * 0.16,
      wobble: Math.random() * 6.283,
      shape: pickShape(Math.random()),
      colour: colours[Math.floor(Math.random() * colours.length)] ?? colours[0] ?? "currentColor",
    });
  }
  return particles;
}

function draw(ctx: CanvasRenderingContext2D, particle: Particle, alpha: number): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = particle.colour;
  ctx.translate(particle.x, particle.y);
  ctx.rotate(particle.rot);
  // The flutter: every piece turns edge-on and back.
  ctx.scale(1, Math.max(0.22, Math.abs(Math.cos(particle.tilt))));

  if (particle.shape === "slip") {
    ctx.beginPath();
    ctx.roundRect(-5, -3, 10, 6, 3);
    ctx.fill();
  } else if (particle.shape === "streamer") {
    ctx.beginPath();
    ctx.roundRect(-7, -2.2, 14, 4.4, 2.2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(0, 0, 3.6, 0, 6.283);
    ctx.fill();
  }

  ctx.restore();
}

export interface ConfettiProps {
  kind?: ConfettiKind;
  /** The element that celebrates. The burst is measured from its rect. */
  anchorRef?: React.RefObject<HTMLElement | null>;
  /** The element the pass burst leaves from, e.g. the result badge. */
  originRef?: React.RefObject<HTMLElement | null>;
  className?: string;
  onDone?: () => void;
}

const MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function getReducedMotion() {
  return window.matchMedia(MOTION_QUERY).matches;
}

function subscribeMotion(onChange: () => void) {
  const query = window.matchMedia(MOTION_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

export function Confetti({
  kind = "pass",
  anchorRef,
  originRef,
  className,
  onDone,
}: ConfettiProps) {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const [done, setDone] = React.useState(false);
  const reducedMotion = React.useSyncExternalStore(subscribeMotion, getReducedMotion, () => true);

  React.useEffect(() => {
    if (reducedMotion || done) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) {
      const frame = window.requestAnimationFrame(() => {
        setDone(true);
        onDone?.();
      });
      return () => window.cancelAnimationFrame(frame);
    }

    const isPass = kind === "pass" || kind === "success";
    const burst = isPass ? BURSTS.pass : BURSTS.other;
    const tokens = KIND_TOKENS[isPass ? "pass" : kind === "streak" ? "streak" : "level-up"];
    const colours = readColours(tokens);

    // Origins come from the celebrating elements. Without one there is no
    // burst: a confetti cannon fired from the viewport is not this system.
    const anchor = anchorRef?.current;
    const origin = originRef?.current ?? anchor;
    if (!anchor || !origin || colours.length === 0) {
      const frame = window.requestAnimationFrame(() => {
        setDone(true);
        onDone?.();
      });
      return () => window.cancelAnimationFrame(frame);
    }

    const dpr = window.devicePixelRatio || 1;
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(dpr, dpr);

    const originRect = origin.getBoundingClientRect();
    const anchorRect = anchor.getBoundingClientRect();
    const origins: Array<[number, number]> = isPass
      ? [[originRect.left + originRect.width / 2, originRect.top + originRect.height / 2]]
      : [
          [anchorRect.left + anchorRect.width * 0.28, anchorRect.top + anchorRect.height * 0.45],
          [anchorRect.left + anchorRect.width * 0.72, anchorRect.top + anchorRect.height * 0.45],
        ];

    const particles: Particle[] = [];
    let raf = 0;
    const startedAt = performance.now();
    let last = startedAt;

    const frame = (now: number) => {
      const elapsed = now - startedAt;
      const dt = Math.min(now - last, 48);
      last = now;
      const ratio = dt / FRAME_MS;

      for (let index = 0; index < origins.length; index += 1) {
        const point = origins[index];
        if (!point) continue;
        if (elapsed >= index * burst.stagger && particles.length < burst.per * (index + 1)) {
          particles.push(...spawn(point[0], point[1], colours, burst.per, isPass));
        }
      }

      ctx.clearRect(0, 0, width, height);

      const fadeFrom = burst.life - burst.fade;
      const alpha = elapsed > fadeFrom ? Math.max(0, 1 - (elapsed - fadeFrom) / burst.fade) : 1;

      for (const particle of particles) {
        particle.vx *= Math.pow(burst.drag, ratio);
        particle.vy = particle.vy * Math.pow(burst.drag, ratio) + burst.gravity * ratio;
        particle.wobble += 0.14 * ratio;
        particle.x += (particle.vx + Math.sin(particle.wobble) * 0.45) * ratio;
        particle.y += particle.vy * ratio;
        particle.rot += particle.vr * ratio;
        particle.tilt += particle.vtilt * ratio;
        draw(ctx, particle, alpha);
      }

      if (elapsed < burst.life + burst.stagger) {
        raf = window.requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, width, height);
        setDone(true);
        onDone?.();
      }
    };

    raf = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(raf);
  }, [anchorRef, done, kind, onDone, originRef, reducedMotion]);

  if (reducedMotion || done) return null;

  return <canvas ref={canvasRef} aria-hidden="true" className={cn("cd-confetti", className)} />;
}
