import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  Bell,
  Brain,
  Check,
  CheckSquare,
  Clock,
  ExternalLink,
  Globe,
  Link2,
  Mic,
  MicOff,
  Monitor,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { playTimerChime, playWakeChime } from "./audio/AudioStreamer";
import {
  BrowserWakeWordListener,
  WakeWordStatus,
} from "./audio/WakeWordListener";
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
  loadZoyaHistory,
  loadZoyaLinks,
  loadZoyaMemory,
  loadZoyaNotes,
  loadZoyaTasks,
  loadZoyaTimers,
  recordZoyaLink,
  removeMemoryFact,
  saveZoyaHistory,
  saveZoyaLinks,
  saveZoyaMemory,
  saveZoyaNotes,
  saveZoyaTasks,
  saveZoyaTimers,
  TaskPriority,
  TimerKind,
  WakeLanguageType,
  ZoyaLinkItem,
  ZoyaMemoryProfile,
  ZoyaNoteItem,
  ZoyaTaskItem,
  ZoyaTimerItem,
  ZoyaTranscriptEntry,
  ZoyaVibeMode,
} from "./storage/zoyaStore";
import {
  hasLinkedAutoTab,
  linkAutoTab,
  openUrlAutomatically,
  ToolActionEvent,
  VisualMood,
} from "./tools/browserTools";
import {
  checkWindowsBridgeHealth,
  confirmPendingWindowsAction,
  controlWakeWord,
  DevToolsSnapshot,
  DiscoveredWindowsApp,
  executeWindowsBridgeDirect,
  fetchDevTools,
  fetchDiscoveredApps,
  fetchWakeWordStatus,
  fetchWindowsCatalog,
  fetchWindowsLogs,
  fetchWindowsSystemInfo,
  getWindowsBridgeConfig,
  openAllowedWindowsApp,
  PendingWindowsConfirmation,
  refreshDiscoveredApps,
  setWindowsBridgeConfig,
  WindowsAuditLogItem,
  WindowsBridgeStatus,
  WindowsCatalog,
  WindowsExecutionStatus,
  WindowsSystemInfo,
  WindowsWakeWordState,
} from "./tools/windowsBridge";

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
  const [notes, setNotes] = useState<ZoyaNoteItem[]>(() => loadZoyaNotes());
  const [tasks, setTasks] = useState<ZoyaTaskItem[]>(() => loadZoyaTasks());
  const [history, setHistory] = useState<ZoyaTranscriptEntry[]>(() =>
    loadZoyaHistory()
  );
  const [liveCaption, setLiveCaption] = useState<{
    role: "user" | "zoya";
    text: string;
  } | null>(null);
  const [browserWakeStatus, setBrowserWakeStatus] =
    useState<WakeWordStatus>("disabled");
  const [wakeHeardText, setWakeHeardText] = useState<string>("");
  const [mood, setMood] = useState<VisualMood>("violet");
  const [isMuted, setIsMuted] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [latestAction, setLatestAction] = useState<ToolActionEvent | null>(
    null
  );
  const [autoTabLinked, setAutoTabLinked] = useState(() => hasLinkedAutoTab());
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("windows");

  // Windows 11 Desktop Bridge state
  const [windowsStatus, setWindowsStatus] =
    useState<WindowsBridgeStatus>("offline");
  const [windowsPort, setWindowsPort] = useState(
    () => getWindowsBridgeConfig().port
  );
  const [windowsToken, setWindowsToken] = useState("");
  const [windowsCatalog, setWindowsCatalog] = useState<WindowsCatalog | null>(
    null
  );
  const [windowsSystemInfo, setWindowsSystemInfo] =
    useState<WindowsSystemInfo | null>(null);
  const [windowsExecStatus, setWindowsExecStatus] =
    useState<WindowsExecutionStatus | null>(null);
  const [pendingWinConfirm, setPendingWinConfirm] =
    useState<PendingWindowsConfirmation | null>(null);
  const [discoveredApps, setDiscoveredApps] = useState<DiscoveredWindowsApp[]>(
    []
  );
  const [appCategories, setAppCategories] = useState<string[]>([]);
  const [devTools, setDevTools] = useState<DevToolsSnapshot | null>(null);
  const [windowsLogs, setWindowsLogs] = useState<WindowsAuditLogItem[]>([]);
  const [winWakeState, setWinWakeState] = useState<WindowsWakeWordState | null>(
    null
  );

  const sessionRef = useRef<LiveSession | null>(null);
  const wakeListenerRef = useRef<BrowserWakeWordListener | null>(null);
  const lastWinWakeIdRef = useRef<number>(0);
  const liveCaptionRef = useRef<{ role: "user" | "zoya"; text: string } | null>(
    null
  );
  const actionTimerRef = useRef<number | null>(null);
  const memoryRef = useRef<ZoyaMemoryProfile>(memory);
  const timersRef = useRef<ZoyaTimerItem[]>(timers);
  const notesRef = useRef<ZoyaNoteItem[]>(notes);
  const tasksRef = useRef<ZoyaTaskItem[]>(tasks);
  const sessionStateRef = useRef<SessionState>(sessionState);
  const windowsStatusRef = useRef<WindowsBridgeStatus>(windowsStatus);
  const windowsCatalogRef = useRef<WindowsCatalog | null>(windowsCatalog);

  useEffect(() => {
    memoryRef.current = memory;
    saveZoyaMemory(memory);
  }, [memory]);

  useEffect(() => {
    timersRef.current = timers;
    saveZoyaTimers(timers);
  }, [timers]);

  useEffect(() => {
    notesRef.current = notes;
    saveZoyaNotes(notes);
  }, [notes]);

  useEffect(() => {
    tasksRef.current = tasks;
    saveZoyaTasks(tasks);
  }, [tasks]);

  useEffect(() => {
    saveZoyaHistory(history);
  }, [history]);

  useEffect(() => {
    sessionStateRef.current = sessionState;
  }, [sessionState]);

  useEffect(() => {
    windowsStatusRef.current = windowsStatus;
  }, [windowsStatus]);

  useEffect(() => {
    windowsCatalogRef.current = windowsCatalog;
  }, [windowsCatalog]);

  const showActionBanner = useCallback((event: ToolActionEvent) => {
    setLatestAction(event);
    setAutoTabLinked(hasLinkedAutoTab());
    if (actionTimerRef.current) {
      window.clearTimeout(actionTimerRef.current);
    }
    actionTimerRef.current = window.setTimeout(() => {
      setLatestAction(null);
    }, event.popupBlocked || event.isError ? 11000 : 6000);
  }, []);

  const refreshWindowsBridge = useCallback(async () => {
    const res = await checkWindowsBridgeHealth();
    setWindowsStatus(res.status);
    if (res.status === "connected") {
      const [cat, info, disc, dev, logs, wake] = await Promise.all([
        fetchWindowsCatalog(),
        fetchWindowsSystemInfo(),
        fetchDiscoveredApps(),
        fetchDevTools(),
        fetchWindowsLogs(30),
        fetchWakeWordStatus(lastWinWakeIdRef.current),
      ]);
      if (cat) setWindowsCatalog(cat);
      if (info) setWindowsSystemInfo(info);
      if (disc) {
        setDiscoveredApps(disc.apps);
        setAppCategories(disc.categories);
      }
      if (dev) setDevTools(dev);
      setWindowsLogs(logs);
      if (wake) {
        setWinWakeState(wake);
        if (wake.latest_event_id > lastWinWakeIdRef.current) {
          lastWinWakeIdRef.current = wake.latest_event_id;
        }
      }
    }
    return res;
  }, []);

  useEffect(() => {
    void refreshWindowsBridge();
    const interval = window.setInterval(() => {
      void refreshWindowsBridge();
    }, 9000);
    return () => window.clearInterval(interval);
  }, [refreshWindowsBridge]);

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
      onTranscript: ({ role, text }) => {
        const clean = text.trim();
        if (!clean) return;
        const prev = liveCaptionRef.current;
        if (prev && prev.role === role) {
          const next = { role, text: `${prev.text} ${clean}`.trim() };
          liveCaptionRef.current = next;
          setLiveCaption(next);
        } else {
          if (prev && prev.text.trim()) {
            setHistory((h) => [
              {
                id: `hist_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                role: prev.role,
                text: prev.text,
                timestamp: Date.now(),
              },
              ...h,
            ].slice(0, 80));
          }
          const next = { role, text: clean };
          liveCaptionRef.current = next;
          setLiveCaption(next);
        }
      },
      onTurnComplete: () => {
        const prev = liveCaptionRef.current;
        if (prev && prev.text.trim()) {
          setHistory((h) => [
            {
              id: `hist_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              role: prev.role,
              text: prev.text,
              timestamp: Date.now(),
            },
            ...h,
          ].slice(0, 80));
          liveCaptionRef.current = null;
        }
      },
      onManageNote: ({ action, title, content, keyword }) => {
        const current = notesRef.current;
        if (action === "list") {
          return {
            success: true,
            notes: current.slice(0, 15).map((n) => ({
              id: n.id,
              title: n.title,
              content: n.content,
            })),
          };
        }
        if (action === "delete") {
          const needle = (keyword || title || "").toLowerCase().trim();
          const remaining = needle
            ? current.filter(
                (n) =>
                  !n.title.toLowerCase().includes(needle) &&
                  !n.content.toLowerCase().includes(needle)
              )
            : current.slice(1);
          const removed = current.length - remaining.length;
          setNotes(remaining);
          return { success: removed > 0, removed };
        }
        const text = (content || title || "").trim();
        if (!text) return { success: false, error: "Note content cannot be empty." };
        const now = Date.now();
        const item: ZoyaNoteItem = {
          id: `note_${now}_${Math.random().toString(36).slice(2, 6)}`,
          title: (title || "Voice Note").trim(),
          content: text,
          createdAt: now,
          updatedAt: now,
        };
        setNotes((prev) => [item, ...prev].slice(0, 50));
        return { success: true, note: item };
      },
      onManageTask: ({ action, title, priority, dueText, keyword }) => {
        const current = tasksRef.current;
        if (action === "list") {
          return {
            success: true,
            tasks: current.slice(0, 20),
          };
        }
        const needle = (keyword || title || "").toLowerCase().trim();
        if (action === "complete") {
          let updatedCount = 0;
          setTasks(
            current.map((t) => {
              if (!needle || t.title.toLowerCase().includes(needle)) {
                updatedCount++;
                return { ...t, done: true };
              }
              return t;
            })
          );
          return { success: updatedCount > 0, completed: updatedCount };
        }
        if (action === "delete") {
          const next = needle
            ? current.filter((t) => !t.title.toLowerCase().includes(needle))
            : current.slice(1);
          const removed = current.length - next.length;
          setTasks(next);
          return { success: removed > 0, removed };
        }
        const taskTitle = (title || "").trim();
        if (!taskTitle) return { success: false, error: "Task title is required." };
        const item: ZoyaTaskItem = {
          id: `task_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          title: taskTitle,
          done: false,
          priority: priority || "normal",
          dueText,
          createdAt: Date.now(),
        };
        setTasks((prev) => [item, ...prev].slice(0, 50));
        return { success: true, task: item };
      },
      onWindowsStatusChange: (st) => setWindowsStatus(st),
      onWindowsExecutionStatus: (exec) => setWindowsExecStatus(exec),
      onWindowsConfirmation: (pending) => setPendingWinConfirm(pending),
      onWindowsSystemInfo: (info) => setWindowsSystemInfo(info),
    });

    sessionRef.current = session;

    return () => {
      if (actionTimerRef.current) {
        window.clearTimeout(actionTimerRef.current);
      }
      void session.disconnect();
    };
  }, [createTimer, manageTimersFromTool, showActionBanner]);

  const handleWakeTrigger = useCallback(
    (phrase: string, trailingCommand?: string) => {
      if (sessionStateRef.current !== "disconnected") return;
      if (memoryRef.current.wakeChimeEnabled) {
        playWakeChime();
      }
      const cleanCmd = trailingCommand?.trim();
      showActionBanner({
        id: `wake_${Date.now()}`,
        name: "windowsAction",
        label: cleanCmd
          ? `"${phrase}" → ${cleanCmd}`
          : `Wake word detected: "${phrase}"`,
        detail: cleanCmd
          ? "Executing command now…"
          : "Activating Zoya voice session…",
        autoOpened: true,
        timestamp: Date.now(),
      });
      void sessionRef.current?.connect(
        memoryRef.current.voice,
        memoryRef.current.vibeMode,
        memoryRef.current,
        {
          status: windowsStatusRef.current,
          catalog: windowsCatalogRef.current,
        },
        cleanCmd
      );
    },
    [showActionBanner]
  );

  // Browser standby wake-word listener ("Hey Zoya" / "Hello Zoya" / Bengali)
  useEffect(() => {
    const listener = new BrowserWakeWordListener({
      language: memoryRef.current.wakeLanguage,
      onWakeDetected: handleWakeTrigger,
      onInterimHeard: (text) => {
        setWakeHeardText(text);
      },
      onStatusChange: (status, err) => {
        setBrowserWakeStatus(status);
        if (
          err &&
          (status === "permission_denied" ||
            status === "unsupported" ||
            status === "error")
        ) {
          setErrorMessage(err);
          if (status === "permission_denied" || status === "unsupported") {
            setMemory((prev) => ({ ...prev, wakeWordEnabled: false }));
          }
        }
      },
    });
    wakeListenerRef.current = listener;
    return () => {
      listener.stop();
    };
  }, [handleWakeTrigger]);

  useEffect(() => {
    wakeListenerRef.current?.setLanguage(memory.wakeLanguage);
  }, [memory.wakeLanguage]);

  useEffect(() => {
    const listener = wakeListenerRef.current;
    if (!listener) return;
    if (memory.wakeWordEnabled && sessionState === "disconnected") {
      listener.start();
    } else {
      listener.stop();
    }
  }, [memory.wakeWordEnabled, sessionState]);

  // Global keyboard shortcut: Alt + Z (or Ctrl + Shift + Z) to wake or toggle Zoya immediately
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (inInput) return;

      const isAltZ = ev.altKey && !ev.ctrlKey && !ev.metaKey && ev.code === "KeyZ";
      const isCtrlShiftZ = (ev.ctrlKey || ev.metaKey) && ev.shiftKey && ev.code === "KeyZ";
      if (!isAltZ && !isCtrlShiftZ) return;

      ev.preventDefault();
      if (sessionStateRef.current === "disconnected") {
        handleWakeTrigger("Alt+Z Shortcut");
      } else if (sessionStateRef.current === "speaking") {
        sessionRef.current?.interruptSpeaking();
      } else {
        void sessionRef.current?.disconnect();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleWakeTrigger]);

  useEffect(() => {
    if (!wakeHeardText) return;
    const t = window.setTimeout(() => setWakeHeardText(""), 3500);
    return () => window.clearTimeout(t);
  }, [wakeHeardText]);

  const handleToggleWakeWord = useCallback(() => {
    const nextEnabled = !memoryRef.current.wakeWordEnabled;
    setErrorMessage(null);
    setMemory((prev) => ({
      ...prev,
      wakeWordEnabled: nextEnabled,
    }));
    // Start/stop synchronously inside the user click gesture for reliable Chrome/Edge mic activation.
    if (nextEnabled && sessionStateRef.current === "disconnected") {
      wakeListenerRef.current?.start();
    } else if (!nextEnabled) {
      wakeListenerRef.current?.stop();
    }
  }, []);

  // Poll Windows Bridge background wake-word events when connected & enabled
  useEffect(() => {
    if (windowsStatus !== "connected" || !memory.wakeWordEnabled) return;
    const id = window.setInterval(async () => {
      const wake = await fetchWakeWordStatus(lastWinWakeIdRef.current);
      if (!wake) return;
      setWinWakeState(wake);
      if (wake.latest_event_id > lastWinWakeIdRef.current) {
        lastWinWakeIdRef.current = wake.latest_event_id;
      }
      if (wake.pending_events && wake.pending_events.length > 0) {
        const latest = wake.pending_events[wake.pending_events.length - 1];
        handleWakeTrigger(latest.phrase);
      }
    }, 1800);
    return () => window.clearInterval(id);
  }, [windowsStatus, memory.wakeWordEnabled, handleWakeTrigger]);

  // Call duration timer
  useEffect(() => {
    if (
      sessionState !== "listening" &&
      sessionState !== "thinking" &&
      sessionState !== "speaking"
    ) {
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
      ? memory.wakeWordEnabled &&
        (browserWakeStatus === "standby" || Boolean(winWakeState?.running))
        ? "standby"
        : hasConnectedOnce
          ? "disconnected"
          : "idle"
      : sessionState;

  const isLive =
    sessionState === "listening" ||
    sessionState === "thinking" ||
    sessionState === "speaking";

  const handlePrimaryAction = async () => {
    const session = sessionRef.current;
    if (!session) return;

    if (sessionState === "disconnected") {
      await session.connect(memory.voice, memory.vibeMode, memory, {
        status: windowsStatusRef.current,
        catalog: windowsCatalogRef.current,
      });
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

  const handleConnectWindows = async (port: number, token: string) => {
    setWindowsPort(port);
    setWindowsToken(token);
    setWindowsBridgeConfig(port, token);
    const res = await refreshWindowsBridge();

    const ok = res.status === "connected";
    const label =
      res.status === "connected"
        ? "Windows Bridge Connected"
        : res.status === "needs_pairing"
          ? "Pairing Token Required"
          : res.status === "not_windows"
            ? "Non-Windows Host Detected"
            : "Bridge Connection Failed";

    const detail =
      res.status === "connected"
        ? `Connected to http://127.0.0.1:${port}${res.os ? ` (${res.os})` : ""}.`
        : res.errorDetail ||
          `Could not verify Windows Bridge at http://127.0.0.1:${port}.`;

    setWindowsExecStatus({
      ok,
      label,
      detail,
      endpoint: "/health",
      timestamp: Date.now(),
    });

    showActionBanner({
      id: `win_connect_${Date.now()}`,
      name: "windowsAction",
      label,
      detail,
      isError: !ok,
      autoOpened: ok,
      timestamp: Date.now(),
    });
  };

  const handleOpenAllowedApp = async (appKey: string) => {
    const out = await openAllowedWindowsApp(appKey);
    if (out.bridgeOffline) {
      setWindowsStatus("offline");
    } else if (out.needsPairing) {
      setWindowsStatus("needs_pairing");
    } else if (out.ok) {
      setWindowsStatus("connected");
    }

    const execStatus: WindowsExecutionStatus = {
      ok: out.ok,
      label: out.label,
      detail: out.message,
      appName: out.appName,
      endpoint: out.endpoint,
      timestamp: Date.now(),
    };
    setWindowsExecStatus(execStatus);

    showActionBanner({
      id: `win_open_${Date.now()}`,
      name: "windowsAction",
      label: out.label,
      detail: out.message,
      isError: !out.ok,
      autoOpened: out.ok,
      timestamp: Date.now(),
    });
  };

  const handleRequestCloseApp = (appKey: string) => {
    setPendingWinConfirm({
      id: `win_close_${Date.now()}`,
      kind: "close_app",
      title: `Close ${appKey}?`,
      detail: `Zoya will gracefully close running ${appKey} processes.`,
      endpoint: "/apps/close",
      payload: { app_name: appKey },
      createdAt: Date.now(),
    });
  };

  const handleRequestPowerAction = (
    action: "lock" | "sleep" | "restart" | "shutdown"
  ) => {
    setPendingWinConfirm({
      id: `win_power_${Date.now()}`,
      kind: "system_power",
      title: `Confirm Windows ${action.toUpperCase()}?`,
      detail:
        action === "lock"
          ? "Lock your Windows 11 workstation immediately."
          : `Execute Windows 11 ${action}? Save open work before approving.`,
      endpoint: "/system/power",
      payload: { action },
      createdAt: Date.now(),
    });
  };

  const handleQuickWindowsAction = async (
    path: string,
    body?: Record<string, unknown>
  ): Promise<Record<string, unknown> | null> => {
    const out = await executeWindowsBridgeDirect(path, body);
    const label = out.ok ? "Windows command complete" : "Windows command failed";
    setWindowsExecStatus({
      ok: out.ok,
      label,
      detail: out.message,
      endpoint: path,
      timestamp: Date.now(),
    });
    showActionBanner({
      id: `win_quick_${Date.now()}`,
      name: "windowsAction",
      label,
      detail: out.message,
      isError: !out.ok,
      autoOpened: out.ok,
      timestamp: Date.now(),
    });
    return out.data ?? null;
  };

  const handleApproveWindowsConfirmation = async () => {
    if (!pendingWinConfirm) return;
    const item = pendingWinConfirm;
    setPendingWinConfirm(null);
    const out = await confirmPendingWindowsAction(item);
    const label = out.ok ? item.title.replace(/\?$/, "") : "Action failed";
    setWindowsExecStatus({
      ok: out.ok,
      label,
      detail: out.message,
      endpoint: item.endpoint,
      timestamp: Date.now(),
    });
    showActionBanner({
      id: `win_confirmed_${Date.now()}`,
      name: "windowsAction",
      label,
      detail: out.message,
      isError: !out.ok,
      autoOpened: out.ok,
      timestamp: Date.now(),
    });
  };

  const handleControlWinWakeWord = async (
    action:
      | "start"
      | "stop"
      | "mic_allow"
      | "mic_deny"
      | "enable_autostart"
      | "disable_autostart"
      | "test_trigger"
  ) => {
    const res = await controlWakeWord(action);
    setWinWakeState(res);
    showActionBanner({
      id: `win_wake_${Date.now()}`,
      name: "windowsAction",
      label: res.ok ? "Wake Word Updated" : "Wake Word Error",
      detail: res.message || res.error || `Engine: ${res.engine}`,
      isError: !res.ok,
      autoOpened: res.ok,
      timestamp: Date.now(),
    });
  };

  const handleRefreshAppsCatalog = async () => {
    await refreshDiscoveredApps();
    const disc = await fetchDiscoveredApps();
    if (disc) {
      setDiscoveredApps(disc.apps);
      setAppCategories(disc.categories);
    }
  };

  const activeRunningTimer = timers.find((t) => t.status === "running");
  const ringingTimers = timers.filter((t) => t.status === "ringing");

  const statusText =
    visualState === "standby"
      ? 'Standby · Say "Hey Zoya"'
      : visualState === "idle"
        ? memory.wakeWordEnabled && browserWakeStatus === "starting"
          ? "Starting Wake Mic…"
          : memory.wakeWordEnabled && browserWakeStatus === "error"
            ? "Wake Error — Tap Wake"
            : "Ready"
        : visualState === "disconnected"
          ? memory.wakeWordEnabled && browserWakeStatus === "error"
            ? "Wake Error — Tap Wake"
            : "Disconnected"
          : visualState === "connecting"
            ? "Connecting"
            : visualState === "thinking"
              ? "Thinking"
              : visualState === "speaking"
                ? "Speaking"
                : isMuted
                  ? "Muted"
                  : "Listening";

  const statusTone =
    visualState === "speaking"
      ? "text-fuchsia-300"
      : visualState === "thinking"
        ? "text-pink-300"
        : visualState === "standby"
          ? "text-emerald-300"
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

      {/* Top Bar: Zoya AI Branding + Windows Status + Vibe Mode + Hub */}
      <header className="relative z-20 mx-auto flex w-full max-w-6xl items-center justify-between gap-2.5 px-4 pt-4 pb-1 sm:px-8 sm:pt-6">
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
          {/* Wake Word Standby Toggle ("Hey Zoya") */}
          <button
            type="button"
            onClick={handleToggleWakeWord}
            title='Toggle hands-free "Hey Zoya" wake word standby'
            className={`inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 backdrop-blur-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 ${
              memory.wakeWordEnabled
                ? browserWakeStatus === "error"
                  ? "border-rose-400/45 bg-rose-500/15 text-rose-100"
                  : "border-emerald-400/45 bg-emerald-500/15 text-emerald-100"
                : "border-white/10 bg-white/[0.04] text-violet-200/75 hover:bg-white/10"
            }`}
          >
            <Mic className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">
              {memory.wakeWordEnabled
                ? browserWakeStatus === "standby"
                  ? "Hey Zoya On"
                  : browserWakeStatus === "starting"
                    ? "Starting…"
                    : browserWakeStatus === "error"
                      ? "Wake Retry"
                      : "Hey Zoya On"
                : "Wake Off"}
            </span>
          </button>

          {/* Windows Desktop Bridge Status Indicator */}
          <button
            type="button"
            onClick={() => {
              setDrawerTab("windows");
              setDrawerOpen(true);
            }}
            title="Windows 11 Desktop Bridge connection status"
            className={`inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 backdrop-blur-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 ${
              windowsStatus === "connected"
                ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-100"
                : windowsStatus === "needs_pairing"
                  ? "border-amber-400/40 bg-amber-500/15 text-amber-100"
                  : "border-white/10 bg-white/[0.04] text-violet-200/75 hover:bg-white/10"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                windowsStatus === "connected"
                  ? "bg-emerald-400"
                  : windowsStatus === "needs_pairing"
                    ? "bg-amber-400"
                    : "bg-rose-400/80"
              }`}
              aria-hidden="true"
            />
            <Monitor className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">
              {windowsStatus === "connected"
                ? "Win 11"
                : windowsStatus === "needs_pairing"
                  ? "Pair Win"
                  : "Win Off"}
            </span>
          </button>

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
            className="hidden xl:flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-1 backdrop-blur-md"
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
            <span className="hidden lg:inline">
              {autoTabLinked ? "Auto-Tab On" : "Auto-Tab"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open Zoya Hub for Windows, links, timers, and memory"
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

        {/* Standby Wake Word Interim Feedback or Live Voice Transcription Overlay */}
        <AnimatePresence>
          {visualState === "standby" && wakeHeardText ? (
            <motion.div
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              className="mt-2.5 max-w-md rounded-xl border border-emerald-400/20 bg-emerald-950/40 px-3 py-1.5 text-center backdrop-blur-md"
            >
              <span className="text-[11px] text-emerald-200/80">
                Heard: &ldquo;{wakeHeardText}&rdquo;
              </span>
            </motion.div>
          ) : (
            memory.showLiveCaptions && liveCaption && liveCaption.text && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                className="mt-3 max-w-lg rounded-2xl border border-white/10 bg-[#0e0a1c]/80 px-4 py-2 text-center backdrop-blur-xl shadow-lg"
              >
                <span className="mr-1.5 text-[10px] font-semibold uppercase tracking-wider text-violet-300/80">
                  {liveCaption.role === "user" ? "You:" : "Zoya:"}
                </span>
                <span className="text-xs leading-relaxed text-violet-50">
                  {liveCaption.text}
                </span>
              </motion.div>
            )
          )}
        </AnimatePresence>
      </main>

      {/* Bottom Ergonomic Controls + Sensitive Confirmation + Ringing Alerts + Action Toast */}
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

        {/* Sensitive Windows Operation Confirmation Card */}
        <AnimatePresence>
          {pendingWinConfirm && (
            <motion.div
              initial={{ opacity: 0, y: 8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-amber-400/45 bg-[#1b1408]/92 px-4 py-3 backdrop-blur-xl shadow-lg"
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-200">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">
                    {pendingWinConfirm.title}
                  </p>
                  <p className="truncate text-xs text-amber-100/75">
                    {pendingWinConfirm.detail}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPendingWinConfirm(null)}
                  className="min-h-[38px] cursor-pointer rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleApproveWindowsConfirmation()}
                  className="min-h-[38px] cursor-pointer rounded-xl bg-amber-500/40 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500/55"
                >
                  Approve
                </button>
              </div>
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
              className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 backdrop-blur-xl ${
                latestAction.isError
                  ? "border-rose-500/35 bg-rose-950/75"
                  : "border-violet-400/20 bg-[#110d20]/85"
              }`}
            >
              <div className="flex min-w-0 items-center gap-3">
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    latestAction.isError
                      ? "bg-rose-500/25 text-rose-200"
                      : "bg-violet-500/20 text-violet-200"
                  }`}
                >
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
                  ) : latestAction.name === "manageNote" ||
                    latestAction.name === "manageTask" ? (
                    <CheckSquare className="h-4 w-4" />
                  ) : latestAction.name === "windowsAction" ? (
                    <Monitor className="h-4 w-4" />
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
                    <p className="truncate text-xs text-violet-200/65">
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
        history={history}
        onClearHistory={() => {
          setHistory([]);
          saveZoyaHistory([]);
        }}
        notes={notes}
        onAddNote={(title, content) => {
          const now = Date.now();
          setNotes((prev) => [
            {
              id: `note_${now}_${Math.random().toString(36).slice(2, 6)}`,
              title,
              content,
              createdAt: now,
              updatedAt: now,
            },
            ...prev,
          ].slice(0, 50));
        }}
        onDeleteNote={(id) => {
          setNotes((prev) => prev.filter((n) => n.id !== id));
        }}
        tasks={tasks}
        onAddTask={(title, priority: TaskPriority) => {
          setTasks((prev) => [
            {
              id: `task_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              title,
              done: false,
              priority,
              createdAt: Date.now(),
            },
            ...prev,
          ].slice(0, 50));
        }}
        onToggleTask={(id) => {
          setTasks((prev) =>
            prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t))
          );
        }}
        onDeleteTask={(id) => {
          setTasks((prev) => prev.filter((t) => t.id !== id));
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
        onToggleWakeWord={handleToggleWakeWord}
        onChangeWakeLanguage={(lang: WakeLanguageType) =>
          setMemory((prev) => ({ ...prev, wakeLanguage: lang }))
        }
        onToggleWakeChime={() =>
          setMemory((prev) => ({
            ...prev,
            wakeChimeEnabled: !prev.wakeChimeEnabled,
          }))
        }
        onToggleLiveCaptions={() =>
          setMemory((prev) => ({
            ...prev,
            showLiveCaptions: !prev.showLiveCaptions,
          }))
        }
        browserWakeStatus={browserWakeStatus}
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
        windowsStatus={windowsStatus}
        windowsPort={windowsPort}
        windowsToken={windowsToken}
        windowsCatalog={windowsCatalog}
        windowsSystemInfo={windowsSystemInfo}
        windowsExecStatus={windowsExecStatus}
        discoveredApps={discoveredApps}
        appCategories={appCategories}
        devTools={devTools}
        windowsLogs={windowsLogs}
        winWakeState={winWakeState}
        onConnectWindows={handleConnectWindows}
        onRefreshWindows={refreshWindowsBridge}
        onRefreshAppsCatalog={handleRefreshAppsCatalog}
        onOpenAllowedApp={handleOpenAllowedApp}
        onCloseAllowedApp={handleRequestCloseApp}
        onQuickWindowsAction={handleQuickWindowsAction}
        onRequestPowerAction={handleRequestPowerAction}
        onControlWinWakeWord={handleControlWinWakeWord}
      />
    </div>
  );
}
