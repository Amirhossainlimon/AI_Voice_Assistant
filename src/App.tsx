import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ExternalLink, Link2, MicOff, Sparkles, X } from "lucide-react";
import { AudioVisualizer, VisualVoiceState } from "./components/AudioVisualizer";
import { Avatar } from "./components/Avatar";
import { VoiceControls } from "./components/VoiceControls";
import {
  LiveSession,
  SessionState,
  VoicePreset,
} from "./live/LiveSession";
import {
  hasLinkedAutoTab,
  linkAutoTab,
  openUrlAutomatically,
  ToolActionEvent,
  VisualMood,
} from "./tools/browserTools";

const VOICE_OPTIONS: Array<{ id: VoicePreset; label: string }> = [
  { id: "Aoede", label: "Aoede" },
  { id: "Zephyr", label: "Zephyr" },
  { id: "Kore", label: "Kore" },
  { id: "Leda", label: "Leda" },
];

const MOOD_ORDER: VisualMood[] = ["violet", "crimson", "cyan", "amber"];

const AMBIENT_BACKGROUNDS: Record<VisualMood, string> = {
  violet:
    "radial-gradient(circle at 50% 44%, rgba(139, 92, 246, 0.22) 0%, rgba(192, 38, 211, 0.08) 34%, rgba(5, 4, 10, 0) 70%)",
  crimson:
    "radial-gradient(circle at 50% 44%, rgba(244, 63, 94, 0.2) 0%, rgba(168, 85, 247, 0.09) 34%, rgba(5, 4, 10, 0) 70%)",
  cyan:
    "radial-gradient(circle at 50% 44%, rgba(56, 189, 248, 0.2) 0%, rgba(139, 92, 246, 0.09) 34%, rgba(5, 4, 10, 0) 70%)",
  amber:
    "radial-gradient(circle at 50% 44%, rgba(245, 158, 11, 0.18) 0%, rgba(168, 85, 247, 0.08) 34%, rgba(5, 4, 10, 0) 70%)",
};

