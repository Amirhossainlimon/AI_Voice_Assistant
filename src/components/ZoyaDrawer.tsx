import { AnimatePresence, motion } from "framer-motion";
import {
  Bell,
  Brain,
  Clock,
  ExternalLink,
  Flame,
  Heart,
  History,
  Link2,
  Pause,
  Play,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import {
  formatCountdown,
  VoicePreset,
  ZoyaLinkItem,
  ZoyaMemoryProfile,
  ZoyaTimerItem,
  ZoyaVibeMode,
} from "../storage/zoyaStore";

export type DrawerTab = "links" | "timers" | "memory";

interface ZoyaDrawerProps {
  open: boolean;
  activeTab: DrawerTab;
  onTabChange: (tab: DrawerTab) => void;
  onClose: () => void;
  links: ZoyaLinkItem[];
  onOpenLink: (url: string) => void;
  onClearLinks: () => void;
  timers: ZoyaTimerItem[];
  onQuickTimer: (kind: "timer" | "focus", label: string, seconds: number) => void;
  onTogglePauseTimer: (id: string) => void;
  onDismissOrDeleteTimer: (id: string) => void;
  memory: ZoyaMemoryProfile;
  isConnected: boolean;
  onChangeVibe: (vibe: ZoyaVibeMode) => void;
  onChangeVoice: (voice: VoicePreset) => void;
  onToggleAutoLink: () => void;
  onUpdateProfileField: (field: "userName" | "preferredStyle", value: string) => void;
  onDeleteMemoryFact: (idOrKeyword: string) => void;
  onClearAllMemory: () => void;
}

const VIBE_CARDS: Array<{
  id: ZoyaVibeMode;
  label: string;
  desc: string;
  icon: typeof Sparkles;
}> = [
  {
    id: "playful",
    label: "Playful",
    desc: "Flirty banter & bright energy",
    icon: Sparkles,
  },
  {
    id: "sassy",
    label: "Sassy",
    desc: "Bold, sharp & lightly teasing",
    icon: Flame,
  },
  {
    id: "caring",
    label: "Caring",
    desc: "Warm, gentle & supportive",
    icon: Heart,
  },
];

const VOICE_LIST: Array<{ id: VoicePreset; note: string }> = [
  { id: "Aoede", note: "Warm & lively" },
  { id: "Zephyr", note: "Crisp & bright" },
  { id: "Kore", note: "Smooth & poised" },
  { id: "Leda", note: "Soft & expressive" },
];

function formatRelativeTime(epochMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - epochMs) / 1000));
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(epochMs).toLocaleDateString();
}

