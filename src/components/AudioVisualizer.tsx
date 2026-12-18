import { useEffect, useRef } from "react";
import { VisualMood } from "../tools/browserTools";

export type VisualVoiceState =
  | "idle"
  | "standby"
  | "connecting"
  | "listening"
  | "thinking"
  | "speaking"
  | "disconnected";

interface AudioVisualizerProps {
  visualState: VisualVoiceState;
  mood: VisualMood;
  isMuted: boolean;
  sampleSpectrum: (bins: Uint8Array<ArrayBuffer>) => number;
}

interface MoodPalette {
  primary: string;
  secondary: string;
  highlight: string;
  listening: string;
}

const PALETTES: Record<VisualMood, MoodPalette> = {
  violet: {
    primary: "168, 85, 247", // Neon purple
    secondary: "139, 92, 246", // Electric violet
    highlight: "244, 114, 182", // Soft pink highlight
    listening: "129, 140, 248", // Blue-purple listening glow
  },
  crimson: {
    primary: "244, 63, 94",
    secondary: "192, 132, 252",
    highlight: "251, 113, 133",
    listening: "168, 85, 247",
  },
  cyan: {
    primary: "56, 189, 248",
    secondary: "168, 85, 247",
    highlight: "165, 243, 252",
    listening: "99, 102, 241",
  },
  amber: {
    primary: "245, 158, 11",
    secondary: "192, 132, 252",
    highlight: "253, 186, 116",
    listening: "139, 92, 246",
  },
};

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  pink: boolean;
}

