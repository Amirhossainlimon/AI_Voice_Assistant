// Browser-side standby wake-word listener ("Hey Zoya" / "Hello Zoya")
// Upgrades:
// - South Asian / English / Bengali language support (en-IN default, en-US, bn-BD)
// - Phonetic matching for natural accents + Bengali script
// - Single-breath trailing command extraction (e.g. "Hey Zoya, open Chrome" -> command: "open Chrome")
// - Robust auto-recovery, clear error states, and clean mic handoff delay before Gemini Live starts

export type WakeLanguageCode = "en-IN" | "en-US" | "bn-BD";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal: boolean;
  length?: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives?: number;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string; message?: string }) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export type WakeWordStatus =
  | "disabled"
  | "unsupported"
  | "starting"
  | "standby"
  | "permission_denied"
  | "error";

export interface WakeDetectionResult {
  phrase: string;
  command: string;
}

// Matches English & South Asian phonetic variations of "Hey Zoya" / "Hello Zoya" / "OK Zoya"
const WAKE_REGEX =
  /\b(?:hey|hay|hi|hello|halo|ok|okay|he|a)\s+(?:zoya|zoyah|zoia|joya|soya|zoe|zoy|so\s*ya|jo\s*ya|jaya|zayya|saria|zora)\b/i;

// Matches Bengali script variations (e.g., "হে জয়া", "হ্যালো জোয়া", "জয়া")
const BENGALI_WAKE_REGEX =
  /(?:হে|হাই|হ্যালো|হেলো|ওকে)?\s*(?:জয়া|জোয়া|জয়া|জোয়া|সোয়া)/;

const STANDALONE_ZOYA_REGEX = /^\s*(?:zoya|joya|zoia|soya|zoyah)\s*[.!?]*\s*$/i;