export function ZoyaDrawer({
  open,
  activeTab,
  onTabChange,
  onClose,
  links,
  onOpenLink,
  onClearLinks,
  timers,
  onQuickTimer,
  onTogglePauseTimer,
  onDismissOrDeleteTimer,
  memory,
  isConnected,
  onChangeVibe,
  onChangeVoice,
  onToggleAutoLink,
  onUpdateProfileField,
  onDeleteMemoryFact,
  onClearAllMemory,
}: ZoyaDrawerProps) {
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-black/65 backdrop-blur-sm"
          />

          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 320, damping: 32 }}
            aria-label="Zoya Workspace Hub"
            className="fixed right-0 top-0 bottom-0 z-50 flex w-full max-w-md flex-col border-l border-white/10 bg-[#0b0915]/95 text-[#F5F2FF] shadow-2xl backdrop-blur-2xl"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
              <div>
                <h2 className="font-display text-lg font-semibold tracking-tight text-white">
                  Zoya Hub
                </h2>
                <p className="text-xs text-violet-200/60">
                  Recent links, timers, memory & attitude
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Zoya Hub"
                className="flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl text-violet-200/70 transition-colors hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Tabs */}
            <div className="grid grid-cols-3 gap-1.5 border-b border-white/10 px-5 py-3">
              <button
                type="button"
                onClick={() => onTabChange("links")}
                className={`flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-xl text-xs font-medium transition-colors ${
                  activeTab === "links"
                    ? "bg-violet-500/25 text-white border border-violet-400/35"
                    : "text-violet-200/65 hover:bg-white/5 hover:text-white"
                }`}
              >
                <History className="h-3.5 w-3.5" />
                <span>Links ({links.length})</span>
              </button>
              <button
                type="button"
                onClick={() => onTabChange("timers")}
                className={`flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-xl text-xs font-medium transition-colors ${
                  activeTab === "timers"
                    ? "bg-violet-500/25 text-white border border-violet-400/35"
                    : "text-violet-200/65 hover:bg-white/5 hover:text-white"
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                <span>Timers ({timers.length})</span>
              </button>
              <button
                type="button"
                onClick={() => onTabChange("memory")}
                className={`flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-xl text-xs font-medium transition-colors ${
                  activeTab === "memory"
                    ? "bg-violet-500/25 text-white border border-violet-400/35"
                    : "text-violet-200/65 hover:bg-white/5 hover:text-white"
                }`}
              >
                <Brain className="h-3.5 w-3.5" />
                <span>Memory</span>
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {activeTab === "links" && (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium uppercase tracking-wider text-violet-200/50">
                      Recently Opened
                    </span>
                    {links.length > 0 && (
                      <button
                        type="button"
                        onClick={onClearLinks}
                        className="cursor-pointer text-xs text-violet-300/70 hover:text-rose-300 transition-colors"
                      >
                        Clear all
                      </button>
                    )}
                  </div>

                  {links.length === 0 ? (
                    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center">
                      <ExternalLink className="mx-auto mb-2.5 h-6 w-6 text-violet-300/50" />
                      <p className="text-sm font-medium text-white">
                        No recent links yet
                      </p>
                      <p className="mt-1 text-xs text-violet-200/60">
                        Ask Zoya to search YouTube, Google, or open any site and it will appear here for one-tap reopening.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {links.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onOpenLink(item.url)}
                          className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-3.5 py-3 text-left transition-colors hover:border-violet-400/35 hover:bg-violet-500/10"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-white">
                              {item.title}
                            </p>
                            <p className="mt-0.5 truncate text-xs text-violet-200/60">
                              {item.subtitle} · {formatRelativeTime(item.openedAt)}
                            </p>
                          </div>
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-violet-200 group-hover:bg-violet-500/25 group-hover:text-white">
                            <ExternalLink className="h-4 w-4" />
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}

              {activeTab === "timers" && (
                <>
                  <div>
                    <span className="text-xs font-medium uppercase tracking-wider text-violet-200/50">
                      Quick Focus & Timers
                    </span>
                    <div className="mt-2.5 grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => onQuickTimer("timer", "5m Break", 300)}
                        className="cursor-pointer rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-xs font-medium text-violet-100 transition-colors hover:border-violet-400/40 hover:bg-violet-500/15"
                      >
                        5m Break
                      </button>
                      <button
                        type="button"
                        onClick={() => onQuickTimer("focus", "Deep Focus", 900)}
                        className="cursor-pointer rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-xs font-medium text-violet-100 transition-colors hover:border-violet-400/40 hover:bg-violet-500/15"
                      >
                        15m Focus
                      </button>
                      <button
                        type="button"
                        onClick={() => onQuickTimer("focus", "Pomodoro", 1500)}
                        className="cursor-pointer rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-xs font-medium text-violet-100 transition-colors hover:border-violet-400/40 hover:bg-violet-500/15"
                      >
                        25m Sprint
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    {timers.length === 0 ? (
                      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center">
                        <Bell className="mx-auto mb-2.5 h-6 w-6 text-violet-300/50" />
                        <p className="text-sm font-medium text-white">
                          No active timers or alarms
                        </p>
                        <p className="mt-1 text-xs text-violet-200/60">
                          Say &ldquo;Zoya, set a 10-minute focus timer&rdquo; or tap a preset above.
                        </p>
                      </div>
                    ) : (
                      timers.map((timer) => {
                        const isRinging = timer.status === "ringing";
                        const isPaused = timer.status === "paused";
                        const isDone = timer.status === "completed";
                        return (
                          <div
                            key={timer.id}
                            className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 ${
                              isRinging
                                ? "border-pink-400/50 bg-pink-500/15"
                                : "border-white/10 bg-white/[0.03]"
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="truncate text-sm font-medium text-white">
                                  {timer.label}
                                </span>
                                <span className="text-[11px] uppercase tracking-wider text-violet-300/70">
                                  {timer.kind}
                                </span>
                              </div>
                              <p className="mt-0.5 font-mono-tabular text-lg font-semibold text-violet-200">
                                {isRinging
                                  ? "Time's up!"
                                  : isDone
                                    ? "Done"
                                    : formatCountdown(timer.remainingSeconds)}
                              </p>
                            </div>

                            <div className="flex items-center gap-1.5">
                              {!isRinging && !isDone && (
                                <button
                                  type="button"
                                  onClick={() => onTogglePauseTimer(timer.id)}
                                  aria-label={isPaused ? "Resume timer" : "Pause timer"}
                                  className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-violet-100 hover:bg-white/12"
                                >
                                  {isPaused ? (
                                    <Play className="h-4 w-4" />
                                  ) : (
                                    <Pause className="h-4 w-4" />
                                  )}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onDismissOrDeleteTimer(timer.id)}
                                aria-label="Remove timer"
                                className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-rose-200/80 hover:bg-rose-500/20 hover:text-rose-100"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              )}

              {activeTab === "memory" && (
                <>
                  {/* Vibe Mode Selector */}
                  <div>
                    <span className="text-xs font-medium uppercase tracking-wider text-violet-200/50">
                      Zoya&apos;s Vibe
                    </span>
                    <div className="mt-2 grid grid-cols-3 gap-2">
                      {VIBE_CARDS.map((card) => {
                        const Icon = card.icon;
                        const active = memory.vibeMode === card.id;
                        return (
                          <button
                            key={card.id}
                            type="button"
                            onClick={() => onChangeVibe(card.id)}
                            className={`flex cursor-pointer flex-col items-start rounded-2xl border p-3 text-left transition-colors ${
                              active
                                ? "border-violet-400/55 bg-violet-500/20 text-white"
                                : "border-white/10 bg-white/[0.03] text-violet-200/75 hover:bg-white/[0.07]"
                            }`}
                          >
                            <Icon className="mb-1.5 h-4 w-4 text-violet-300" />
                            <span className="text-xs font-semibold">
                              {card.label}
                            </span>
                            <span className="mt-0.5 text-[11px] leading-tight text-violet-200/60">
                              {card.desc}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Voice Picker (works on mobile too!) */}
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium uppercase tracking-wider text-violet-200/50">
                        Voice Tone
                      </span>
                      {isConnected && (
                        <span className="text-[11px] text-violet-200/50">
                          Reconnect to apply voice
                        </span>
                      )}
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {VOICE_LIST.map((v) => {
                        const active = memory.voice === v.id;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            disabled={isConnected}
                            onClick={() => onChangeVoice(v.id)}
                            className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                              active
                                ? "border-violet-400/50 bg-violet-500/20 text-white"
                                : "border-white/10 bg-white/[0.03] text-violet-200/75 hover:bg-white/[0.07]"
                            } ${isConnected ? "cursor-not-allowed opacity-55" : "cursor-pointer"}`}
                          >
                            <Volume2 className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold">{v.id}</p>
                              <p className="truncate text-[11px] text-violet-200/60">
                                {v.note}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Auto-Tab Info */}
                  <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
                    <div className="flex items-center gap-3 pr-3">
                      <Link2 className="h-4 w-4 shrink-0 text-violet-300" />
                      <div>
                        <p className="text-xs font-semibold text-white">
                          Companion Auto-Tab
                        </p>
                        <p className="text-[11px] text-violet-200/60">
                          Use the Auto-Tab button in the top bar after starting voice if your browser blocks pop-ups.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onToggleAutoLink}
                      className={`min-h-[34px] shrink-0 cursor-pointer rounded-xl px-3 text-xs font-semibold transition-colors ${
                        memory.autoLinkOnStart
                          ? "bg-violet-500/35 text-white border border-violet-400/50"
                          : "bg-white/5 text-violet-200/70 border border-white/10"
                      }`}
                    >
                      {memory.autoLinkOnStart ? "Ready" : "Manual"}
                    </button>
                  </div>

                  {/* Personal Memory */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium uppercase tracking-wider text-violet-200/50">
                        Personal Memory
                      </span>
                      {(memory.userName ||
                        memory.preferredStyle ||
                        memory.preferences.length > 0) && (
                        <button
                          type="button"
                          onClick={onClearAllMemory}
                          className="cursor-pointer text-xs text-violet-300/70 hover:text-rose-300"
                        >
                          Reset memory
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-2.5">
                      <label className="block rounded-2xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5">
                        <span className="text-[11px] text-violet-200/55">
                          Your Name
                        </span>
                        <input
                          type="text"
                          value={memory.userName}
                          onChange={(e) =>
                            onUpdateProfileField("userName", e.target.value)
                          }
                          placeholder="Tell Zoya your name by voice or type here"
                          className="mt-1 w-full bg-transparent text-sm text-white placeholder:text-violet-200/35 focus:outline-none"
                        />
                      </label>

                      <label className="block rounded-2xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5">
                        <span className="text-[11px] text-violet-200/55">
                          Preferred Reply Style
                        </span>
                        <input
                          type="text"
                          value={memory.preferredStyle}
                          onChange={(e) =>
                            onUpdateProfileField("preferredStyle", e.target.value)
                          }
                          placeholder="e.g. Short & witty, casual Banglish"
                          className="mt-1 w-full bg-transparent text-sm text-white placeholder:text-violet-200/35 focus:outline-none"
                        />
                      </label>
                    </div>

                    {memory.preferences.length > 0 ? (
                      <div className="space-y-2">
                        {memory.preferences.map((fact) => (
                          <div
                            key={fact.id}
                            className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5"
                          >
                            <span className="text-xs text-violet-100">
                              {fact.text}
                            </span>
                            <button
                              type="button"
                              onClick={() => onDeleteMemoryFact(fact.id)}
                              aria-label={`Forget ${fact.text}`}
                              className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-violet-200/55 hover:bg-white/10 hover:text-rose-200"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-violet-200/55">
                        Say things like &ldquo;Remember I love Flutter&rdquo; or &ldquo;Call me Limon&rdquo; and Zoya will remember them next time.
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
