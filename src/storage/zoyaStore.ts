export type ZoyaVibeMode = "playful" | "sassy" | "caring";

export type VoicePreset = "Aoede" | "Zephyr" | "Kore" | "Leda";

export interface MemoryFact {
  id: string;
  text: string;
  updatedAt: number;
}

export type WakeLanguageType = "en-IN" | "en-US" | "bn-BD";

export interface ZoyaMemoryProfile {
  userName: string;
  preferredStyle: string;
  preferences: MemoryFact[];
  vibeMode: ZoyaVibeMode;
  voice: VoicePreset;
  autoLinkOnStart: boolean;
  wakeWordEnabled: boolean;
  wakeLanguage: WakeLanguageType;
  wakeChimeEnabled: boolean;
  showLiveCaptions: boolean;
}

export type TimerKind = "timer" | "alarm" | "focus";
export type TimerStatus = "running" | "paused" | "ringing" | "completed";

export interface ZoyaTimerItem {
  id: string;
  kind: TimerKind;
  label: string;
  durationSeconds: number;
  remainingSeconds: number;
  targetEpochMs: number | null;
  status: TimerStatus;
  createdAt: number;
}

export interface ZoyaLinkItem {
  id: string;
  title: string;
  subtitle: string;
  url: string;
  platform: string;
  openedAt: number;
}

export interface ZoyaNoteItem {
  id: string;
  title: string;
  content: string;
  createdAt: number;
  updatedAt: number;
}

export type TaskPriority = "low" | "normal" | "high";

export interface ZoyaTaskItem {
  id: string;
  title: string;
  done: boolean;
  priority: TaskPriority;
  dueText?: string;
  createdAt: number;
}

export interface ZoyaTranscriptEntry {
  id: string;
  role: "user" | "zoya";
  text: string;
  timestamp: number;
}

const MEMORY_KEY = "zoya_ai_memory_v1";
const TIMERS_KEY = "zoya_ai_timers_v1";
const LINKS_KEY = "zoya_ai_links_v1";
const NOTES_KEY = "zoya_ai_notes_v1";
const TASKS_KEY = "zoya_ai_tasks_v1";
const HISTORY_KEY = "zoya_ai_history_v1";

const DEFAULT_MEMORY: ZoyaMemoryProfile = {
  userName: "",
  preferredStyle: "",
  preferences: [],
  vibeMode: "playful",
  voice: "Aoede",
  autoLinkOnStart: false,
  wakeWordEnabled: false,
  wakeLanguage: "en-IN",
  wakeChimeEnabled: true,
  showLiveCaptions: true,
};

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota or storage restriction errors
  }
}

export function loadZoyaMemory(): ZoyaMemoryProfile {
  const parsed = safeReadJson<Partial<ZoyaMemoryProfile>>(MEMORY_KEY, {});
  const vibe: ZoyaVibeMode =
    parsed.vibeMode === "sassy" || parsed.vibeMode === "caring"
      ? parsed.vibeMode
      : "playful";
  const voice: VoicePreset =
    parsed.voice === "Zephyr" ||
    parsed.voice === "Kore" ||
    parsed.voice === "Leda"
      ? parsed.voice
      : "Aoede";
  const wakeLanguage: WakeLanguageType =
    parsed.wakeLanguage === "en-US" || parsed.wakeLanguage === "bn-BD"
      ? parsed.wakeLanguage
      : "en-IN";

  return {
    userName: typeof parsed.userName === "string" ? parsed.userName : "",
    preferredStyle:
      typeof parsed.preferredStyle === "string" ? parsed.preferredStyle : "",
    preferences: Array.isArray(parsed.preferences)
      ? parsed.preferences.filter(
          (item): item is MemoryFact =>
            Boolean(item) &&
            typeof item.id === "string" &&
            typeof item.text === "string"
        )
      : [],
    vibeMode: vibe,
    voice,
    autoLinkOnStart:
      typeof parsed.autoLinkOnStart === "boolean"
        ? parsed.autoLinkOnStart
        : DEFAULT_MEMORY.autoLinkOnStart,
    wakeWordEnabled:
      typeof parsed.wakeWordEnabled === "boolean"
        ? parsed.wakeWordEnabled
        : DEFAULT_MEMORY.wakeWordEnabled,
    wakeLanguage,
    wakeChimeEnabled:
      typeof parsed.wakeChimeEnabled === "boolean"
        ? parsed.wakeChimeEnabled
        : DEFAULT_MEMORY.wakeChimeEnabled,
    showLiveCaptions:
      typeof parsed.showLiveCaptions === "boolean"
        ? parsed.showLiveCaptions
        : DEFAULT_MEMORY.showLiveCaptions,
  };
}

export function saveZoyaMemory(memory: ZoyaMemoryProfile): void {
  safeWriteJson(MEMORY_KEY, memory);
}

