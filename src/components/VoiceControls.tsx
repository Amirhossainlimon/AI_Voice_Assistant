import { motion } from "framer-motion";
import {
  Mic,
  MicOff,
  Palette,
  PhoneOff,
  RotateCcw,
  Volume2,
} from "lucide-react";
import { VisualMood } from "../tools/browserTools";
import { VisualVoiceState } from "./AudioVisualizer";

interface VoiceControlsProps {
  visualState: VisualVoiceState;
  isMuted: boolean;
  mood: VisualMood;
  onPrimaryAction: () => void;
  onToggleMute: () => void;
  onStopSession: () => void;
  onCycleMood: () => void;
}

const MOOD_BUTTON_STYLES: Record<
  VisualMood,
  {
    primaryGradient: string;
    primaryShadow: string;
    ringBorder: string;
  }
> = {
  violet: {
    primaryGradient: "from-violet-600 via-purple-500 to-fuchsia-500",
    primaryShadow: "0 0 42px -4px rgba(168, 85, 247, 0.78)",
    ringBorder: "border-violet-400/40",
  },
  crimson: {
    primaryGradient: "from-rose-600 via-pink-500 to-fuchsia-500",
    primaryShadow: "0 0 42px -4px rgba(244, 63, 94, 0.78)",
    ringBorder: "border-rose-400/40",
  },
  cyan: {
    primaryGradient: "from-cyan-500 via-sky-500 to-violet-500",
    primaryShadow: "0 0 42px -4px rgba(56, 189, 248, 0.75)",
    ringBorder: "border-cyan-400/40",
  },
  amber: {
    primaryGradient: "from-amber-500 via-orange-500 to-fuchsia-500",
    primaryShadow: "0 0 42px -4px rgba(245, 158, 11, 0.72)",
    ringBorder: "border-amber-400/40",
  },
};

