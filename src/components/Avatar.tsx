import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { VisualMood } from "../tools/browserTools";
import { VisualVoiceState } from "./AudioVisualizer";

interface AvatarProps {
  visualState: VisualVoiceState;
  mood: VisualMood;
  isMuted: boolean;
  sampleVoiceMetrics: (scratchBins: Uint8Array<ArrayBuffer>) => {
    energy: number;
    vocalLow: number;
    vocalMid: number;
    vocalHigh: number;
  };
  onTapAvatar?: () => void;
}

const PORTRAIT_SRC = "/assets/aistudio/image_43938610.png";
const IMG_W = 1024;
const IMG_H = 796;

// Calibrated facial landmarks for /assets/aistudio/image_43938610.png
const LEFT_EYE = { cx: 440.3, cy: 285.4, rx: 28, ry: 15.5 };
const RIGHT_EYE = { cx: 581.5, cy: 285.0, rx: 28, ry: 15.5 };
const MOUTH = { cx: 511, seamY: 444, width: 82 };
const COLLAR_GEM = { cx: 503.1, cy: 648.5 };

const MOOD_GLOW_COLORS: Record<
  VisualMood,
  { eye: string; rim: string; border: string }
> = {
  violet: {
    eye: "192, 132, 252",
    rim: "rgba(168, 85, 247, 0.42)",
    border: "border-violet-400/35",
  },
  crimson: {
    eye: "244, 114, 182",
    rim: "rgba(244, 63, 94, 0.42)",
    border: "border-rose-400/35",
  },
  cyan: {
    eye: "103, 232, 249",
    rim: "rgba(34, 211, 238, 0.42)",
    border: "border-cyan-400/35",
  },
  amber: {
    eye: "251, 191, 36",
    rim: "rgba(245, 158, 11, 0.42)",
    border: "border-amber-400/35",
  },
};

