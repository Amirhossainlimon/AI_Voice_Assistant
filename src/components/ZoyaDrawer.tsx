import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  BatteryCharging,
  Bell,
  Brain,
  Camera,
  Check,
  CheckSquare,
  Clock,
  Code2,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  FileText,
  Flame,
  FolderOpen,
  HardDrive,
  Heart,
  History,
  KeyRound,
  Link2,
  Lock,
  MessageSquareText,
  Mic,
  Monitor,
  Pause,
  Play,
  Plus,
  Power,
  RefreshCw,
  ScanText,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Square,
  Sun,
  Terminal,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { WakeWordStatus } from "../audio/WakeWordListener";
import {
  formatCountdown,
  TaskPriority,
  VoicePreset,
  WakeLanguageType,
  ZoyaLinkItem,
  ZoyaMemoryProfile,
  ZoyaNoteItem,
  ZoyaTaskItem,
  ZoyaTimerItem,
  ZoyaTranscriptEntry,
  ZoyaVibeMode,
} from "../storage/zoyaStore";
import {
  DevToolsSnapshot,
  DiscoveredWindowsApp,
  isRunningInsideIframe,
  PREDEFINED_WINDOWS_APPS,
  WindowsAuditLogItem,
  WindowsBridgeStatus,
  WindowsCatalog,
  WindowsExecutionStatus,
  WindowsSystemInfo,
  WindowsWakeWordState,
} from "../tools/windowsBridge";

export type DrawerTab =
  | "windows"
  | "apps"
  | "notes"
  | "timers"
  | "links"
  | "memory";

