// src/components/ui/Confetti.tsx — design system v3 Confetti primitive
//
// A real particle system on one canvas at devicePixelRatio: 90 particles in
// two bursts of 45, four shapes, gravity and drag, gone from the tree when the
// burst ends. Colours are read from the theme tokens, so a burst never
// introduces a colour the system does not own.
//
// Reduced motion: no canvas at all. The surface that celebrates does a single
// scale-in instead (`m-celebrate`).
"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export type ConfettiKind = "success" | "streak" | "level-up";

/** Never more than three colours per burst. */
const KIND_TOKENS: Record<ConfettiKind, readonly string[]> = {
  success: ["--action", "--reward"],
  streak: ["--reward", "--reward-deep"],
  "level-up": ["--action", "--info"],
};

type Shape = "rect" | "circle" | "ribbon" | "triangle";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  shape: Shape;
  colour: string;
}

const PARTICLES = 90;
const BURSTS = 2;
const STAGGER_MS = 120;
const LIFETIME_MS = 1400;
const FADE_MS = 200;
const GRAVITY = 0.28;
const DRAG = 0.995;
const FRAME_MS = 1000 / 60;

function pickShape(r: number): Shape {
  if (r < 0.55) return "rect";
  if (r < 0.75) return "circle";
  if (r < 0.9) return "ribbon";
  return "triangle";
}

function readColours(tokens: readonly string[]): string[] {
  if (typeof window === "undefined") return [];
  const styles = window.getComputedStyle(document.documentElement);
  return tokens
    .map((token) => styles.getPropertyValue(token).trim())
    .filter((value) => value.length > 0);
}

function spawn(originX: number, originY: number, colours: string[], count: number): Particle[] {
  const particles: Particle[] = [];
  for (let i = 0; i < count; i += 1) {
    const angle = ((55 + Math.random() * 70) * Math.PI) / 180;
    const speed = 9 + Math.random() * 7;
    particles.push({
      x: originX,
      y: originY,
      vx: Math.cos(angle) * speed,
      vy: -Math.sin(angle) * speed,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.3,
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

  switch (particle.shape) {
    case "rect":
      ctx.beginPath();
      ctx.roundRect(-4, -7, 8, 14, 2);
      ctx.fill();
      break;
    case "circle":
      ctx.beginPath();
      ctx.arc(0, 0, 4, 0, Math.PI * 2);
      ctx.fill();
      break;
    case "ribbon":
      ctx.fillRect(-2, -9, 4, 18);
      break;
    case "triangle":
      ctx.beginPath();
      ctx.moveTo(0, -7);
      ctx.lineTo(6, 5);
      ctx.lineTo(-6, 5);
      ctx.closePath();
      ctx.fill();
      break;
  }

  ctx.restore();
}

export interface ConfettiProps {
  kind?: ConfettiKind;
  className?: string;
  /** Called once every burst has left the screen. */
  onDone?: () => void;
}

export function Confetti({ kind = "success", className, onDone }: ConfettiProps) {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const [reducedMotion, setReducedMotion] = React.useState(false);

  React.useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(query.matches);
    const onChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  React.useEffect(() => {
    if (reducedMotion) {
      onDone?.();
      return;
    }
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    const colours = readColours(KIND_TOKENS[kind]);
    if (colours.length === 0) {
      onDone?.();
      return;
    }

    const perBurst = Math.round(PARTICLES / BURSTS);
    const origins: Array<[number, number]> = [
      [width * 0.32, height * 0.62],
      [width * 0.68, height * 0.62],
    ];
    const particles: Particle[] = [];
    const burstAt = origins.map((_, index) => index * STAGGER_MS);

    let raf = 0;
    let last = performance.now();
    const started = last;

    const frame = (now: number) => {
      const elapsed = now - started;
      const dt = Math.min(now - last, 48);
      last = now;
      const step = dt / FRAME_MS;

      for (let index = 0; index < origins.length; index += 1) {
        const due = burstAt[index] ?? 0;
        const origin = origins[index];
        if (elapsed >= due && origin && particles.length < perBurst * (index + 1)) {
          particles.push(...spawn(origin[0], origin[1], colours, perBurst));
        }
      }

      ctx.clearRect(0, 0, width, height);

      const fadeFrom = LIFETIME_MS - FADE_MS;
      const alpha = elapsed > fadeFrom ? Math.max(0, 1 - (elapsed - fadeFrom) / FADE_MS) : 1;

      for (const particle of particles) {
        particle.vx *= Math.pow(DRAG, step);
        particle.vy = particle.vy * Math.pow(DRAG, step) + GRAVITY * step;
        particle.x += particle.vx * step;
        particle.y += particle.vy * step;
        particle.rot += particle.vrot * step;
        draw(ctx, particle, alpha);
      }

      if (elapsed < LIFETIME_MS + STAGGER_MS) {
        raf = window.requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, width, height);
        onDone?.();
      }
    };

    raf = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(raf);
  }, [kind, onDone, reducedMotion]);

  if (reducedMotion) return null;

  return <canvas ref={canvasRef} aria-hidden="true" className={cn("cd-confetti", className)} />;
}