export function applyMemoryFact(
  current: ZoyaMemoryProfile,
  category: "name" | "style" | "preference",
  value: string
): ZoyaMemoryProfile {
  const clean = value.trim();
  if (!clean) return current;

  const next = { ...current };
  if (category === "name") {
    next.userName = clean.slice(0, 60);
  } else if (category === "style") {
    next.preferredStyle = clean.slice(0, 120);
  } else {
    const normalized = clean.toLowerCase();
    const filtered = current.preferences.filter(
      (item) => item.text.toLowerCase() !== normalized
    );
    const entry: MemoryFact = {
      id: `fact_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text: clean.slice(0, 160),
      updatedAt: Date.now(),
    };
    next.preferences = [entry, ...filtered].slice(0, 20);
  }

  saveZoyaMemory(next);
  return next;
}

export function removeMemoryFact(
  current: ZoyaMemoryProfile,
  idOrKeyword: string
): { memory: ZoyaMemoryProfile; removedCount: number } {
  const needle = idOrKeyword.trim().toLowerCase();
  if (!needle) return { memory: current, removedCount: 0 };

  let removedCount = 0;
  let nextUserName = current.userName;
  let nextStyle = current.preferredStyle;

  if (needle === "__all__" || needle === "everything") {
    removedCount =
      (nextUserName ? 1 : 0) +
      (nextStyle ? 1 : 0) +
      current.preferences.length;
    const cleared: ZoyaMemoryProfile = {
      ...current,
      userName: "",
      preferredStyle: "",
      preferences: [],
    };
    saveZoyaMemory(cleared);
    return { memory: cleared, removedCount };
  }

  if (
    nextUserName &&
    (needle === "name" || nextUserName.toLowerCase().includes(needle))
  ) {
    nextUserName = "";
    removedCount++;
  }
  if (
    nextStyle &&
    (needle === "style" || nextStyle.toLowerCase().includes(needle))
  ) {
    nextStyle = "";
    removedCount++;
  }

  const nextPrefs = current.preferences.filter((fact) => {
    const match =
      fact.id === idOrKeyword || fact.text.toLowerCase().includes(needle);
    if (match) removedCount++;
    return !match;
  });

  const next: ZoyaMemoryProfile = {
    ...current,
    userName: nextUserName,
    preferredStyle: nextStyle,
    preferences: nextPrefs,
  };
  saveZoyaMemory(next);
  return { memory: next, removedCount };
}

export function loadZoyaTimers(): ZoyaTimerItem[] {
  const raw = safeReadJson<ZoyaTimerItem[]>(TIMERS_KEY, []);
  if (!Array.isArray(raw)) return [];
  const now = Date.now();
  return raw
    .filter((t) => Boolean(t) && typeof t.id === "string" && typeof t.label === "string")
    .map((t) => {
      if (t.status === "running" && typeof t.targetEpochMs === "number") {
        const rem = Math.max(0, Math.ceil((t.targetEpochMs - now) / 1000));
        if (rem <= 0) {
          return {
            ...t,
            remainingSeconds: 0,
            status: "ringing" as const,
          };
        }
        return { ...t, remainingSeconds: rem };
      }
      return t;
    });
}

export function saveZoyaTimers(timers: ZoyaTimerItem[]): void {
  safeWriteJson(TIMERS_KEY, timers.slice(0, 20));
}

export function loadZoyaLinks(): ZoyaLinkItem[] {
  const raw = safeReadJson<ZoyaLinkItem[]>(LINKS_KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item) =>
      Boolean(item) &&
      typeof item.id === "string" &&
      typeof item.url === "string" &&
      /^https?:\/\//i.test(item.url)
  );
}

export function saveZoyaLinks(links: ZoyaLinkItem[]): void {
  safeWriteJson(LINKS_KEY, links.slice(0, 25));
}

export function recordZoyaLink(
  current: ZoyaLinkItem[],
  entry: Omit<ZoyaLinkItem, "id" | "openedAt">
): ZoyaLinkItem[] {
  const deduped = current.filter((item) => item.url !== entry.url);
  const next: ZoyaLinkItem[] = [
    {
      ...entry,
      id: `link_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      openedAt: Date.now(),
    },
    ...deduped,
  ].slice(0, 25);
  saveZoyaLinks(next);
  return next;
}

export function loadZoyaNotes(): ZoyaNoteItem[] {
  const raw = safeReadJson<ZoyaNoteItem[]>(NOTES_KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (n) => Boolean(n) && typeof n.id === "string" && typeof n.content === "string"
  );
}

export function saveZoyaNotes(notes: ZoyaNoteItem[]): void {
  safeWriteJson(NOTES_KEY, notes.slice(0, 50));
}

export function loadZoyaTasks(): ZoyaTaskItem[] {
  const raw = safeReadJson<ZoyaTaskItem[]>(TASKS_KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (t) => Boolean(t) && typeof t.id === "string" && typeof t.title === "string"
  );
}

export function saveZoyaTasks(tasks: ZoyaTaskItem[]): void {
  safeWriteJson(TASKS_KEY, tasks.slice(0, 50));
}

export function loadZoyaHistory(): ZoyaTranscriptEntry[] {
  const raw = safeReadJson<ZoyaTranscriptEntry[]>(HISTORY_KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (h) =>
      Boolean(h) &&
      typeof h.id === "string" &&
      (h.role === "user" || h.role === "zoya") &&
      typeof h.text === "string"
  );
}

export function saveZoyaHistory(history: ZoyaTranscriptEntry[]): void {
  safeWriteJson(HISTORY_KEY, history.slice(0, 80));
}

export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
