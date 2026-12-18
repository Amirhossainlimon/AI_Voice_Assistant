import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Bell,
  Brain,
  Check,
  Clock,
  ExternalLink,
  Globe,
  Link2,
  MicOff,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { playTimerChime } from "./audio/AudioStreamer";
import { AudioVisualizer, VisualVoiceState } from "./components/AudioVisualizer";
import { Avatar } from "./components/Avatar";
import { VoiceControls } from "./components/VoiceControls";
import { DrawerTab, ZoyaDrawer } from "./components/ZoyaDrawer";
import {
  LiveSession,
  SessionState,
  VoicePreset,
} from "./live/LiveSession";
import {
  applyMemoryFact,
  formatCountdown,
  loadZoyaLinks,
  loadZoyaMemory,
  loadZoyaTimers,
  recordZoyaLink,
  removeMemoryFact,
  saveZoyaLinks,
  saveZoyaMemory,
  saveZoyaTimers,
  TimerKind,
  ZoyaLinkItem,
  ZoyaMemoryProfile,
  ZoyaTimerItem,
  ZoyaVibeMode,
} from "./storage/zoyaStore";
import {
  hasLinkedAutoTab,
  linkAutoTab,
  openUrlAutomatically,
  ToolActionEvent,
  VisualMood,
} from "./tools/browserTools";