function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function App() {
  const [sessionState, setSessionState] =
    useState<SessionState>("disconnected");
  const [hasConnectedOnce, setHasConnectedOnce] = useState(false);
  const [voice, setVoice] = useState<VoicePreset>("Aoede");
  const [mood, setMood] = useState<VisualMood>("violet");
  const [isMuted, setIsMuted] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [latestAction, setLatestAction] = useState<ToolActionEvent | null>(
    null
  );
  const [autoTabLinked, setAutoTabLinked] = useState(false);

  const sessionRef = useRef<LiveSession | null>(null);
  const actionTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const session = new LiveSession({
      onStateChange: (nextState) => {
        setSessionState(nextState);
        if (nextState === "listening" || nextState === "speaking") {
          setHasConnectedOnce(true);
        }
        if (nextState === "disconnected") {
          setIsMuted(false);
          setElapsedSeconds(0);
        }
      },
      onError: (msg) => {
        setErrorMessage(msg);
      },
      onMoodChange: (nextMood) => {
        setMood(nextMood);
      },
      onToolAction: (event) => {
        setLatestAction(event);
        setAutoTabLinked(hasLinkedAutoTab());
        if (actionTimerRef.current) {
          window.clearTimeout(actionTimerRef.current);
        }
        actionTimerRef.current = window.setTimeout(() => {
          setLatestAction(null);
        }, event.popupBlocked ? 14000 : 6000);
      },
      onControlVoice: (action) => {
        if (action === "mute") {
          setIsMuted(true);
          sessionRef.current?.setMuted(true);
        } else if (action === "unmute") {
          setIsMuted(false);
          sessionRef.current?.setMuted(false);
        } else if (action === "disconnect") {
          window.setTimeout(() => {
            void sessionRef.current?.disconnect();
          }, 1800);
        }
      },
    });

    sessionRef.current = session;

    return () => {
      if (actionTimerRef.current) {
        window.clearTimeout(actionTimerRef.current);
      }
      void session.disconnect();
    };
  }, []);

  useEffect(() => {
    if (sessionState !== "listening" && sessionState !== "speaking") {
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sessionState]);

  const sampleSpectrum = useCallback((bins: Uint8Array<ArrayBuffer>) => {
    return sessionRef.current?.sampleSpectrum(bins) ?? 0;
  }, []);

  const sampleVoiceMetrics = useCallback((bins: Uint8Array<ArrayBuffer>) => {
    return (
      sessionRef.current?.sampleVoiceMetrics(bins) ?? {
        energy: 0,
        vocalLow: 0,
        vocalMid: 0,
        vocalHigh: 0,
      }
    );
  }, []);

  const visualState: VisualVoiceState =
    sessionState === "disconnected"
      ? hasConnectedOnce
        ? "disconnected"
        : "idle"
      : sessionState;

  const isLive = sessionState === "listening" || sessionState === "speaking";

  const handlePrimaryAction = async () => {
    const session = sessionRef.current;
    if (!session) return;

    if (sessionState === "disconnected") {
      await session.connect(voice);
      return;
    }

    if (sessionState === "connecting") {
      await session.disconnect();
      return;
    }

    if (sessionState === "speaking") {
      session.interruptSpeaking();
      return;
    }

    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    session.setMuted(nextMuted);
  };

  const handleToggleMute = () => {
    const session = sessionRef.current;
    if (!session || !isLive) return;
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    session.setMuted(nextMuted);
  };

  const handleStopSession = async () => {
    await sessionRef.current?.disconnect();
  };

  const handleCycleMood = () => {
    const idx = MOOD_ORDER.indexOf(mood);
    setMood(MOOD_ORDER[(idx + 1) % MOOD_ORDER.length]);
  };

  const handleLinkAutoTab = (pendingUrl?: string) => {
    const linked = linkAutoTab();
    setAutoTabLinked(linked);
    if (linked && pendingUrl) {
      openUrlAutomatically(pendingUrl);
      setLatestAction(null);
    }
  };

  const statusText =
    visualState === "idle"
      ? "Ready"
      : visualState === "disconnected"
        ? "Disconnected"
        : visualState === "connecting"
          ? "Connecting"
          : visualState === "speaking"
            ? "Speaking"
            : isMuted
              ? "Muted"
              : "Listening";

  const statusTone =
    visualState === "speaking"
      ? "text-fuchsia-300"
      : visualState === "listening"
        ? isMuted
          ? "text-pink-300"
          : "text-indigo-300"
        : visualState === "connecting"
          ? "text-violet-300"
          : "text-violet-200/70";

  return (
    <div
      className="relative flex h-[100dvh] w-full flex-col justify-between overflow-hidden bg-[#05040a] text-[#F5F2FF] select-none transition-all duration-700"
      style={{ backgroundImage: AMBIENT_BACKGROUNDS[mood] }}
    >
      {/* Audio-Reactive Backdrop & Sound Wave Stage */}
      <AudioVisualizer
        visualState={visualState}
        mood={mood}
        isMuted={isMuted}
        sampleSpectrum={sampleSpectrum}
      />

      {/* Top Bar: Zoya AI Branding + Compact Status & Voice Selector */}
      <header className="relative z-20 mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 pt-4 pb-1 sm:px-8 sm:pt-6">
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <span className="font-display text-lg font-semibold tracking-tight text-white sm:text-xl">
            Zoya{" "}
            <span className="bg-gradient-to-r from-violet-400 to-pink-400 bg-clip-text text-transparent">
              AI
            </span>
          </span>
          {isLive && (
            <span className="flex items-center gap-2 text-xs text-violet-200/75 font-mono-tabular">
              <span
                className="h-1.5 w-1.5 rounded-full bg-violet-400"
                aria-hidden="true"
              />
              {formatDuration(elapsedSeconds)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleLinkAutoTab()}
            title="Link a dedicated browser tab so voice commands open automatically even if pop-ups are restricted"
            className={`inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 backdrop-blur-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 ${
              autoTabLinked
                ? "border-violet-400/45 bg-violet-500/20 text-violet-100"
                : "border-white/10 bg-white/[0.04] text-violet-200/75 hover:bg-white/10 hover:text-white"
            }`}
          >
            <Link2 className="h-3.5 w-3.5" />
            <span>{autoTabLinked ? "Auto-Tab On" : "Auto-Tab"}</span>
          </button>

          {/* Voice Timbre Switcher */}
          <div
            className="hidden sm:flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-1 backdrop-blur-md"
            role="group"
            aria-label="Zoya voice tone"
          >
            {VOICE_OPTIONS.map((option) => {
              const active = voice === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  disabled={sessionState !== "disconnected"}
                  onClick={() => setVoice(option.id)}
                  className={`min-h-[32px] rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 ${
                    active
                      ? "bg-violet-500/25 text-white"
                      : "text-violet-200/55 hover:text-white"
                  } ${
                    sessionState !== "disconnected"
                      ? "cursor-not-allowed opacity-60"
                      : "cursor-pointer"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Center Stage: Brand Identity + Animated Avatar + Live Status */}
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-5">
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="mb-4 flex flex-col items-center text-center sm:mb-6"
        >
          <h1 className="font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            Zoya
          </h1>
          <p className="mt-1 text-xs tracking-wide text-violet-200/65 sm:text-sm">
            Your voice. Your world. Your Zoya.
          </p>
        </motion.div>

        <Avatar
          visualState={visualState}
          mood={mood}
          isMuted={isMuted}
          sampleVoiceMetrics={sampleVoiceMetrics}
          onTapAvatar={handlePrimaryAction}
        />

        {/* Real-Time Status Indicator */}
        <motion.div
          key={statusText}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          aria-live="polite"
          className="mt-5 flex items-center gap-2 text-center sm:mt-6"
        >
          <span className={`text-sm font-medium tracking-wide ${statusTone}`}>
            {statusText}
          </span>
        </motion.div>
      </main>

      {/* Bottom Ergonomic Controls + Tool Action Feedback */}
      <footer className="relative z-20 mx-auto flex w-full max-w-xl flex-col items-center gap-3 px-5 pb-6 pt-1 sm:pb-8">
        <AnimatePresence>
          {errorMessage && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              role="alert"
              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-rose-500/35 bg-rose-950/60 px-4 py-2.5 text-sm text-rose-100 backdrop-blur-xl"
            >
              <span className="leading-snug">{errorMessage}</span>
              <button
                type="button"
                onClick={() => setErrorMessage(null)}
                aria-label="Dismiss error"
                className="flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-xl text-rose-200 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {latestAction && (
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.98 }}
              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-violet-400/20 bg-[#110d20]/85 px-4 py-2.5 backdrop-blur-xl"
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-500/20 text-violet-200">
                  {latestAction.name === "copyToClipboard" ? (
                    <Check className="h-4 w-4" />
                  ) : latestAction.name === "setVisualMood" ? (
                    <Sparkles className="h-4 w-4" />
                  ) : latestAction.name === "controlVoice" ? (
                    <MicOff className="h-4 w-4" />
                  ) : (
                    <ExternalLink className="h-4 w-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-white">
                    {latestAction.label}
                  </p>
                  {latestAction.detail && (
                    <p className="truncate text-xs text-violet-200/60">
                      {latestAction.detail}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {latestAction.popupBlocked && latestAction.url && (
                  <button
                    type="button"
                    onClick={() => handleLinkAutoTab(latestAction.url)}
                    className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-violet-400/35 bg-violet-500/20 px-3 py-2 text-xs font-medium text-violet-100 transition-colors hover:bg-violet-500/35 whitespace-nowrap"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    Auto-Tabs
                  </button>
                )}
                {latestAction.url && (
                  <a
                    href={latestAction.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-violet-500/30 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-violet-500/45 whitespace-nowrap"
                  >
                    Open
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setLatestAction(null)}
                  aria-label="Dismiss action"
                  className="flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl text-violet-200/60 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <VoiceControls
          visualState={visualState}
          isMuted={isMuted}
          mood={mood}
          onPrimaryAction={handlePrimaryAction}
          onToggleMute={handleToggleMute}
          onStopSession={handleStopSession}
          onCycleMood={handleCycleMood}
        />
      </footer>
    </div>
  );
}