export function AudioVisualizer({
  visualState,
  mood,
  isMuted,
  sampleSpectrum,
}: AudioVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<VisualVoiceState>(visualState);
  const moodRef = useRef<VisualMood>(mood);
  const mutedRef = useRef<boolean>(isMuted);
  const sampleRef = useRef(sampleSpectrum);

  useEffect(() => {
    stateRef.current = visualState;
  }, [visualState]);

  useEffect(() => {
    moodRef.current = mood;
  }, [mood]);

  useEffect(() => {
    mutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    sampleRef.current = sampleSpectrum;
  }, [sampleSpectrum]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    const bins = new Uint8Array(new ArrayBuffer(128));
    let smoothedEnergy = 0;
    let phase = 0;
    let frameId = 0;

    const particles: Particle[] = Array.from({ length: 34 }, () => ({
      x: Math.random(),
      y: Math.random(),
      vx: (Math.random() - 0.5) * 0.00025,
      vy: -0.00018 - Math.random() * 0.00035,
      radius: 0.9 + Math.random() * 1.9,
      alpha: 0.14 + Math.random() * 0.36,
      pink: Math.random() > 0.62,
    }));

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = parent.clientWidth;
      const h = parent.clientHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener("resize", resize);

    const draw = () => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w === 0 || h === 0) {
        frameId = requestAnimationFrame(draw);
        return;
      }

      const cx = w / 2;
      const cy = h * 0.47;
      const minDim = Math.min(w, h);
      const avatarRadius = Math.max(108, Math.min(182, minDim * 0.275));

      const currentState = stateRef.current;
      const palette = PALETTES[moodRef.current];
      const rawEnergy = sampleRef.current(bins);

      const targetEnergy =
        currentState === "idle" || currentState === "disconnected"
          ? 0.035
          : currentState === "standby"
            ? 0.085
            : currentState === "thinking"
              ? 0.22
              : currentState === "connecting"
                ? 0.16
                : mutedRef.current && currentState === "listening"
                  ? 0.025
                  : rawEnergy;

      smoothedEnergy += (targetEnergy - smoothedEnergy) * 0.2;
      phase += prefersReducedMotion
        ? 0.004
        : currentState === "speaking"
          ? 0.044
          : currentState === "thinking"
            ? 0.056
            : currentState === "connecting"
              ? 0.065
              : currentState === "standby"
                ? 0.022
                : 0.017;

      ctx.clearRect(0, 0, w, h);

      // Subtle floating particles
      const speedBoost = 1 + smoothedEnergy * 2.5;
      for (const p of particles) {
        if (!prefersReducedMotion) {
          p.x += p.vx * speedBoost;
          p.y += p.vy * speedBoost;
          if (p.y < -0.02) {
            p.y = 1.02;
            p.x = Math.random();
          }
          if (p.x < 0) p.x = 1;
          if (p.x > 1) p.x = 0;
        }
        const rgb = p.pink ? palette.highlight : palette.primary;
        const pAlpha = p.alpha * (0.55 + smoothedEnergy * 0.75);
        ctx.fillStyle = `rgba(${rgb}, ${Math.min(0.85, pAlpha)})`;
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, p.radius, 0, Math.PI * 2);
        ctx.fill();
      }

      const activeRgb =
        currentState === "listening"
          ? palette.listening
          : currentState === "standby"
            ? "52, 211, 153"
            : currentState === "thinking"
              ? "244, 114, 182"
              : palette.primary;

      // Deep ambient radial halo behind avatar
      const haloRadius = avatarRadius * (2.05 + smoothedEnergy * 0.85);
      const halo = ctx.createRadialGradient(
        cx,
        cy,
        avatarRadius * 0.55,
        cx,
        cy,
        haloRadius
      );
      const haloAlpha =
        currentState === "speaking"
          ? 0.34 + smoothedEnergy * 0.26
          : currentState === "thinking"
            ? 0.28 + Math.sin(phase * 1.4) * 0.08
            : currentState === "listening"
              ? 0.22 + smoothedEnergy * 0.22
              : currentState === "standby"
                ? 0.18 + Math.sin(phase * 0.9) * 0.05
                : currentState === "connecting"
                  ? 0.24
                  : 0.14;

      halo.addColorStop(0, `rgba(${activeRgb}, ${haloAlpha})`);
      halo.addColorStop(0.5, `rgba(${palette.highlight}, ${haloAlpha * 0.32})`);
      halo.addColorStop(1, "rgba(5, 4, 10, 0)");

      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, haloRadius, 0, Math.PI * 2);
      ctx.fill();

      // Inner glass halo ring
      ctx.strokeStyle = `rgba(${palette.highlight}, ${
        currentState === "speaking" ? 0.28 + smoothedEnergy * 0.25 : 0.14
      })`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, avatarRadius + 6, 0, Math.PI * 2);
      ctx.stroke();

      // Connecting / Thinking rotating arcs
      if (currentState === "connecting" || currentState === "thinking") {
        ctx.strokeStyle = `rgba(${palette.primary}, 0.9)`;
        ctx.lineWidth = 2.5;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.arc(
          cx,
          cy,
          avatarRadius + 16,
          phase * 1.9,
          phase * 1.9 + Math.PI * 0.72
        );
        ctx.stroke();

        ctx.strokeStyle = `rgba(${palette.highlight}, 0.75)`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(
          cx,
          cy,
          avatarRadius + 24,
          -phase * 1.35,
          -phase * 1.35 + Math.PI * 0.55
        );
        ctx.stroke();
      }

      // Harmonic closed sound wave surrounding the avatar
      const pointCount = 96;
      const drawSplineRing = (
        baseOffset: number,
        ampScale: number,
        phaseOffset: number,
        strokeRgba: string,
        lineWidth: number
      ) => {
        const pts: Array<{ x: number; y: number }> = [];
        for (let i = 0; i < pointCount; i++) {
          const angle = (i / pointCount) * Math.PI * 2;
          const binIdx = Math.floor(
            ((i % (pointCount / 2)) / (pointCount / 2)) * 52
          );
          const freqVal = bins[binIdx] / 255;

          const waveShape =
            Math.sin(angle * 4 + phase + phaseOffset) * 0.45 +
            Math.cos(angle * 6 - phase * 1.35 + phaseOffset) * 0.35 +
            Math.sin(angle * 2 + phase * 0.75) * 0.2;

          const amplitude =
            currentState === "idle" || currentState === "disconnected"
              ? 3.2 * Math.sin(phase * 0.7 + i * 0.1) + 2.5
              : currentState === "connecting"
                ? 5.5
                : (6 + smoothedEnergy * 26 + freqVal * 22) * ampScale;

          const r = avatarRadius + baseOffset + waveShape * amplitude;
          pts.push({
            x: cx + Math.cos(angle) * r,
            y: cy + Math.sin(angle) * r,
          });
        }

        ctx.beginPath();
        for (let i = 0; i < pointCount; i++) {
          const curr = pts[i];
          const next = pts[(i + 1) % pointCount];
          const midX = (curr.x + next.x) / 2;
          const midY = (curr.y + next.y) / 2;
          if (i === 0) {
            const prev = pts[pointCount - 1];
            ctx.moveTo((prev.x + curr.x) / 2, (prev.y + curr.y) / 2);
          }
          ctx.quadraticCurveTo(curr.x, curr.y, midX, midY);
        }
        ctx.closePath();
        ctx.strokeStyle = strokeRgba;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
      };

      drawSplineRing(
        18,
        1.15,
        1.1,
        `rgba(${palette.highlight}, ${
          currentState === "idle" || currentState === "disconnected"
            ? 0.14
            : 0.26 + smoothedEnergy * 0.45
        })`,
        1.2
      );

      drawSplineRing(
        11,
        1.0,
        0,
        `rgba(${activeRgb}, ${
          currentState === "idle" || currentState === "disconnected"
            ? 0.32
            : 0.72 + smoothedEnergy * 0.28
        })`,
        1.8
      );

      // Radial frequency bars when actively listening or speaking
      if (currentState === "listening" || currentState === "speaking") {
        const barCount = 64;
        const barBaseR = avatarRadius + 24;
        for (let i = 0; i < barCount; i++) {
          const angle = (i / barCount) * Math.PI * 2 - Math.PI / 2;
          const symIdx = i < barCount / 2 ? i : barCount - 1 - i;
          const binVal = bins[Math.min(54, symIdx + 2)] / 255;
          const barLen =
            2.5 +
            binVal * (currentState === "speaking" ? 26 : 18) +
            smoothedEnergy * 6;

          const x1 = cx + Math.cos(angle) * barBaseR;
          const y1 = cy + Math.sin(angle) * barBaseR;
          const x2 = cx + Math.cos(angle) * (barBaseR + barLen);
          const y2 = cy + Math.sin(angle) * (barBaseR + barLen);

          const usePink = i % 3 === 0;
          ctx.strokeStyle = `rgba(${
            usePink ? palette.highlight : activeRgb
          }, ${0.22 + binVal * 0.68})`;
          ctx.lineWidth = 2;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }
      }

      frameId = requestAnimationFrame(draw);
    };

    frameId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(frameId);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}
