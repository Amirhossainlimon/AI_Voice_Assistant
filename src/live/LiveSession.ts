import { AudioStreamer } from "../audio/AudioStreamer";
import {
  TimerKind,
  VoicePreset,
  ZoyaMemoryProfile,
  ZoyaTimerItem,
  ZoyaVibeMode,
} from "../storage/zoyaStore";
import {
  executeBrowserToolSync,
  ToolActionEvent,
  ToolCallPayload,
  VisualMood,
} from "../tools/browserTools";

export type SessionState =
  | "disconnected"
  | "connecting"
  | "listening"
  | "speaking";

export type { VoicePreset };

export interface LiveInfoPayload {
  query: string;
  category: string;
  summary: string;
  sources: Array<{ title: string; url: string }>;
}

export interface LiveSessionCallbacks {
  onStateChange: (state: SessionState) => void;
  onError: (message: string | null) => void;
  onMoodChange: (mood: VisualMood) => void;
  onToolAction: (event: ToolActionEvent) => void;
  onControlVoice?: (action: "mute" | "unmute" | "disconnect") => void;
  onRememberFact?: (
    category: "name" | "style" | "preference",
    value: string
  ) => void;
  onForgetFact?: (keyword: string) => number;
  onVibeChange?: (vibe: ZoyaVibeMode) => void;
  onSetTimer?: (params: {
    kind: TimerKind;
    label: string;
    durationSeconds: number;
    targetEpochMs: number;
  }) => ZoyaTimerItem;
  onManageTimer?: (
    action: "list" | "cancel" | "pause" | "resume" | "dismiss",
    labelOrId?: string
  ) => Record<string, unknown>;
  onRecordLink?: (entry: {
    title: string;
    subtitle: string;
    url: string;
    platform: string;
  }) => void;
  onLiveInfo?: (info: LiveInfoPayload) => void;
}

type ServerMessage =
  | { type: "ready"; voice: string; vibe?: string }
  | { type: "audio"; data: string }
  | { type: "interrupted" }
  | { type: "turn_complete" }
  | { type: "tool_call"; functionCalls: ToolCallPayload[] }
  | {
      type: "live_info";
      query: string;
      category: string;
      summary: string;
      sources: Array<{ title: string; url: string }>;
    }
  | { type: "error"; message: string }
  | { type: "closed"; reason?: string };

export class LiveSession {
  private readonly callbacks: LiveSessionCallbacks;
  private ws: WebSocket | null = null;
  private audioStreamer: AudioStreamer | null = null;
  private state: SessionState = "disconnected";
  private isDisconnecting = false;

  constructor(callbacks: LiveSessionCallbacks) {
    this.callbacks = callbacks;
  }

  public getState(): SessionState {
    return this.state;
  }

  private setState(next: SessionState): void {
    if (this.state !== next) {
      this.state = next;
      this.callbacks.onStateChange(next);
    }
  }