export function Avatar({
  visualState,
  mood,
  isMuted,
  sampleVoiceMetrics,
  onTapAvatar,
}: AvatarProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<VisualVoiceState>(visualState);
  const moodRef = useRef<VisualMood>(mood);
  const mutedRef = useRef<boolean>(isMuted);
  const sampleRef = useRef(sampleVoiceMetrics);

  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const [imageReady, setImageReady] = useState(false);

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
    sampleRef.current = sampleVoiceMetrics;
  }, [sampleVoiceMetrics]);

  // Subtle pointer parallax on desktop
  useEffect(() => {
    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReducedMotion) return;

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const nx = (e.clientX / window.innerWidth - 0.5) * 2;
      const ny = (e.clientY / window.innerHeight - 0.5) * 2;
      setTilt({
        rx: -ny * 3.5,
        ry: nx * 4.5,
      });
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    return () => window.removeEventListener("pointermove", handlePointerMove);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    const img = new Image();
    img.src = PORTRAIT_SRC;

    const offscreen = document.createElement("canvas");
    offscreen.width = IMG_W;
    offscreen.height = IMG_H;
    const offCtx = offscreen.getContext("2d");

    let loaded = false;
    img.onload = () => {
      loaded = true;
      setImageReady(true);
      if (offCtx) {
        offCtx.drawImage(img, 0, 0, IMG_W, IMG_H);
      }
    };

    const scratchBins = new Uint8Array(new ArrayBuffer(128));
    let frameId = 0;
    let time = 0;
    let mouthOpen = 0;
    let smoothEnergy = 0;
    let blinkProgress = 0;
    let isBlinking = false;
    let nextBlinkTime = 2.4;
    let doubleBlinkQueued = false;

    const drawEyelidBlink = (
      eye: { cx: number; cy: number; rx: number; ry: number },
      closeAmount: number,
      isLeft: boolean
    ) => {
      if (closeAmount <= 0.02) return;
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(eye.cx, eye.cy, eye.rx, eye.ry, 0, 0, Math.PI * 2);
      ctx.clip();

      const lidTop = eye.cy - eye.ry - 2;
      const lidSpan = (eye.ry * 2 + 4) * closeAmount;

      const skinGrad = ctx.createLinearGradient(
        eye.cx,
        lidTop,
        eye.cx,
        lidTop + lidSpan
      );
      if (isLeft) {
        skinGrad.addColorStop(0, "rgba(182, 168, 186, 0.96)");
        skinGrad.addColorStop(0.75, "rgba(108, 86, 108, 0.96)");
        skinGrad.addColorStop(1, "rgba(22, 12, 28, 0.98)");
      } else {
        skinGrad.addColorStop(0, "rgba(116, 98, 122, 0.96)");
        skinGrad.addColorStop(0.75, "rgba(62, 46, 72, 0.96)");
        skinGrad.addColorStop(1, "rgba(16, 8, 22, 0.98)");
      }

      ctx.fillStyle = skinGrad;
      ctx.fillRect(eye.cx - eye.rx - 2, lidTop, eye.rx * 2 + 4, lidSpan);

      // Soft lash crease at bottom edge of descending eyelid
      ctx.strokeStyle = "rgba(18, 8, 26, 0.92)";
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.ellipse(
        eye.cx,
        lidTop + lidSpan - 1,
        eye.rx * 0.95,
        3.5,
        0,
        0,
        Math.PI
      );
      ctx.stroke();

      ctx.restore();
    };

    const drawEyeGlow = (
      eye: { cx: number; cy: number },
      intensity: number,
      gazeX: number,
      gazeY: number,
      eyeRgb: string,
      blinkClose: number
    ) => {
      if (blinkClose > 0.72) return;
      const vis = (1 - blinkClose) * intensity;
      ctx.save();
      ctx.globalCompositeOperation = "screen";

      const gx = eye.cx + gazeX;
      const gy = eye.cy + gazeY;
      const grad = ctx.createRadialGradient(gx, gy, 1.5, gx, gy, 24);
      grad.addColorStop(0, `rgba(245, 225, 255, ${0.42 * vis})`);
      grad.addColorStop(0.35, `rgba(${eyeRgb}, ${0.58 * vis})`);
      grad.addColorStop(1, `rgba(${eyeRgb}, 0)`);

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(gx, gy, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    let lastNow = performance.now();

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - lastNow) / 1000);
      lastNow = now;
      time += dt;

      if (!loaded || !offCtx) {
        frameId = requestAnimationFrame(render);
        return;
      }

      const st = stateRef.current;
      const glowTheme = MOOD_GLOW_COLORS[moodRef.current];
      const metrics = sampleRef.current(scratchBins);

      const activeEnergy =
        st === "listening" && mutedRef.current ? 0 : metrics.energy;
      smoothEnergy += (activeEnergy - smoothEnergy) * 0.24;

      // Audio-driven mouth opening only when speaking
      const targetMouth =
        st === "speaking"
          ? Math.min(
              1,
              metrics.vocalLow * 0.62 +
                metrics.vocalMid * 0.78 +
                (metrics.energy > 0.06
                  ? Math.abs(Math.sin(time * 14)) * 0.14
                  : 0)
            )
          : 0;
      mouthOpen += (targetMouth - mouthOpen) * (targetMouth > mouthOpen ? 0.42 : 0.28);

      // Natural blinking scheduler
      if (!prefersReducedMotion) {
        if (!isBlinking && time >= nextBlinkTime) {
          isBlinking = true;
          blinkProgress = 0;
        }
        if (isBlinking) {
          blinkProgress += dt / 0.17;
          if (blinkProgress >= 1) {
            isBlinking = false;
            blinkProgress = 0;
            if (!doubleBlinkQueued && Math.random() < 0.22) {
              doubleBlinkQueued = true;
              nextBlinkTime = time + 0.16;
            } else {
              doubleBlinkQueued = false;
              nextBlinkTime = time + 3.0 + Math.random() * 2.8;
            }
          }
        }
      }

      const blinkClose = isBlinking
        ? Math.sin(blinkProgress * Math.PI)
        : 0;

      // Breathing & subtle head float
      const breath = prefersReducedMotion ? 0 : Math.sin(time * 1.45);
      const bobY = breath * 2.8 + (st === "speaking" ? -smoothEnergy * 3.5 : 0);
      const hairSway = prefersReducedMotion
        ? 0
        : Math.sin(time * 1.15) * (st === "speaking" ? 4.2 : 2.4);

      ctx.clearRect(0, 0, IMG_W, IMG_H);

      // 1. Base portrait with subtle breathing rise
      ctx.save();
      ctx.translate(0, bobY);
      ctx.drawImage(offscreen, 0, 0, IMG_W, IMG_H);

      // Subtle flowing dark hair strand movement on outer flanks
      if (!prefersReducedMotion) {
        const sliceH = 28;
        for (let y = 260; y < 740; y += sliceH) {
          const factor = (y - 260) / 480;
          const dx = Math.sin(time * 1.35 + factor * 3.2) * hairSway * factor;
          // Left hair curtain
          ctx.drawImage(offscreen, 110, y, 250, sliceH, 110 + dx, y, 250, sliceH);
          // Right hair curtain
          ctx.drawImage(offscreen, 664, y, 250, sliceH, 664 + dx, y, 250, sliceH);
        }
      }

      // 2. Articulated Speaking Mouth & Jaw + Gentle Smile
      const jawDrop = mouthOpen * 12.5;
      const smileLift =
        st === "listening" || st === "speaking"
          ? 2.2 + smoothEnergy * 1.4
          : 1.0;

      if (jawDrop > 0.35) {
        // Draw shadowed oral cavity behind parted lips
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(
          MOUTH.cx,
          MOUTH.seamY + jawDrop * 0.42,
          MOUTH.width * 0.34,
          Math.max(2, jawDrop * 0.56),
          0,
          0,
          Math.PI * 2
        );
        ctx.clip();

        const cavityGrad = ctx.createRadialGradient(
          MOUTH.cx,
          MOUTH.seamY + jawDrop * 0.45,
          2,
          MOUTH.cx,
          MOUTH.seamY + jawDrop * 0.45,
          MOUTH.width * 0.42
        );
        cavityGrad.addColorStop(0, "#1c0512");
        cavityGrad.addColorStop(0.65, "#2b0b1d");
        cavityGrad.addColorStop(1, "#12040c");
        ctx.fillStyle = cavityGrad;
        ctx.fillRect(MOUTH.cx - 45, MOUTH.seamY - 6, 90, jawDrop + 20);

        // Soft upper teeth specular hint when opening wider
        if (jawDrop > 3.2) {
          ctx.fillStyle = `rgba(244, 234, 248, ${Math.min(
            0.68,
            (jawDrop - 3.2) / 10
          )})`;
          ctx.beginPath();
          ctx.ellipse(
            MOUTH.cx,
            MOUTH.seamY + 2.2,
            20,
            Math.min(4.2, jawDrop * 0.25),
            0,
            0,
            Math.PI
          );
          ctx.fill();
        }
        ctx.restore();

        // Draw articulated lower lip & chin slice from source image shifted downward
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(458, MOUTH.seamY + jawDrop * 0.15);
        ctx.quadraticCurveTo(
          MOUTH.cx,
          MOUTH.seamY + jawDrop * 0.35,
          564,
          MOUTH.seamY + jawDrop * 0.15
        );
        ctx.lineTo(576, 526);
        ctx.quadraticCurveTo(MOUTH.cx, 548, 446, 526);
        ctx.closePath();
        ctx.clip();

        ctx.drawImage(
          offscreen,
          444,
          MOUTH.seamY - 1,
          134,
          104,
          444,
          MOUTH.seamY - 1 + jawDrop,
          134,
          104
        );
        ctx.restore();
      }

      // Subtle natural smile corner uplift & lip sheen
      if (smileLift > 0.5) {
        ctx.save();
        ctx.globalCompositeOperation = "soft-light";
        ctx.strokeStyle = `rgba(255, 195, 220, ${0.14 + mouthOpen * 0.15})`;
        ctx.lineWidth = 2;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(476, 444);
        ctx.quadraticCurveTo(470, 443 - smileLift, 466, 440 - smileLift);
        ctx.moveTo(546, 444);
        ctx.quadraticCurveTo(552, 443 - smileLift, 556, 440 - smileLift);
        ctx.stroke();
        ctx.restore();
      }

      // 3. Glowing Purple Eyes + Attentive Gaze Micro-Motion
      const gazeX = prefersReducedMotion
        ? 0
        : st === "listening"
          ? Math.sin(time * 0.9) * 1.4
          : st === "speaking"
            ? Math.sin(time * 1.6) * 1.8
            : Math.sin(time * 0.55) * 0.8;
      const gazeY = prefersReducedMotion
        ? 0
        : st === "listening"
          ? -0.8
          : Math.cos(time * 0.7) * 0.6;

      const eyeGlowIntensity =
        st === "speaking"
          ? 0.78 + smoothEnergy * 0.55
          : st === "listening"
            ? 0.65 + smoothEnergy * 0.45
            : st === "connecting"
              ? 0.7 + Math.sin(time * 5) * 0.25
              : 0.45 + Math.sin(time * 1.4) * 0.1;

      const eyeColor =
        st === "listening" ? "147, 157, 255" : glowTheme.eye;

      drawEyeGlow(LEFT_EYE, eyeGlowIntensity, gazeX, gazeY, eyeColor, blinkClose);
      drawEyeGlow(RIGHT_EYE, eyeGlowIntensity, gazeX, gazeY, eyeColor, blinkClose);

      // 4. Natural Blinking Eyelids
      drawEyelidBlink(LEFT_EYE, blinkClose, true);
      drawEyelidBlink(RIGHT_EYE, blinkClose, false);

      // 5. Collar Core Luminescence
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      const corePulse =
        st === "speaking"
          ? 0.5 + smoothEnergy * 0.6
          : st === "connecting"
            ? 0.45 + Math.sin(time * 6) * 0.28
            : 0.28 + Math.sin(time * 1.6) * 0.12;
      const coreGrad = ctx.createRadialGradient(
        COLLAR_GEM.cx,
        COLLAR_GEM.cy,
        4,
        COLLAR_GEM.cx,
        COLLAR_GEM.cy,
        74
      );
      coreGrad.addColorStop(0, `rgba(244, 114, 182, ${corePulse * 0.65})`);
      coreGrad.addColorStop(0.45, `rgba(${glowTheme.eye}, ${corePulse * 0.48})`);
      coreGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(COLLAR_GEM.cx, COLLAR_GEM.cy, 74, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.restore();

      frameId = requestAnimationFrame(render);
    };

    frameId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(frameId);
    };
  }, []);

  const glowTheme = MOOD_GLOW_COLORS[mood];

  const stateMotion =
    visualState === "listening"
      ? { scale: 1.025, rotateZ: 1.5, y: -2 }
      : visualState === "speaking"
        ? { scale: 1.035, rotateZ: -0.8, y: -4 }
        : visualState === "connecting"
          ? { scale: 1.01, rotateZ: 0, y: 0 }
          : { scale: 1, rotateZ: 0, y: 0 };

  return (
    <motion.div
      onClick={onTapAvatar}
      animate={{
        scale: stateMotion.scale,
        rotateZ: stateMotion.rotateZ,
        y: stateMotion.y,
        rotateX: tilt.rx,
        rotateY: tilt.ry,
      }}
      transition={{ type: "spring", stiffness: 90, damping: 18 }}
      style={{ perspective: 1100, transformStyle: "preserve-3d" }}
      className={`relative z-10 flex items-center justify-center ${
        onTapAvatar ? "cursor-pointer" : ""
      }`}
    >
      {/* Outer Glassmorphic Holographic Portrait Frame */}
      <div
        className={`relative h-[228px] w-[228px] overflow-hidden rounded-full border bg-[#07050f] transition-colors duration-500 sm:h-[296px] sm:w-[296px] md:h-[332px] md:w-[332px] ${glowTheme.border}`}
        style={{
          boxShadow:
            visualState === "speaking"
              ? `0 0 75px -10px ${glowTheme.rim}, inset 0 0 38px rgba(168, 85, 247, 0.25)`
              : visualState === "listening"
                ? `0 0 60px -12px rgba(129, 140, 248, 0.55), inset 0 0 32px rgba(129, 140, 248, 0.2)`
                : `0 0 46px -14px ${glowTheme.rim}, inset 0 0 26px rgba(139, 92, 246, 0.14)`,
        }}
      >
        <canvas
          ref={canvasRef}
          width={IMG_W}
          height={IMG_H}
          aria-label="Zoya AI animated female avatar"
          className={`h-full w-full object-cover object-center scale-[1.06] transition-opacity duration-500 ${
            imageReady ? "opacity-100" : "opacity-0"
          }`}
        />

        {/* Soft Vignette Rim Integration */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-full"
          style={{
            background:
              "radial-gradient(circle at 50% 44%, rgba(5,4,10,0) 56%, rgba(5,4,10,0.48) 82%, rgba(5,4,10,0.92) 100%)",
          }}
        />
      </div>
    </motion.div>
  );
}
