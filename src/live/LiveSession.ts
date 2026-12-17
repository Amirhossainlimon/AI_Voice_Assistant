import { AudioStreamer } from "../audio/AudioStreamer";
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

export type VoicePreset = "Aoede" | "Zephyr" | "Kore" | "Leda";

export interface LiveSessionCallbacks {
  onStateChange: (state: SessionState) => void;
  onError: (message: string | null) => void;
  onMoodChange: (mood: VisualMood) => void;
  onToolAction: (event: ToolActionEvent) => void;
  onControlVoice?: (action: "mute" | "unmute" | "disconnect") => void;
}

type ServerMessage =
  | { type: "ready"; voice: string }
  | { type: "audio"; data: string }
  | { type: "interrupted" }
  | { type: "turn_complete" }
  | { type: "tool_call"; functionCalls: ToolCallPayload[] }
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

  public async connect(voice: VoicePreset = "Aoede"): Promise<void> {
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
    const wsUrl = `${protocol}//${window.location.host}/live?voice=${encodeURIComponent(voice)}`;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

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