interface ZoyaDrawerProps {
  open: boolean;
  activeTab: DrawerTab;
  onTabChange: (tab: DrawerTab) => void;
  onClose: () => void;
  links: ZoyaLinkItem[];
  onOpenLink: (url: string) => void;
  onClearLinks: () => void;
  history: ZoyaTranscriptEntry[];
  onClearHistory: () => void;
  notes: ZoyaNoteItem[];
  onAddNote: (title: string, content: string) => void;
  onDeleteNote: (id: string) => void;
  tasks: ZoyaTaskItem[];
  onAddTask: (title: string, priority: TaskPriority) => void;
  onToggleTask: (id: string) => void;
  onDeleteTask: (id: string) => void;
  timers: ZoyaTimerItem[];
  onQuickTimer: (kind: "timer" | "focus", label: string, seconds: number) => void;
  onTogglePauseTimer: (id: string) => void;
  onDismissOrDeleteTimer: (id: string) => void;
  memory: ZoyaMemoryProfile;
  isConnected: boolean;
  onChangeVibe: (vibe: ZoyaVibeMode) => void;
  onChangeVoice: (voice: VoicePreset) => void;
  onToggleAutoLink: () => void;
  onToggleWakeWord: () => void;
  onChangeWakeLanguage: (lang: WakeLanguageType) => void;
  onToggleWakeChime: () => void;
  onToggleLiveCaptions: () => void;
  browserWakeStatus: WakeWordStatus;
  onUpdateProfileField: (field: "userName" | "preferredStyle", value: string) => void;
  onDeleteMemoryFact: (idOrKeyword: string) => void;
  onClearAllMemory: () => void;
  windowsStatus: WindowsBridgeStatus;
  windowsPort: number;
  windowsToken: string;
  windowsCatalog: WindowsCatalog | null;
  windowsSystemInfo: WindowsSystemInfo | null;
  windowsExecStatus: WindowsExecutionStatus | null;
  discoveredApps: DiscoveredWindowsApp[];
  appCategories: string[];
  devTools: DevToolsSnapshot | null;
  windowsLogs: WindowsAuditLogItem[];
  winWakeState: WindowsWakeWordState | null;
  onConnectWindows: (port: number, token: string) => Promise<void>;
  onRefreshWindows: () => Promise<unknown>;
  onRefreshAppsCatalog: () => Promise<void>;
  onOpenAllowedApp: (appKey: string) => Promise<void>;
  onCloseAllowedApp: (appKey: string) => void;
  onQuickWindowsAction: (
    path: string,
    body?: Record<string, unknown>
  ) => Promise<Record<string, unknown> | null>;
  onRequestPowerAction: (action: "lock" | "sleep" | "restart" | "shutdown") => void;
  onControlWinWakeWord: (
    action:
      | "start"
      | "stop"
      | "mic_allow"
      | "mic_deny"
      | "enable_autostart"
      | "disable_autostart"
      | "test_trigger"
  ) => Promise<void>;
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
  history,
  onClearHistory,
  notes,
  onAddNote,
  onDeleteNote,
  tasks,
  onAddTask,
  onToggleTask,
  onDeleteTask,
  timers,
  onQuickTimer,
  onTogglePauseTimer,
  onDismissOrDeleteTimer,
  memory,
  isConnected,
  onChangeVibe,
  onChangeVoice,
  onToggleAutoLink,
  onToggleWakeWord,
  onChangeWakeLanguage,
  onToggleWakeChime,
  onToggleLiveCaptions,
  browserWakeStatus,
  onUpdateProfileField,
  onDeleteMemoryFact,
  onClearAllMemory,
  windowsStatus,
  windowsPort,
  windowsToken,
  windowsCatalog,
  windowsSystemInfo,
  windowsExecStatus,
  discoveredApps,
  appCategories,
  devTools,
  windowsLogs,
  winWakeState,
  onConnectWindows,
  onRefreshWindows,
  onRefreshAppsCatalog,
  onOpenAllowedApp,
  onCloseAllowedApp,
  onQuickWindowsAction,
  onRequestPowerAction,
  onControlWinWakeWord,
}: ZoyaDrawerProps) {
  const [portInput, setPortInput] = useState(String(windowsPort));
  const [tokenInput, setTokenInput] = useState(windowsToken);
  const [pairingBusy, setPairingBusy] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  // Apps & Dev filtering
  const [appQuery, setAppQuery] = useState("");
  const [appCategory, setAppCategory] = useState("all");
  const [scanningApps, setScanningApps] = useState(false);
  const [selectedDevProject, setSelectedDevProject] = useState("");
  const [selectedDevCmd, setSelectedDevCmd] = useState("git_status");
  const [devCmdOutput, setDevCmdOutput] = useState<{
    ok: boolean;
    command: string;
    stdout: string;
    stderr: string;
  } | null>(null);
  const [devCmdBusy, setDevCmdBusy] = useState(false);
  const [ocrResult, setOcrResult] = useState<string | null>(null);

  // Notes & Tasks composer
  const [taskInput, setTaskInput] = useState("");
  const [taskPriority, setTaskPriority] = useState<TaskPriority>("normal");
  const [noteTitle, setNoteTitle] = useState("");
  const [noteContent, setNoteContent] = useState("");

  useEffect(() => {
    setPortInput(String(windowsPort));
  }, [windowsPort]);

  useEffect(() => {
    if (!selectedDevProject && devTools?.projects?.[0]) {
      setSelectedDevProject(devTools.projects[0].key);
    }
  }, [devTools, selectedDevProject]);

  const filteredApps = useMemo(() => {
    const q = appQuery.trim().toLowerCase();
    return discoveredApps.filter((app) => {
      const catOk = appCategory === "all" || app.category === appCategory;
      const textOk =
        !q ||
        app.name.toLowerCase().includes(q) ||
        app.key.toLowerCase().includes(q) ||
        app.category.toLowerCase().includes(q);
      return catOk && textOk;
    });
  }, [discoveredApps, appQuery, appCategory]);

  const handleConnectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPairingBusy(true);
    try {
      const parsedPort = Number(portInput) || 8000;
      await onConnectWindows(parsedPort, tokenInput.trim());
    } finally {
      setPairingBusy(false);
    }
  };

  const handleCopySetup = () => {
    const cmd =
      "cd windows-bridge\npython -m venv .venv\n.\\.venv\\Scripts\\Activate.ps1\npip install -r requirements.txt\npython main.py";
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(cmd);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 2000);
    }
  };

  const handleRunOcr = async () => {
    const res = await onQuickWindowsAction("/system/ocr", {});
    if (res && typeof res.text === "string") {
      setOcrResult(res.text || "(No readable text detected on screen)");
    }
  };

  const handleScanApps = async () => {
    setScanningApps(true);
    try {
      await onRefreshAppsCatalog();
    } finally {
      setScanningApps(false);
    }
  };

  const handleRunDevCmd = async () => {
    setDevCmdBusy(true);
    try {
      const res = await onQuickWindowsAction("/dev/command", {
        command_key: selectedDevCmd,
        ...(selectedDevProject ? { target: selectedDevProject } : {}),
      });
      if (res) {
        setDevCmdOutput({
          ok: Boolean(res.ok),
          command: String(res.command || selectedDevCmd),
          stdout: String(res.stdout || ""),
          stderr: String(res.stderr || res.error || res.message || ""),
        });
      }
    } finally {
      setDevCmdBusy(false);
    }
  };

  const handleCreateTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskInput.trim()) return;
    onAddTask(taskInput.trim(), taskPriority);
    setTaskInput("");
  };

  const handleCreateNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteContent.trim() && !noteTitle.trim()) return;
    onAddNote(noteTitle.trim() || "Quick Note", noteContent.trim() || noteTitle.trim());
    setNoteTitle("");
    setNoteContent("");
  };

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
            className="fixed right-0 top-0 bottom-0 z-50 flex w-full max-w-lg flex-col border-l border-white/10 bg-[#0b0915]/95 text-[#F5F2FF] shadow-2xl backdrop-blur-2xl"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
              <div>
                <h2 className="font-display text-lg font-semibold tracking-tight text-white">
                  Zoya Hub
                </h2>
                <p className="text-xs text-violet-200/60">
                  Windows 11 control, apps, dev tools, notes & memory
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
            <div className="grid grid-cols-6 gap-1 border-b border-white/10 px-3 py-2">
              {(
                [
                  { id: "windows", label: "Win 11", icon: Monitor },
                  { id: "apps", label: "Apps", icon: Code2 },
                  { id: "notes", label: "Notes", icon: CheckSquare },
                  { id: "timers", label: "Timers", icon: Clock },
                  { id: "links", label: "Logs", icon: History },
                  { id: "memory", label: "Memory", icon: Brain },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onTabChange(tab.id)}
                    className={`flex min-h-[40px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-medium transition-colors ${
                      active
                        ? "bg-violet-500/25 text-white border border-violet-400/35"
                        : "text-violet-200/65 hover:bg-white/5 hover:text-white"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {/* TAB 1: WINDOWS 11 */}
              {activeTab === "windows" && (
                <>
                  {/* Status Banner */}
                  <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
                    <div className="flex items-center gap-3">
                      <span
                        className={`h-2.5 w-2.5 rounded-full ${
                          windowsStatus === "connected"
                            ? "bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.85)]"
                            : windowsStatus === "needs_pairing"
                              ? "bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.8)]"
                              : "bg-rose-400/80"
                        }`}
                      />
                      <div>
                        <p className="text-xs font-semibold text-white">
                          {windowsStatus === "connected"
                            ? "Windows 11 Connected"
                            : windowsStatus === "needs_pairing"
                              ? "Pairing Token Required"
                              : windowsStatus === "not_windows"
                                ? "Bridge Running on Non-Windows OS"
                                : "Windows Bridge Offline"}
                        </p>
                        <p className="text-[11px] text-violet-200/60">
                          Loopback: http://127.0.0.1:{windowsPort}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void onRefreshWindows()}
                      aria-label="Refresh Windows bridge status"
                      className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-violet-200 hover:bg-white/10"
                    >
                      <RefreshCw className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Pairing Form */}
                  <form
                    onSubmit={handleConnectSubmit}
                    className="space-y-2.5 rounded-2xl border border-white/10 bg-white/[0.03] p-4"
                  >
                    <div className="flex items-center gap-2 text-xs font-medium text-violet-200">
                      <KeyRound className="h-3.5 w-3.5 text-violet-300" />
                      <span>Local Bridge Endpoint (127.0.0.1)</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="number"
                        min={1024}
                        max={65535}
                        value={portInput}
                        onChange={(e) => setPortInput(e.target.value)}
                        placeholder="8000"
                        aria-label="Local bridge port"
                        className="rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs text-white font-mono-tabular focus:border-violet-400/50 focus:outline-none"
                      />
                      <input
                        type="password"
                        value={tokenInput}
                        onChange={(e) => setTokenInput(e.target.value)}
                        placeholder="Pairing token (optional)"
                        aria-label="Bridge pairing token"
                        className="col-span-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs text-white font-mono-tabular placeholder:text-violet-200/35 focus:border-violet-400/50 focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={pairingBusy}
                      className="w-full cursor-pointer rounded-xl bg-violet-500/30 py-2 text-xs font-semibold text-white transition-colors hover:bg-violet-500/45 disabled:opacity-50"
                    >
                      {pairingBusy ? "Checking..." : "Connect & Verify"}
                    </button>

                    {windowsStatus !== "connected" && isRunningInsideIframe() && (
                      <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-2.5 text-[11px] leading-relaxed text-amber-100/90 space-y-2">
                        <p>
                          Running inside an embedded preview frame — Chrome/Edge blocks{" "}
                          <code className="text-amber-50">127.0.0.1</code> requests from iframes.
                        </p>
                        <a
                          href={window.location.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/25 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-500/40"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Open Zoya in Full Browser Tab
                        </a>
                      </div>
                    )}
                  </form>

                  {/* Last Execution Status */}
                  {windowsExecStatus && (
                    <div
                      className={`rounded-2xl border p-3.5 space-y-1 ${
                        windowsExecStatus.ok
                          ? "border-emerald-400/30 bg-emerald-500/10"
                          : "border-rose-400/35 bg-rose-500/10"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-xs font-semibold ${
                            windowsExecStatus.ok ? "text-emerald-200" : "text-rose-200"
                          }`}
                        >
                          {windowsExecStatus.label}
                        </span>
                        <span className="text-[10px] text-violet-200/55 font-mono-tabular">
                          {formatRelativeTime(windowsExecStatus.timestamp)}
                        </span>
                      </div>
                      <p className="text-[11px] leading-snug text-violet-100/80">
                        {windowsExecStatus.detail}
                      </p>
                    </div>
                  )}

                  {/* Always-On Wake Word & Privacy Controls */}
                  <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Mic className="h-4 w-4 text-emerald-300" />
                        <div>
                          <p className="text-xs font-semibold text-white">
                            &ldquo;Hey Zoya&rdquo; Wake Word
                          </p>
                          <p className="text-[11px] text-violet-200/60">
                            Browser standby: {browserWakeStatus.replace("_", " ")}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={onToggleWakeWord}
                        className={`min-h-[34px] cursor-pointer rounded-xl px-3 text-xs font-semibold transition-colors ${
                          memory.wakeWordEnabled
                            ? "border border-emerald-400/50 bg-emerald-500/25 text-emerald-100"
                            : "border border-white/10 bg-white/5 text-violet-200/75"
                        }`}
                      >
                        {memory.wakeWordEnabled ? "Enabled" : "Disabled"}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5">
                      <div className="flex items-center gap-1">
                        {(
                          [
                            { id: "en-IN", label: "EN-IN" },
                            { id: "en-US", label: "EN-US" },
                            { id: "bn-BD", label: "বাংলা" },
                          ] as const
                        ).map((lang) => (
                          <button
                            key={lang.id}
                            type="button"
                            onClick={() => onChangeWakeLanguage(lang.id)}
                            className={`cursor-pointer rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
                              memory.wakeLanguage === lang.id
                                ? "bg-emerald-500/30 text-white border border-emerald-400/40"
                                : "bg-white/5 text-violet-200/70 hover:bg-white/10"
                            }`}
                          >
                            {lang.label}
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={onToggleWakeChime}
                          className={`cursor-pointer rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
                            memory.wakeChimeEnabled
                              ? "bg-violet-500/25 text-violet-100 border border-violet-400/40"
                              : "bg-white/5 text-violet-200/60"
                          }`}
                        >
                          {memory.wakeChimeEnabled ? "Chime On" : "Chime Off"}
                        </button>
                        <span className="rounded bg-white/5 px-1.5 py-1 text-[10px] font-mono-tabular text-violet-200/55">
                          Alt+Z
                        </span>
                      </div>
                    </div>

                    {windowsStatus === "connected" && winWakeState && (
                      <div className="border-t border-white/10 pt-3 space-y-2">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-violet-200/75">
                            Windows Service ({winWakeState.engine})
                          </span>
                          <span
                            className={
                              winWakeState.running
                                ? "text-emerald-300 font-medium"
                                : "text-violet-200/55"
                            }
                          >
                            {winWakeState.running ? "Active" : "Stopped"}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              void onControlWinWakeWord(
                                winWakeState.running ? "stop" : "start"
                              )
                            }
                            className="cursor-pointer rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-[11px] font-medium text-white hover:bg-white/10"
                          >
                            {winWakeState.running ? "Stop PC Wake" : "Start PC Wake"}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void onControlWinWakeWord(
                                winWakeState.mic_permitted ? "mic_deny" : "mic_allow"
                              )
                            }
                            className="cursor-pointer rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-[11px] font-medium text-white hover:bg-white/10"
                          >
                            {winWakeState.mic_permitted ? "Revoke Mic" : "Allow Mic"}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void onControlWinWakeWord(
                                winWakeState.autostart
                                  ? "disable_autostart"
                                  : "enable_autostart"
                              )
                            }
                            className="cursor-pointer rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-[11px] font-medium text-white hover:bg-white/10"
                          >
                            {winWakeState.autostart ? "Startup: On" : "Startup: Off"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Live Windows Telemetry & System Control */}
                  {windowsStatus === "connected" && (
                    <>
                      {windowsSystemInfo && (
                        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="flex items-center gap-1.5 text-xs font-medium text-violet-200">
                              <Cpu className="h-3.5 w-3.5 text-violet-300" />
                              {windowsSystemInfo.hostname} ({windowsSystemInfo.os})
                            </span>
                            <span className="text-[11px] text-violet-200/55 font-mono-tabular">
                              {windowsSystemInfo.uptime_minutes}m up
                            </span>
                          </div>

                          <div className="grid grid-cols-3 gap-2 text-center">
                            <div className="rounded-xl bg-white/[0.04] p-2">
                              <p className="text-[10px] uppercase text-violet-200/50">CPU</p>
                              <p className="mt-0.5 text-sm font-semibold text-white font-mono-tabular">
                                {windowsSystemInfo.cpu_percent}%
                              </p>
                            </div>
                            <div className="rounded-xl bg-white/[0.04] p-2">
                              <p className="text-[10px] uppercase text-violet-200/50">RAM</p>
                              <p className="mt-0.5 text-sm font-semibold text-white font-mono-tabular">
                                {windowsSystemInfo.ram_used_gb}/{windowsSystemInfo.ram_total_gb}G
                              </p>
                            </div>
                            <div className="rounded-xl bg-white/[0.04] p-2">
                              <p className="text-[10px] uppercase text-violet-200/50">Battery</p>
                              <p className="mt-0.5 flex items-center justify-center gap-1 text-sm font-semibold text-white font-mono-tabular">
                                {windowsSystemInfo.battery_percent !== null ? (
                                  <>
                                    {windowsSystemInfo.battery_plugged && (
                                      <BatteryCharging className="h-3.5 w-3.5 text-emerald-300" />
                                    )}
                                    {windowsSystemInfo.battery_percent}%
                                  </>
                                ) : (
                                  "AC"
                                )}
                              </p>
                            </div>
                          </div>

                          {windowsSystemInfo.active_window && (
                            <p className="truncate rounded-xl bg-black/25 px-3 py-1.5 text-[11px] text-violet-200/75">
                              Active Window:{" "}
                              <span className="text-white">
                                {windowsSystemInfo.active_window}
                              </span>
                            </p>
                          )}

                          {windowsSystemInfo.drives && windowsSystemInfo.drives.length > 0 && (
                            <div className="space-y-1.5">
                              {windowsSystemInfo.drives.map((d) => (
                                <div
                                  key={d.mount}
                                  className="flex items-center justify-between gap-2 text-[11px]"
                                >
                                  <span className="flex items-center gap-1.5 text-violet-200/75">
                                    <HardDrive className="h-3 w-3 text-violet-300" />
                                    {d.mount}
                                  </span>
                                  <span className="font-mono-tabular text-violet-100/80">
                                    {d.free_gb} GB free / {d.total_gb} GB ({d.percent}%)
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      <div>
                        <span className="text-xs font-medium uppercase tracking-wider text-violet-200/50">
                          Quick Desktop Controls
                        </span>
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void onQuickWindowsAction("/system/screenshot", {})
                            }
                            className="flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-xs font-medium text-violet-100 hover:bg-violet-500/15"
                          >
                            <Camera className="h-3.5 w-3.5 text-violet-300" />
                            <span>Screenshot</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRunOcr()}
                            className="flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-xs font-medium text-violet-100 hover:bg-violet-500/15"
                          >
                            <ScanText className="h-3.5 w-3.5 text-violet-300" />
                            <span>Screen OCR</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void onQuickWindowsAction("/system/utility", {
                                utility: "settings",
                              })
                            }
                            className="flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-xs font-medium text-violet-100 hover:bg-violet-500/15"
                          >
                            <Settings className="h-3.5 w-3.5 text-violet-300" />
                            <span>Win Settings</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void onQuickWindowsAction("/system/volume", {
                                action: "set",
                                level: 50,
                              })
                            }
                            className="flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-xs font-medium text-violet-100 hover:bg-violet-500/15"
                          >
                            <Volume2 className="h-3.5 w-3.5 text-violet-300" />
                            <span>Volume 50%</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void onQuickWindowsAction("/system/volume", {
                                action: "mute",
                              })
                            }
                            className="flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-xs font-medium text-violet-100 hover:bg-violet-500/15"
                          >
                            <VolumeX className="h-3.5 w-3.5 text-violet-300" />
                            <span>Mute Audio</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void onQuickWindowsAction("/system/brightness", {
                                action: "set",
                                level: 70,
                              })
                            }
                            className="flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-xs font-medium text-violet-100 hover:bg-violet-500/15"
                          >
                            <Sun className="h-3.5 w-3.5 text-violet-300" />
                            <span>Brightness 70%</span>
                          </button>
                        </div>

                        {ocrResult && (
                          <div className="mt-2 rounded-xl border border-violet-400/25 bg-black/30 p-3 space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-semibold text-violet-200">
                                Screen OCR Output
                              </span>
                              <button
                                type="button"
                                onClick={() => setOcrResult(null)}
                                className="cursor-pointer text-[11px] text-violet-200/60 hover:text-white"
                              >
                                Clear
                              </button>
                            </div>
                            <p className="max-h-28 overflow-y-auto whitespace-pre-wrap text-[11px] text-violet-100/80">
                              {ocrResult}
                            </p>
                          </div>
                        )}
                      </div>

                      {/* Confirmation-Gated System Power */}
                      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-2.5">
                        <div className="flex items-center gap-1.5 text-xs font-medium text-violet-200">
                          <ShieldCheck className="h-3.5 w-3.5 text-amber-300" />
                          <span>System Power (Confirmation Required)</span>
                        </div>
                        <div className="grid grid-cols-4 gap-1.5">
                          <button
                            type="button"
                            onClick={() => onRequestPowerAction("lock")}
                            className="flex cursor-pointer items-center justify-center gap-1 rounded-xl border border-white/10 bg-white/5 py-2 text-[11px] font-medium text-violet-100 hover:bg-white/10"
                          >
                            <Lock className="h-3 w-3" />
                            Lock
                          </button>
                          <button
                            type="button"
                            onClick={() => onRequestPowerAction("sleep")}
                            className="cursor-pointer rounded-xl border border-white/10 bg-white/5 py-2 text-[11px] font-medium text-violet-100 hover:bg-white/10"
                          >
                            Sleep
                          </button>
                          <button
                            type="button"
                            onClick={() => onRequestPowerAction("restart")}
                            className="cursor-pointer rounded-xl border border-amber-400/30 bg-amber-500/10 py-2 text-[11px] font-medium text-amber-100 hover:bg-amber-500/20"
                          >
                            Restart
                          </button>
                          <button
                            type="button"
                            onClick={() => onRequestPowerAction("shutdown")}
                            className="flex cursor-pointer items-center justify-center gap-1 rounded-xl border border-rose-400/35 bg-rose-500/15 py-2 text-[11px] font-medium text-rose-100 hover:bg-rose-500/25"
                          >
                            <Power className="h-3 w-3" />
                            Off
                          </button>
                        </div>
                      </div>
                    </>
                  )}

                  {/* Windows 11 Local Setup Instructions */}
                  <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white">
                        Windows 11 Bridge Setup
                      </span>
                      <div className="flex items-center gap-1.5">
                        <a
                          href="/api/windows-bridge/download"
                          download="zoya-windows-bridge.zip"
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-violet-500/25 px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:bg-violet-500/40"
                        >
                          <Download className="h-3 w-3" />
                          Download (.zip)
                        </a>
                        <button
                          type="button"
                          onClick={handleCopySetup}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-white/5 px-2 py-1 text-[11px] text-violet-200 hover:bg-white/10"
                        >
                          {copiedCmd ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-300" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              Copy
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                    <ol className="list-decimal space-y-1.5 pl-4 text-[11px] leading-relaxed text-violet-200/75">
                      <li>
                        Download the <strong className="text-violet-100">.zip</strong> bundle and extract it.
                      </li>
                      <li>
                        Run <code className="text-violet-100">start-zoya-bridge.bat</code> (or run{" "}
                        <code className="text-violet-100">pip install -r requirements.txt && python main.py</code> inside{" "}
                        <code className="text-violet-100">windows-bridge</code>).
                      </li>
                      <li>
                        Paste your 12-char Pairing Token above and tap{" "}
                        <strong className="text-violet-100">Connect & Verify</strong>.
                      </li>
                    </ol>
                  </div>
                </>
              )}

              {/* TAB 2: DYNAMIC INSTALLED APPS & DEVELOPER ASSISTANT */}
              {activeTab === "apps" && (
                <>
                  {/* Installed Apps Discovery */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium uppercase tracking-wider text-violet-200/50">
                        Installed Apps ({discoveredApps.length || PREDEFINED_WINDOWS_APPS.length})
                      </span>
                      {windowsStatus === "connected" && (
                        <button
                          type="button"
                          onClick={() => void handleScanApps()}
                          disabled={scanningApps}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-violet-200 hover:bg-white/10"
                        >
                          <RefreshCw
                            className={`h-3 w-3 ${scanningApps ? "animate-spin" : ""}`}
                          />
                          Rescan PC
                        </button>
                      )}
                    </div>

                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-violet-200/45" />
                      <input
                        type="text"
                        value={appQuery}
                        onChange={(e) => setAppQuery(e.target.value)}
                        placeholder="Search discovered Windows apps (e.g. Android Studio, Chrome)..."
                        className="w-full rounded-xl border border-white/10 bg-black/30 py-2 pl-8 pr-3 text-xs text-white placeholder:text-violet-200/35 focus:border-violet-400/50 focus:outline-none"
                      />
                    </div>

                    {appCategories.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {["all", ...appCategories].map((cat) => (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => setAppCategory(cat)}
                            className={`cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-medium capitalize transition-colors ${
                              appCategory === cat
                                ? "bg-violet-500/30 text-white border border-violet-400/40"
                                : "bg-white/[0.04] text-violet-200/70 hover:bg-white/10"
                            }`}
                          >
                            {cat}
                          </button>
                        ))}
                      </div>
                    )}

                    {discoveredApps.length > 0 ? (
                      <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
                        {filteredApps.slice(0, 60).map((app) => (
                          <div
                            key={`${app.key}_${app.executable}`}
                            className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <p className="truncate text-xs font-semibold text-white">
                                  {app.name}
                                </p>
                                <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-violet-200/75">
                                  {app.category}
                                </span>
                                {app.running && (
                                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                                )}
                              </div>
                              <p className="truncate text-[10px] text-violet-200/50 font-mono-tabular">
                                {app.executable}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void onOpenAllowedApp(app.key)}
                                className="cursor-pointer rounded-lg bg-violet-500/25 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-violet-500/40"
                              >
                                Open
                              </button>
                              {app.running && (
                                <button
                                  type="button"
                                  onClick={() => onCloseAllowedApp(app.key)}
                                  title="Close app (asks confirmation)"
                                  className="cursor-pointer rounded-lg border border-rose-400/30 bg-rose-500/15 px-2 py-1 text-[11px] font-medium text-rose-100 hover:bg-rose-500/25"
                                >
                                  <Square className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        {PREDEFINED_WINDOWS_APPS.map((appItem) => (
                          <button
                            key={appItem.key}
                            type="button"
                            onClick={() => void onOpenAllowedApp(appItem.key)}
                            className="flex cursor-pointer items-center justify-between rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-medium text-violet-100 transition-colors hover:bg-violet-500/15"
                          >
                            <span>{appItem.label}</span>
                            <ExternalLink className="h-3 w-3 text-violet-300/75" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Developer Assistant */}
                  {windowsStatus === "connected" && devTools && (
                    <div className="space-y-3 border-t border-white/10 pt-3">
                      <span className="text-xs font-medium uppercase tracking-wider text-violet-200/50">
                        Developer Environment
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {devTools.tools
                          .filter((t) => t.installed)
                          .map((tool) => (
                            <span
                              key={tool.name}
                              title={tool.path ?? ""}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/25 bg-emerald-500/10 px-2 py-1 text-[11px] text-emerald-100"
                            >
                              <Terminal className="h-3 w-3 text-emerald-300" />
                              {tool.name}
                              {tool.version && (
                                <span className="text-[10px] text-emerald-200/70">
                                  {tool.version}
                                </span>
                              )}
                            </span>
                          ))}
                      </div>

                      {devTools.projects.length > 0 && (
                        <div className="space-y-1.5">
                          <span className="text-[11px] font-medium text-violet-200/70">
                            Coding Projects
                          </span>
                          {devTools.projects.map((proj) => (
                            <div
                              key={proj.key}
                              className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <p className="truncate text-xs font-semibold text-white">
                                    {proj.name}
                                  </p>
                                  <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-[10px] uppercase text-violet-200">
                                    {proj.type}
                                  </span>
                                </div>
                                <p className="truncate text-[10px] text-violet-200/50">
                                  {proj.path}
                                </p>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void onQuickWindowsAction("/dev/project", {
                                      target: proj.key,
                                      ide: "explorer",
                                    })
                                  }
                                  title="Open in Explorer"
                                  className="cursor-pointer rounded-lg bg-white/5 p-1.5 text-violet-200 hover:bg-white/15"
                                >
                                  <FolderOpen className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void onQuickWindowsAction("/dev/project", {
                                      target: proj.key,
                                      ide: "vscode",
                                    })
                                  }
                                  className="cursor-pointer rounded-lg bg-violet-500/25 px-2 py-1 text-[11px] font-medium text-white hover:bg-violet-500/40"
                                >
                                  VS Code
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void onQuickWindowsAction("/dev/project", {
                                      target: proj.key,
                                      ide: "android_studio",
                                    })
                                  }
                                  className="cursor-pointer rounded-lg bg-white/10 px-2 py-1 text-[11px] font-medium text-violet-100 hover:bg-white/20"
                                >
                                  Studio
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Approved Dev Command Runner */}
                      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3 space-y-2">
                        <span className="text-xs font-semibold text-white">
                          Approved Dev Commands
                        </span>
                        <div className="grid grid-cols-2 gap-2">
                          <select
                            aria-label="Project target"
                            value={selectedDevProject}
                            onChange={(e) => setSelectedDevProject(e.target.value)}
                            className="rounded-xl border border-white/10 bg-[#120e22] px-2.5 py-2 text-xs text-white focus:outline-none"
                          >
                            {devTools.projects.map((p) => (
                              <option key={p.key} value={p.key}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                          <select
                            aria-label="Approved dev command"
                            value={selectedDevCmd}
                            onChange={(e) => setSelectedDevCmd(e.target.value)}
                            className="rounded-xl border border-white/10 bg-[#120e22] px-2.5 py-2 text-xs text-white focus:outline-none"
                          >
                            {devTools.allowed_commands.map((c) => (
                              <option key={c.key} value={c.key}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <button
                          type="button"
                          disabled={devCmdBusy}
                          onClick={() => void handleRunDevCmd()}
                          className="w-full cursor-pointer rounded-xl bg-violet-500/30 py-2 text-xs font-semibold text-white hover:bg-violet-500/45 disabled:opacity-50"
                        >
                          {devCmdBusy ? "Running..." : "Run Allowlisted Command"}
                        </button>
                        {devCmdOutput && (
                          <pre className="max-h-36 overflow-auto rounded-xl bg-black/45 p-2.5 text-[10px] leading-relaxed text-violet-100 font-mono-tabular">
                            {devCmdOutput.stdout || devCmdOutput.stderr || "(no output)"}
                          </pre>
                        )}
                      </div>
                    </div>
                  )}

                  {windowsCatalog &&
                    Object.keys(windowsCatalog.projects).length > 0 &&
                    !devTools && (
                      <div className="space-y-1.5">
                        <span className="text-xs font-medium uppercase tracking-wider text-violet-200/50">
                          Configured Projects
                        </span>
                        {Object.entries(windowsCatalog.projects).map(([key, path]) => (
                          <div
                            key={key}
                            className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold capitalize text-white">
                                {key}
                              </p>
                              <p className="truncate text-[11px] text-violet-200/55">
                                {path}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                void onQuickWindowsAction("/files/open-folder", {
                                  target: key,
                                  open_in_vscode: true,
                                })
                              }
                              className="cursor-pointer rounded-lg bg-violet-500/25 px-2 py-1 text-[11px] font-medium text-white hover:bg-violet-500/40"
                            >
                              VS Code
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                </>
              )}

              {/* TAB 3: PERSONAL NOTES & TASKS */}
              {activeTab === "notes" && (
                <>
                  {/* Tasks Section */}
                  <div className="space-y-2.5">
                    <span className="text-xs font-medium uppercase tracking-wider text-violet-200/50">
                      Tasks ({tasks.filter((t) => !t.done).length} open)
                    </span>
                    <form onSubmit={handleCreateTask} className="flex gap-1.5">
                      <input
                        type="text"
                        value={taskInput}
                        onChange={(e) => setTaskInput(e.target.value)}
                        placeholder="Add task or say 'Zoya, add a task...'"
                        className="flex-1 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs text-white placeholder:text-violet-200/35 focus:border-violet-400/50 focus:outline-none"
                      />
                      <select
                        aria-label="Task priority"
                        value={taskPriority}
                        onChange={(e) =>
                          setTaskPriority(e.target.value as TaskPriority)
                        }
                        className="rounded-xl border border-white/10 bg-[#120e22] px-2 text-xs text-white focus:outline-none"
                      >
                        <option value="low">Low</option>
                        <option value="normal">Normal</option>
                        <option value="high">High</option>
                      </select>
                      <button
                        type="submit"
                        aria-label="Add task"
                        className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl bg-violet-500/30 text-white hover:bg-violet-500/45"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </form>

                    {tasks.length === 0 ? (
                      <p className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-center text-xs text-violet-200/60">
                        No tasks yet. Tell Zoya: &ldquo;Add a high priority task to push EduNex.&rdquo;
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {tasks.map((task) => (
                          <div
                            key={task.id}
                            className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5"
                          >
                            <button
                              type="button"
                              onClick={() => onToggleTask(task.id)}
                              className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
                            >
                              <span
                                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                  task.done
                                    ? "border-emerald-400 bg-emerald-500/30 text-emerald-100"
                                    : "border-white/25"
                                }`}
                              >
                                {task.done && <Check className="h-3 w-3" />}
                              </span>
                              <span
                                className={`truncate text-xs ${
                                  task.done
                                    ? "text-violet-200/45 line-through"
                                    : "text-white font-medium"
                                }`}
                              >
                                {task.title}
                              </span>
                            </button>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {task.priority === "high" && !task.done && (
                                <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] text-rose-200">
                                  High
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => onDeleteTask(task.id)}
                                aria-label="Delete task"
                                className="cursor-pointer rounded-lg p-1 text-violet-200/50 hover:text-rose-200"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Notes Section */}
                  <div className="space-y-2.5 border-t border-white/10 pt-3">
                    <span className="text-xs font-medium uppercase tracking-wider text-violet-200/50">
                      Personal Notes ({notes.length})
                    </span>
                    <form
                      onSubmit={handleCreateNote}
                      className="space-y-2 rounded-2xl border border-white/10 bg-white/[0.03] p-3"
                    >
                      <input
                        type="text"
                        value={noteTitle}
                        onChange={(e) => setNoteTitle(e.target.value)}
                        placeholder="Note title"
                        className="w-full rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-xs text-white placeholder:text-violet-200/35 focus:outline-none"
                      />
                      <textarea
                        rows={2}
                        value={noteContent}
                        onChange={(e) => setNoteContent(e.target.value)}
                        placeholder="Write a note or say 'Zoya, take a note...'"
                        className="w-full resize-none rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-xs text-white placeholder:text-violet-200/35 focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="w-full cursor-pointer rounded-xl bg-violet-500/25 py-1.5 text-xs font-medium text-white hover:bg-violet-500/40"
                      >
                        Save Note
                      </button>
                    </form>

                    {notes.map((note) => (
                      <div
                        key={note.id}
                        className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                            <FileText className="h-3.5 w-3.5 text-violet-300" />
                            {note.title}
                          </span>
                          <button
                            type="button"
                            onClick={() => onDeleteNote(note.id)}
                            aria-label="Delete note"
                            className="cursor-pointer rounded p-1 text-violet-200/50 hover:text-rose-200"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <p className="whitespace-pre-wrap text-xs text-violet-200/75">
                          {note.content}
                        </p>
                      </div>
                    ))}
                  </div>
                </>
              )}

              {/* TAB 4: TIMERS */}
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

              {/* TAB 5: TRANSCRIPTS, LINKS & SECURITY AUDIT LOGS */}
              {activeTab === "links" && (
                <>
                  {/* Conversation History */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium uppercase tracking-wider text-violet-200/50">
                        Voice History
                      </span>
                      {history.length > 0 && (
                        <button
                          type="button"
                          onClick={onClearHistory}
                          className="cursor-pointer text-xs text-violet-300/70 hover:text-rose-300"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    {history.length === 0 ? (
                      <p className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-violet-200/60">
                        Live transcripts of your voice conversations with Zoya appear here automatically.
                      </p>
                    ) : (
                      <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                        {history.slice(0, 30).map((entry) => (
                          <div
                            key={entry.id}
                            className={`rounded-xl border px-3 py-2 text-xs ${
                              entry.role === "user"
                                ? "border-indigo-400/25 bg-indigo-500/10 text-indigo-100"
                                : "border-violet-400/25 bg-violet-500/10 text-violet-100"
                            }`}
                          >
                            <div className="flex items-center justify-between text-[10px] opacity-65">
                              <span className="font-semibold uppercase">
                                {entry.role === "user" ? "You" : "Zoya"}
                              </span>
                              <span>{formatRelativeTime(entry.timestamp)}</span>
                            </div>
                            <p className="mt-0.5 leading-snug">{entry.text}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Recently Opened Links */}
                  <div className="space-y-2 border-t border-white/10 pt-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium uppercase tracking-wider text-violet-200/50">
                        Recently Opened Links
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
                      <p className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-violet-200/60">
                        Sites opened via YouTube, Google, or playlists appear here.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {links.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => onOpenLink(item.url)}
                            className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-left transition-colors hover:border-violet-400/35 hover:bg-violet-500/10"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-medium text-white">
                                {item.title}
                              </p>
                              <p className="mt-0.5 truncate text-[11px] text-violet-200/60">
                                {item.subtitle} · {formatRelativeTime(item.openedAt)}
                              </p>
                            </div>
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-violet-200 group-hover:bg-violet-500/25 group-hover:text-white">
                              <ExternalLink className="h-3.5 w-3.5" />
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Windows Bridge Security Audit Log */}
                  {windowsStatus === "connected" && windowsLogs.length > 0 && (
                    <div className="space-y-2 border-t border-white/10 pt-3">
                      <span className="text-xs font-medium uppercase tracking-wider text-violet-200/50">
                        Windows Action Audit Log
                      </span>
                      <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                        {windowsLogs.map((log) => (
                          <div
                            key={log.id}
                            className="rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-[11px]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-white">
                                {log.action} · {log.target}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] ${
                                  log.status === "ok"
                                    ? "bg-emerald-500/20 text-emerald-200"
                                    : log.status === "confirm_required"
                                      ? "bg-amber-500/20 text-amber-200"
                                      : "bg-rose-500/20 text-rose-200"
                                }`}
                              >
                                {log.status}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-violet-200/60">
                              {log.detail}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* TAB 6: MEMORY & PRIVACY */}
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

                  {/* Voice Picker */}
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

                  {/* Assistant Behavior & Privacy Toggles */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
                      <div className="flex items-center gap-3 pr-3">
                        <MessageSquareText className="h-4 w-4 shrink-0 text-violet-300" />
                        <div>
                          <p className="text-xs font-semibold text-white">
                            Live Voice Captions
                          </p>
                          <p className="text-[11px] text-violet-200/60">
                            Show real-time voice transcription on main stage
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={onToggleLiveCaptions}
                        className={`min-h-[34px] shrink-0 cursor-pointer rounded-xl px-3 text-xs font-semibold transition-colors ${
                          memory.showLiveCaptions
                            ? "bg-violet-500/35 text-white border border-violet-400/50"
                            : "bg-white/5 text-violet-200/70 border border-white/10"
                        }`}
                      >
                        {memory.showLiveCaptions ? "On" : "Off"}
                      </button>
                    </div>

                    <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
                      <div className="flex items-center gap-3 pr-3">
                        <Link2 className="h-4 w-4 shrink-0 text-violet-300" />
                        <div>
                          <p className="text-xs font-semibold text-white">
                            Companion Auto-Tab
                          </p>
                          <p className="text-[11px] text-violet-200/60">
                            Link a dedicated tab if pop-ups are blocked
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