export function VoiceControls({
  visualState,
  isMuted,
  mood,
  onPrimaryAction,
  onToggleMute,
  onStopSession,
  onCycleMood,
}: VoiceControlsProps) {
  const isLive =
    visualState === "listening" ||
    visualState === "thinking" ||
    visualState === "speaking";
  const isConnecting = visualState === "connecting";
  const isDisconnected = visualState === "disconnected";
  const style = MOOD_BUTTON_STYLES[mood];

  const primaryLabel =
    visualState === "idle" || visualState === "standby"
      ? "Start voice session with Zoya"
      : isDisconnected
        ? "Reconnect voice session with Zoya"
        : isConnecting
          ? "Cancel connection"
          : visualState === "thinking"
            ? "Zoya is executing command"
            : visualState === "speaking"
              ? "Interrupt Zoya"
              : isMuted
                ? "Unmute microphone"
                : "Mute microphone";

  const actionCaption =
    visualState === "standby"
      ? 'Say "Hey Zoya" or tap to speak'
      : visualState === "idle"
        ? "Tap to speak"
        : isDisconnected
          ? "Tap to reconnect"
          : isConnecting
            ? "Connecting…"
            : visualState === "thinking"
              ? "Thinking…"
              : visualState === "speaking"
                ? "Tap to interrupt"
                : isMuted
                  ? "Mic muted"
                  : "Listening live";

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex items-center justify-center gap-5 rounded-3xl border border-white/10 bg-white/[0.04] px-5 py-3 backdrop-blur-xl shadow-[0_16px_48px_rgba(0,0,0,0.55)]">
        {/* Left Control: Mute (when live) or Ambient Mood Lighting */}
        {isLive ? (
          <motion.button
            type="button"
            whileTap={{ scale: 0.93 }}
            onClick={onToggleMute}
            aria-label={isMuted ? "Unmute microphone" : "Mute microphone"}
            className={`flex h-12 w-12 cursor-pointer items-center justify-center rounded-2xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 ${
              isMuted
                ? "border-pink-400/50 bg-pink-500/20 text-pink-200"
                : "border-white/10 bg-white/[0.06] text-violet-100 hover:bg-white/12"
            }`}
          >
            {isMuted ? (
              <MicOff className="h-5 w-5" />
            ) : (
              <Mic className="h-5 w-5" />
            )}
          </motion.button>
        ) : (
          <motion.button
            type="button"
            whileTap={{ scale: 0.93 }}
            onClick={onCycleMood}
            aria-label={`Change ambient lighting mood (current: ${mood})`}
            title={`Ambient mood: ${mood}`}
            className="flex h-12 w-12 cursor-pointer items-center justify-center rounded-2xl border border-white/10 bg-white/[0.06] text-violet-200 transition-colors hover:bg-white/12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300"
          >
            <Palette className="h-5 w-5" />
          </motion.button>
        )}

        {/* Center Large Glowing Circular Mic / Power / Reconnect Button */}
        <div className="relative flex items-center justify-center">
          {(isLive || isConnecting || visualState === "standby") && (
            <motion.span
              aria-hidden="true"
              animate={
                isConnecting || visualState === "thinking"
                  ? { rotate: 360 }
                  : visualState === "standby"
                    ? { scale: [1, 1.1, 1], opacity: [0.42, 0.16, 0.42] }
                    : { scale: [1, 1.14, 1], opacity: [0.55, 0.25, 0.55] }
              }
              transition={
                isConnecting || visualState === "thinking"
                  ? { repeat: Infinity, duration: 1.4, ease: "linear" }
                  : { repeat: Infinity, duration: visualState === "standby" ? 2.8 : 2.2, ease: "easeInOut" }
              }
              className={`pointer-events-none absolute -inset-2 rounded-full border ${
                isConnecting || visualState === "thinking"
                  ? "border-t-pink-400 border-r-violet-400 border-b-transparent border-l-transparent border-2"
                  : visualState === "standby"
                    ? "border-emerald-400/45"
                    : style.ringBorder
              }`}
            />
          )}

          <motion.button
            type="button"
            whileHover={{ scale: 1.04 }}
            whileTap={{ scale: 0.94 }}
            onClick={onPrimaryAction}
            aria-label={primaryLabel}
            style={{
              boxShadow:
                isMuted && visualState === "listening"
                  ? "0 0 24px -6px rgba(244, 114, 182, 0.45)"
                  : visualState === "standby"
                    ? "0 0 36px -6px rgba(52, 211, 153, 0.5)"
                    : style.primaryShadow,
            }}
            className={`relative flex h-[70px] w-[70px] cursor-pointer items-center justify-center rounded-full bg-gradient-to-br text-white transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-4 focus-visible:ring-offset-[#05040a] sm:h-[76px] sm:w-[76px] ${
              isMuted && visualState === "listening"
                ? "from-zinc-800 via-zinc-700 to-zinc-800 border border-pink-400/40"
                : style.primaryGradient
            }`}
          >
            {isConnecting || visualState === "thinking" ? (
              <span
                className="h-7 w-7 rounded-full border-2 border-white/30 border-t-white animate-spin"
                aria-hidden="true"
              />
            ) : isDisconnected ? (
              <RotateCcw className="h-7 w-7" strokeWidth={2} />
            ) : visualState === "speaking" ? (
              <Volume2 className="h-7 w-7" strokeWidth={2} />
            ) : isMuted ? (
              <MicOff className="h-7 w-7 text-pink-200" strokeWidth={2} />
            ) : (
              <Mic className="h-7 w-7" strokeWidth={2} />
            )}
          </motion.button>
        </div>

        {/* Right Control: End Session (when live/connecting) or Mood Cycle / Voice Note */}
        {isLive || isConnecting ? (
          <motion.button
            type="button"
            whileTap={{ scale: 0.93 }}
            onClick={onStopSession}
            aria-label="End voice conversation"
            className="flex h-12 w-12 cursor-pointer items-center justify-center rounded-2xl border border-rose-500/35 bg-rose-500/18 text-rose-200 transition-colors hover:bg-rose-500/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
          >
            <PhoneOff className="h-5 w-5" />
          </motion.button>
        ) : (
          <motion.button
            type="button"
            whileTap={{ scale: 0.93 }}
            onClick={onCycleMood}
            aria-label="Shift lighting glow"
            className="flex h-12 w-12 cursor-pointer items-center justify-center rounded-2xl border border-white/10 bg-white/[0.06] transition-colors hover:bg-white/12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300"
          >
            <span
              className={`h-3.5 w-3.5 rounded-full bg-gradient-to-tr ${style.primaryGradient}`}
              aria-hidden="true"
            />
          </motion.button>
        )}
      </div>

      <span className="text-xs font-medium tracking-wide text-violet-200/75">
        {actionCaption}
      </span>
    </div>
  );
}