  public async connect(
    voice: VoicePreset = "Aoede",
    vibe: ZoyaVibeMode = "playful",
    memory?: ZoyaMemoryProfile
  ): Promise<void> {
    if (this.state !== "disconnected") return;

    this.isDisconnecting = false;
    this.callbacks.onError(null);
    this.setState("connecting");

    const streamer = new AudioStreamer({
      onAudioInput: (base64Pcm16) => {
        if (this.ws?.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: "audio", data: base64Pcm16 }));
        }
      },
      onPlaybackChange: (isPlaying) => {
        if (this.state === "disconnected" || this.state === "connecting") return;
        this.setState(isPlaying ? "speaking" : "listening");
      },
    });
    this.audioStreamer = streamer;

    try {
      await streamer.initialize();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Microphone access was denied or unavailable.";
      await this.cleanup();
      this.callbacks.onError(msg);
      this.setState("disconnected");
      return;
    }

    if (this.isDisconnecting) {
      await this.cleanup();
      this.setState("disconnected");
      return;
    }

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}/live?voice=${encodeURIComponent(
      voice
    )}&vibe=${encodeURIComponent(vibe)}`;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      try {
        ws.send(
          JSON.stringify({
            type: "init_context",
            vibe,
            memory: memory
              ? {
                  userName: memory.userName,
                  preferredStyle: memory.preferredStyle,
                  preferences: memory.preferences.map((item) => item.text),
                }
              : undefined,
            localTimeIso: new Date().toISOString(),
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          })
        );
      } catch {
        // Ignore send errors if socket closed
      }
    };

    ws.onmessage = (event: MessageEvent<string>) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(event.data) as ServerMessage;
      } catch {
        return;
      }

      switch (msg.type) {
        case "ready": {
          streamer.startCapture();
          this.setState("listening");
          break;
        }
        case "audio": {
          streamer.enqueueOutputAudio(msg.data);
          break;
        }
        case "interrupted": {
          streamer.interrupt();
          if (this.state !== "disconnected") {
            this.setState("listening");
          }
          break;
        }
        case "tool_call": {
          this.handleToolCalls(msg.functionCalls);
          break;
        }
        case "live_info": {
          this.callbacks.onLiveInfo?.({
            query: msg.query,
            category: msg.category,
            summary: msg.summary,
            sources: msg.sources ?? [],
          });
          break;
        }
        case "error": {
          this.callbacks.onError(msg.message);
          void this.disconnect();
          break;
        }
        case "closed": {
          if (!this.isDisconnecting) {
            void this.disconnect();
          }
          break;
        }
      }
    };

    ws.onerror = () => {
      if (!this.isDisconnecting) {
        this.callbacks.onError("Voice link interrupted. Tap to reconnect.");
        void this.disconnect();
      }
    };

    ws.onclose = () => {
      if (!this.isDisconnecting && this.state !== "disconnected") {
        void this.disconnect();
      }
    };
  }

  private handleToolCalls(calls: ToolCallPayload[]): void {
    if (!calls || calls.length === 0) return;

    const functionResponses = calls.map((call) => {
      const result = executeBrowserToolSync(call, {
        onMoodChange: this.callbacks.onMoodChange,
        onActionEvent: this.callbacks.onToolAction,
        onControlVoice: this.callbacks.onControlVoice,
        onRememberFact: this.callbacks.onRememberFact,
        onForgetFact: this.callbacks.onForgetFact,
        onVibeChange: this.callbacks.onVibeChange,
        onSetTimer: this.callbacks.onSetTimer,
        onManageTimer: this.callbacks.onManageTimer,
        onRecordLink: this.callbacks.onRecordLink,
      });

      return {
        id: call.id,
        name: call.name,
        response: result,
      };
    });

    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          type: "tool_response",
          functionResponses,
        })
      );
    }
  }

  public setVibe(vibe: ZoyaVibeMode): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "set_vibe", vibe }));
    }
  }

  public notifyTimerAlert(kind: TimerKind, label: string): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "timer_alert", kind, label }));
    }
  }

  public setMuted(muted: boolean): void {
    this.audioStreamer?.setMuted(muted);
  }

  public interruptSpeaking(): void {
    this.audioStreamer?.interrupt();
    if (this.state === "speaking") {
      this.setState("listening");
    }
  }

  public sampleSpectrum(targetBins: Uint8Array<ArrayBuffer>): number {
    if (!this.audioStreamer) {
      targetBins.fill(0);
      return 0;
    }
    const channel = this.state === "speaking" ? "output" : "input";
    return this.audioStreamer.sampleSpectrum(targetBins, channel);
  }

  public sampleVoiceMetrics(
    scratchBins: Uint8Array<ArrayBuffer>
  ): { energy: number; vocalLow: number; vocalMid: number; vocalHigh: number } {
    if (!this.audioStreamer) {
      return { energy: 0, vocalLow: 0, vocalMid: 0, vocalHigh: 0 };
    }
    const channel = this.state === "speaking" ? "output" : "input";
    return this.audioStreamer.sampleVoiceMetrics(scratchBins, channel);
  }

  public async disconnect(): Promise<void> {
    if (this.isDisconnecting) return;
    this.isDisconnecting = true;
    await this.cleanup();
    this.setState("disconnected");
  }

  private async cleanup(): Promise<void> {
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        if (
          this.ws.readyState === WebSocket.OPEN ||
          this.ws.readyState === WebSocket.CONNECTING
        ) {
          this.ws.close();
        }
      } catch {
        // Ignore socket close error
      }
      this.ws = null;
    }

    if (this.audioStreamer) {
      await this.audioStreamer.dispose();
      this.audioStreamer = null;
    }
  }
}