const VIBE_OPTIONS: Array<{ id: ZoyaVibeMode; label: string }> = [
  { id: "playful", label: "Playful" },
  { id: "sassy", label: "Sassy" },
  { id: "caring", label: "Caring" },
];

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
  const [memory, setMemory] = useState<ZoyaMemoryProfile>(() => loadZoyaMemory());
  const [timers, setTimers] = useState<ZoyaTimerItem[]>(() => loadZoyaTimers());
  const [links, setLinks] = useState<ZoyaLinkItem[]>(() => loadZoyaLinks());
  const [mood, setMood] = useState<VisualMood>("violet");
  const [isMuted, setIsMuted] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [latestAction, setLatestAction] = useState<ToolActionEvent | null>(
    null
  );
  const [autoTabLinked, setAutoTabLinked] = useState(() => hasLinkedAutoTab());
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("links");

  const sessionRef = useRef<LiveSession | null>(null);
  const actionTimerRef = useRef<number | null>(null);
  const memoryRef = useRef<ZoyaMemoryProfile>(memory);
  const timersRef = useRef<ZoyaTimerItem[]>(timers);
  const sessionStateRef = useRef<SessionState>(sessionState);

  useEffect(() => {
    memoryRef.current = memory;
    saveZoyaMemory(memory);
  }, [memory]);

  useEffect(() => {
    timersRef.current = timers;
    saveZoyaTimers(timers);
  }, [timers]);

  useEffect(() => {
    sessionStateRef.current = sessionState;
  }, [sessionState]);

  const showActionBanner = useCallback((event: ToolActionEvent) => {
    setLatestAction(event);
    setAutoTabLinked(hasLinkedAutoTab());
    if (actionTimerRef.current) {
      window.clearTimeout(actionTimerRef.current);
    }
    actionTimerRef.current = window.setTimeout(() => {
      setLatestAction(null);
    }, event.popupBlocked ? 14000 : 6000);
  }, []);

  const createTimer = useCallback(
    (params: {
      kind: TimerKind;
      label: string;
      durationSeconds: number;
      targetEpochMs: number;
    }): ZoyaTimerItem => {
      const item: ZoyaTimerItem = {
        id: `tmr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        kind: params.kind,
        label: params.label,
        durationSeconds: params.durationSeconds,
        remainingSeconds: params.durationSeconds,
        targetEpochMs: params.targetEpochMs,
        status: "running",
        createdAt: Date.now(),
      };
      setTimers((prev) => [item, ...prev].slice(0, 20));
      return item;
    },
    []
  );

  const manageTimersFromTool = useCallback(
    (
      action: "list" | "cancel" | "pause" | "resume" | "dismiss",
      labelOrId?: string
    ): Record<string, unknown> => {
      const current = timersRef.current;
      const needle = labelOrId?.toLowerCase().trim() ?? "";

      if (action === "list") {
        return {
          success: true,
          timers: current.map((t) => ({
            id: t.id,
            kind: t.kind,
            label: t.label,
            status: t.status,
            remainingSeconds: t.remainingSeconds,
          })),
        };
      }

      const matchesTarget = (t: ZoyaTimerItem) =>
        !needle ||
        needle === "all" ||
        t.id === labelOrId ||
        t.label.toLowerCase().includes(needle);

      let affected = 0;
      const now = Date.now();
      let updated: ZoyaTimerItem[];

      if (action === "cancel" || action === "dismiss") {
        updated = current.filter((t) => {
          const hit = matchesTarget(t);
          if (hit) affected++;
          return !hit;
        });
      } else if (action === "pause") {
        updated = current.map((t) => {
          if (t.status === "running" && matchesTarget(t)) {
            affected++;
            return {
              ...t,
              status: "paused" as const,
              targetEpochMs: null,
            };
          }
          return t;
        });
      } else {
        updated = current.map((t) => {
          if (t.status === "paused" && matchesTarget(t)) {
            affected++;
            return {
              ...t,
              status: "running" as const,
              targetEpochMs: now + t.remainingSeconds * 1000,
            };
          }
          return t;
        });
      }

      setTimers(updated);
      return { success: true, action, affected };
    },
    []
  );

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
      onToolAction: showActionBanner,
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
      onRememberFact: (category, value) => {
        setMemory((prev) => applyMemoryFact(prev, category, value));
      },
      onForgetFact: (keyword) => {
        const result = removeMemoryFact(memoryRef.current, keyword);
        setMemory(result.memory);
        return result.removedCount;
      },
      onVibeChange: (vibe) => {
        setMemory((prev) => ({ ...prev, vibeMode: vibe }));
      },
      onSetTimer: createTimer,
      onManageTimer: manageTimersFromTool,
      onRecordLink: (entry) => {
        setLinks((prev) => recordZoyaLink(prev, entry));
      },
      onLiveInfo: (info) => {
        const topSource = info.sources[0];
        for (const src of info.sources) {
          setLinks((prev) =>
            recordZoyaLink(prev, {
              title: src.title,
              subtitle: `Live ${info.category} · ${info.query}`,
              url: src.url,
              platform: "Web",
            })
          );
        }
        showActionBanner({
          id: `live_${Date.now()}`,
          name: "lookupLiveInfo",
          label: `Live ${info.category}: ${info.query}`,
          detail: topSource ? `Source: ${topSource.title}` : "Grounded via Google Search",
          url: topSource?.url,
          autoOpened: true,
          timestamp: Date.now(),
        });
      },
    });

    sessionRef.current = session;

    return () => {
      if (actionTimerRef.current) {
        window.clearTimeout(actionTimerRef.current);
      }
      void session.disconnect();
    };
  }, [createTimer, manageTimersFromTool, showActionBanner]);

  // Call duration timer
  useEffect(() => {
    if (sessionState !== "listening" && sessionState !== "speaking") {
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sessionState]);

  // Live countdown ticker for timers, alarms & focus reminders
  useEffect(() => {
    const tick = window.setInterval(() => {
      const current = timersRef.current;
      const hasRunning = current.some((t) => t.status === "running");
      if (!hasRunning) return;

      const now = Date.now();
      const newlyRinging: ZoyaTimerItem[] = [];

      const next = current.map((t) => {
        if (t.status !== "running" || !t.targetEpochMs) return t;
        const rem = Math.max(0, Math.ceil((t.targetEpochMs - now) / 1000));
        if (rem <= 0) {
          const finished: ZoyaTimerItem = {
            ...t,
            remainingSeconds: 0,
            status: "ringing",
          };
          newlyRinging.push(finished);
          return finished;
        }
        if (rem !== t.remainingSeconds) {
          return { ...t, remainingSeconds: rem };
        }
        return t;
      });

      if (newlyRinging.length > 0) {
        playTimerChime();
        for (const item of newlyRinging) {
          const stateNow = sessionStateRef.current;
          if (stateNow === "listening" || stateNow === "speaking") {
            sessionRef.current?.notifyTimerAlert(item.kind, item.label);
          }
        }
      }

      setTimers(next);
    }, 1000);

    return () => window.clearInterval(tick);
  }, []);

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
      await session.connect(memory.voice, memory.vibeMode, memory);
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

  const handleChangeVibe = (nextVibe: ZoyaVibeMode) => {
    setMemory((prev) => ({ ...prev, vibeMode: nextVibe }));
    sessionRef.current?.setVibe(nextVibe);
  };

  const handleChangeVoice = (nextVoice: VoicePreset) => {
    setMemory((prev) => ({ ...prev, voice: nextVoice }));
  };

  const handleQuickTimer = (
    kind: "timer" | "focus",
    label: string,
    seconds: number
  ) => {
    createTimer({
      kind,
      label,
      durationSeconds: seconds,
      targetEpochMs: Date.now() + seconds * 1000,
    });
  };

  const handleTogglePauseTimer = (id: string) => {
    const now = Date.now();
    setTimers((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        if (t.status === "running") {
          return { ...t, status: "paused", targetEpochMs: null };
        }
        if (t.status === "paused") {
          return {
            ...t,
            status: "running",
            targetEpochMs: now + t.remainingSeconds * 1000,
          };
        }
        return t;
      })
    );
  };

  const handleDismissOrDeleteTimer = (id: string) => {
    setTimers((prev) => prev.filter((t) => t.id !== id));
  };

  const handleSnoozeTimer = (id: string) => {
    const now = Date.now();
    setTimers((prev) =>
      prev.map((t) =>
        t.id === id
          ? {
              ...t,
              status: "running",
              durationSeconds: 300,
              remainingSeconds: 300,
              targetEpochMs: now + 300 * 1000,
            }
          : t
      )
    );
  };

  const activeRunningTimer = timers.find((t) => t.status === "running");
  const ringingTimers = timers.filter((t) => t.status === "ringing");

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

      {/* Top Bar: Zoya AI Branding + Active Timer + Vibe Mode + Hub */}
      <header className="relative z-20 mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 pt-4 pb-1 sm:px-8 sm:pt-6">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <span className="font-display text-lg font-semibold tracking-tight text-white sm:text-xl">
            Zoya{" "}
            <span className="bg-gradient-to-r from-violet-400 to-pink-400 bg-clip-text text-transparent">
              AI
            </span>
          </span>
          {isLive && (
            <span className="flex items-center gap-1.5 text-xs text-violet-200/75 font-mono-tabular">
              <span
                className="h-1.5 w-1.5 rounded-full bg-violet-400"
                aria-hidden="true"
              />
              {formatDuration(elapsedSeconds)}
            </span>
          )}
          {activeRunningTimer && (
            <button
              type="button"
              onClick={() => {
                setDrawerTab("timers");
                setDrawerOpen(true);
              }}
              className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-violet-400/30 bg-violet-500/15 px-2.5 py-1 text-xs font-medium text-violet-100 hover:bg-violet-500/25 font-mono-tabular"
            >
              <Clock className="h-3 w-3 text-violet-300" />
              <span>{formatCountdown(activeRunningTimer.remainingSeconds)}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Desktop Vibe Switcher */}
          <div
            className="hidden md:flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-1 backdrop-blur-md"
            role="group"
            aria-label="Zoya personality vibe"
          >
            {VIBE_OPTIONS.map((option) => {
              const active = memory.vibeMode === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => handleChangeVibe(option.id)}
                  className={`min-h-[32px] cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? "bg-violet-500/25 text-white"
                      : "text-violet-200/60 hover:text-white"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          {/* Desktop Voice Timbre Switcher */}
          <div
            className="hidden lg:flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-1 backdrop-blur-md"
            role="group"
            aria-label="Zoya voice tone"
          >
            {VOICE_OPTIONS.map((option) => {
              const active = memory.voice === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  disabled={sessionState !== "disconnected"}
                  onClick={() => handleChangeVoice(option.id)}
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

          <button
            type="button"
            onClick={() => handleLinkAutoTab()}
            title="Link a dedicated browser tab so voice commands open automatically even if pop-ups are restricted"
            className={`inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 backdrop-blur-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 ${
              autoTabLinked
                ? "border-violet-400/45 bg-violet-500/20 text-violet-100"
                : "border-white/10 bg-white/[0.04] text-violet-200/75 hover:bg-white/10 hover:text-white"
            }`}
          >
            <Link2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">
              {autoTabLinked ? "Auto-Tab On" : "Auto-Tab"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open Zoya Hub for links, timers, and memory"
            className="relative inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-violet-100 transition-colors hover:bg-white/10 whitespace-nowrap shrink-0 backdrop-blur-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-violet-300" />
            <span>Hub</span>
            {(ringingTimers.length > 0 || timers.length > 0) && (
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  ringingTimers.length > 0 ? "bg-pink-400 animate-ping" : "bg-violet-400"
                }`}
                aria-hidden="true"
              />
            )}
          </button>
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
            {memory.userName
              ? `Hey ${memory.userName} — your voice, your world.`
              : "Your voice. Your world. Your Zoya."}
          </p>
        </motion.div>

        <Avatar
          visualState={visualState}
          mood={mood}
          isMuted={isMuted}
          sampleVoiceMetrics={sampleVoiceMetrics}
          onTapAvatar={handlePrimaryAction}
        />

        {/* Real-Time Status & Active Vibe Subtitle */}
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
          <span className="text-xs text-violet-200/45 capitalize">
            · {memory.vibeMode}
          </span>
        </motion.div>
      </main>

      {/* Bottom Ergonomic Controls + Ringing Alerts + Tool Action Feedback */}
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

        {/* Ringing Timer / Alarm Banner */}
        <AnimatePresence>
          {ringingTimers.map((timer) => (
            <motion.div
              key={timer.id}
              initial={{ opacity: 0, y: 8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-pink-400/45 bg-[#1b0e24]/90 px-4 py-2.5 backdrop-blur-xl shadow-lg"
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-pink-500/25 text-pink-200">
                  <Bell className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">
                    {timer.label}
                  </p>
                  <p className="text-xs text-pink-200/75 capitalize">
                    {timer.kind} complete
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSnoozeTimer(timer.id)}
                  className="min-h-[38px] cursor-pointer rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20"
                >
                  +5m
                </button>
                <button
                  type="button"
                  onClick={() => handleDismissOrDeleteTimer(timer.id)}
                  className="min-h-[38px] cursor-pointer rounded-xl bg-pink-500/35 px-3 py-1.5 text-xs font-medium text-white hover:bg-pink-500/50"
                >
                  Dismiss
                </button>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>

        {/* Tool Action Toast */}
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
                  ) : latestAction.name === "setVisualMood" ||
                    latestAction.name === "setVibeMode" ? (
                    <Sparkles className="h-4 w-4" />
                  ) : latestAction.name === "rememberUserFact" ||
                    latestAction.name === "forgetUserFact" ? (
                    <Brain className="h-4 w-4" />
                  ) : latestAction.name === "setTimerOrReminder" ||
                    latestAction.name === "manageTimer" ? (
                    <Clock className="h-4 w-4" />
                  ) : latestAction.name === "lookupLiveInfo" ? (
                    <Globe className="h-4 w-4" />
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

      <ZoyaDrawer
        open={drawerOpen}
        activeTab={drawerTab}
        onTabChange={setDrawerTab}
        onClose={() => setDrawerOpen(false)}
        links={links}
        onOpenLink={(url) => {
          openUrlAutomatically(url);
        }}
        onClearLinks={() => {
          setLinks([]);
          saveZoyaLinks([]);
        }}
        timers={timers}
        onQuickTimer={handleQuickTimer}
        onTogglePauseTimer={handleTogglePauseTimer}
        onDismissOrDeleteTimer={handleDismissOrDeleteTimer}
        memory={memory}
        isConnected={sessionState !== "disconnected"}
        onChangeVibe={handleChangeVibe}
        onChangeVoice={handleChangeVoice}
        onToggleAutoLink={() =>
          setMemory((prev) => ({
            ...prev,
            autoLinkOnStart: !prev.autoLinkOnStart,
          }))
        }
        onUpdateProfileField={(field, value) =>
          setMemory((prev) => ({ ...prev, [field]: value }))
        }
        onDeleteMemoryFact={(idOrKeyword) => {
          const res = removeMemoryFact(memory, idOrKeyword);
          setMemory(res.memory);
        }}
        onClearAllMemory={() => {
          const res = removeMemoryFact(memory, "__all__");
          setMemory(res.memory);
        }}
      />
    </div>
  );
}