export function extractWakeAndCommand(
  rawTranscript: string
): WakeDetectionResult | null {
  const original = rawTranscript.trim();
  if (!original) return null;

  const bnMatch = original.match(BENGALI_WAKE_REGEX);
  if (bnMatch && bnMatch.index !== undefined) {
    const trailing = original
      .slice(bnMatch.index + bnMatch[0].length)
      .replace(/^[,.\s!?-]+/, "")
      .trim();
    return {
      phrase: "Hey Zoya",
      command: trailing,
    };
  }

  const enMatch = original.match(WAKE_REGEX);
  if (enMatch && enMatch.index !== undefined) {
    const trailing = original
      .slice(enMatch.index + enMatch[0].length)
      .replace(/^[,.\s!?-]+/, "")
      .trim();
    return {
      phrase: enMatch[0].replace(/\s+/g, " "),
      command: trailing,
    };
  }

  const normalized = original.toLowerCase().replace(/[^\w\s']/g, " ").trim();
  if (STANDALONE_ZOYA_REGEX.test(normalized)) {
    return { phrase: "Hey Zoya", command: "" };
  }

  return null;
}

export function matchWakePhrase(rawTranscript: string): string | null {
  return extractWakeAndCommand(rawTranscript)?.phrase ?? null;
}

export function isBrowserWakeWordSupported(): boolean {
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return Boolean(win.SpeechRecognition || win.webkitSpeechRecognition);
}

export class BrowserWakeWordListener {
  private recognition: SpeechRecognitionLike | null = null;
  private shouldRun = false;
  private isRestarting = false;
  private lastTriggerAt = 0;
  private restartTimer: number | null = null;
  private handoffTimer: number | null = null;
  private commandWaitTimer: number | null = null;
  private pendingWake: WakeDetectionResult | null = null;
  private consecutiveErrors = 0;
  private language: WakeLanguageCode = "en-IN";
  private readonly onWakeDetected: (phrase: string, trailingCommand?: string) => void;
  private readonly onStatusChange: (status: WakeWordStatus, error?: string) => void;
  private readonly onInterimHeard?: (text: string) => void;

  constructor(callbacks: {
    language?: WakeLanguageCode;
    onWakeDetected: (phrase: string, trailingCommand?: string) => void;
    onStatusChange: (status: WakeWordStatus, error?: string) => void;
    onInterimHeard?: (text: string) => void;
  }) {
    if (callbacks.language) this.language = callbacks.language;
    this.onWakeDetected = callbacks.onWakeDetected;
    this.onStatusChange = callbacks.onStatusChange;
    this.onInterimHeard = callbacks.onInterimHeard;
  }

  public setLanguage(lang: WakeLanguageCode): void {
    if (this.language === lang) return;
    this.language = lang;
    if (this.shouldRun) {
      this.teardownRecognition(true);
      this.scheduleRestart(200);
    }
  }

  public start(): void {
    if (!isBrowserWakeWordSupported()) {
      this.onStatusChange(
        "unsupported",
        "Browser wake word requires Google Chrome or Microsoft Edge."
      );
      return;
    }

    if (this.shouldRun && this.recognition) {
      return;
    }

    this.shouldRun = true;
    this.consecutiveErrors = 0;
    this.clearTimers();
    this.pendingWake = null;
    this.onStatusChange("starting");
    this.bootRecognition();
  }

  public stop(): void {
    this.shouldRun = false;
    this.isRestarting = false;
    this.pendingWake = null;
    this.clearTimers();
    this.teardownRecognition(true);
    this.onInterimHeard?.("");
    this.onStatusChange("disabled");
  }

  private clearTimers(): void {
    if (this.restartTimer !== null) {
      window.clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.handoffTimer !== null) {
      window.clearTimeout(this.handoffTimer);
      this.handoffTimer = null;
    }
    if (this.commandWaitTimer !== null) {
      window.clearTimeout(this.commandWaitTimer);
      this.commandWaitTimer = null;
    }
  }

  private teardownRecognition(abort = false): void {
    const rec = this.recognition;
    this.recognition = null;
    if (!rec) return;
    try {
      rec.onstart = null;
      rec.onend = null;
      rec.onerror = null;
      rec.onresult = null;
      if (abort && typeof rec.abort === "function") {
        rec.abort();
      } else {
        rec.stop();
      }
    } catch {
      // Ignore stop/abort race errors
    }
  }

  private fireWake(result: WakeDetectionResult): void {
    const now = Date.now();
    if (now - this.lastTriggerAt < 2800) return;
    this.lastTriggerAt = now;
    this.shouldRun = false;
    this.pendingWake = null;
    this.clearTimers();
    this.onInterimHeard?.("");
    this.teardownRecognition(true);
    this.onStatusChange("disabled");

    // Brief delay lets Chrome release the mic before getUserMedia() opens Gemini Live.
    this.handoffTimer = window.setTimeout(() => {
      this.handoffTimer = null;
      this.onWakeDetected("Hey Zoya", result.command || undefined);
    }, 170);
  }

  private scheduleRestart(delayMs: number): void {
    if (!this.shouldRun) return;
    if (this.restartTimer !== null) {
      window.clearTimeout(this.restartTimer);
    }
    this.isRestarting = true;
    this.restartTimer = window.setTimeout(() => {
      this.restartTimer = null;
      this.isRestarting = false;
      if (this.shouldRun) {
        this.bootRecognition();
      }
    }, delayMs);
  }

  private bootRecognition(): void {
    if (!this.shouldRun) return;
    this.teardownRecognition(false);

    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      this.shouldRun = false;
      this.onStatusChange(
        "unsupported",
        "Browser wake word requires Google Chrome or Microsoft Edge."
      );
      return;
    }

    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 3;
    rec.lang = this.language;

    rec.onstart = () => {
      this.consecutiveErrors = 0;
      if (this.shouldRun) {
        this.onStatusChange("standby");
      }
    };

    rec.onresult = (event) => {
      let latestHeard = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (!result) continue;
        const altCount = result.length ?? 1;
        for (let a = 0; a < altCount; a++) {
          const text = result[a]?.transcript ?? "";
          if (a === 0 && text.trim()) {
            latestHeard = text.trim();
          }
          const hit = extractWakeAndCommand(text);
          if (hit) {
            if (result.isFinal) {
              this.fireWake(hit);
              return;
            }
            // Wait up to 650ms on interim hits so trailing commands like "Hey Zoya, open Chrome" finish capturing!
            this.pendingWake = hit;
            if (hit.command.length > 0) {
              this.onInterimHeard?.(`"${hit.phrase} ${hit.command}"`);
            } else {
              this.onInterimHeard?.(`"${hit.phrase}…"`);
            }
            if (this.commandWaitTimer !== null) {
              window.clearTimeout(this.commandWaitTimer);
            }
            this.commandWaitTimer = window.setTimeout(() => {
              this.commandWaitTimer = null;
              if (this.pendingWake) {
                this.fireWake(this.pendingWake);
              }
            }, 650);
            return;
          }
        }
      }
      if (latestHeard) {
        this.onInterimHeard?.(latestHeard.slice(-60));
      }
    };

    rec.onerror = (ev) => {
      const code = ev?.error ?? "";
      if (code === "no-speech" || code === "aborted") {
        return;
      }
      if (code === "not-allowed" || code === "service-not-allowed") {
        this.shouldRun = false;
        this.teardownRecognition(true);
        this.onStatusChange(
          "permission_denied",
          "Microphone blocked for 'Hey Zoya'. Click the lock icon in Chrome/Edge address bar and set Microphone to Allow."
        );
        return;
      }
      if (code === "language-not-supported" && this.language !== "en-US") {
        this.language = "en-US";
        this.scheduleRestart(250);
        return;
      }
      if (code === "audio-capture") {
        this.consecutiveErrors++;
        this.onStatusChange(
          "error",
          "No microphone detected or mic is busy in another app."
        );
        return;
      }
      if (code === "network") {
        this.consecutiveErrors++;
        this.onStatusChange(
          "error",
          "Speech recognition network error — check internet or press Alt+Z / tap mic."
        );
        return;
      }
      this.consecutiveErrors++;
      if (this.consecutiveErrors >= 4) {
        this.onStatusChange(
          "error",
          `Wake word paused (${code || "unknown error"}). Tap Wake button to retry.`
        );
      }
    };

    rec.onend = () => {
      if (!this.shouldRun || this.isRestarting) return;
      const backoff =
        this.consecutiveErrors === 0
          ? 240
          : Math.min(3600, 550 * Math.pow(1.6, this.consecutiveErrors));
      this.scheduleRestart(backoff);
    };

    try {
      this.recognition = rec;
      rec.start();
    } catch (err) {
      this.recognition = null;
      this.consecutiveErrors++;
      if (this.consecutiveErrors <= 3) {
        this.scheduleRestart(650);
      } else {
        this.shouldRun = false;
        this.onStatusChange(
          "error",
          err instanceof Error
            ? `Could not start wake word listener: ${err.message}`
            : "Could not start wake word listener. Tap Wake button to retry."
        );
      }
    }
  }
}
