export interface AudioStreamerOptions {
  onAudioInput: (base64Pcm16: string) => void;
  onPlaybackChange: (isPlaying: boolean) => void;
}

const TARGET_INPUT_SAMPLE_RATE = 16000;
const OUTPUT_SAMPLE_RATE = 24000;

const WORKLET_PROCESSOR_CODE = `
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._bufferSize = 512;
    this._buffer = new Float32Array(this._bufferSize);
    this._index = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const channel = input[0];

    for (let i = 0; i < channel.length; i++) {
      this._buffer[this._index++] = channel[i];
      if (this._index >= this._bufferSize) {
        this.port.postMessage(this._buffer.slice(0));
        this._index = 0;
      }
    }
    return true;
  }
}
registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
`;

function createAudioContext(preferredRate: number): AudioContext {
  try {
    return new AudioContext({ sampleRate: preferredRate });
  } catch {
    return new AudioContext();
  }
}

function downsampleFloat32(
  input: Float32Array,
  sourceRate: number,
  targetRate: number
): Float32Array {
  if (sourceRate === targetRate) return input;
  const ratio = sourceRate / targetRate;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const output = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
      count++;
    }
    output[i] = count > 0 ? sum / count : input[start] ?? 0;
  }
  return output;
}

function float32ToPcm16Base64(floatData: Float32Array): string {
  const int16 = new Int16Array(floatData.length);
  for (let i = 0; i < floatData.length; i++) {
    const clamped = Math.max(-1, Math.min(1, floatData[i]));
    int16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }

  const bytes = new Uint8Array(int16.buffer);
  let binary = "";
  const chunkSize = 0x4000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const byteLength = binary.length;
  const bytes = new Uint8Array(byteLength);
  for (let i = 0; i < byteLength; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  const sampleCount = Math.floor(byteLength / 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const int16 = view.getInt16(i * 2, true);
    float32[i] = int16 / 32768;
  }
  return float32;
}

export class AudioStreamer {
  private readonly options: AudioStreamerOptions;

  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private scriptNode: ScriptProcessorNode | null = null;
  private silentGainNode: GainNode | null = null;
  private workletUrl: string | null = null;

  private inputAnalyser: AnalyserNode | null = null;
  private outputAnalyser: AnalyserNode | null = null;
  private outputGainNode: GainNode | null = null;

  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  private isPlaying = false;
  private isMuted = false;
  private isCapturing = false;

  constructor(options: AudioStreamerOptions) {
    this.options = options;
  }

  public async initialize(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Microphone access is not supported in this browser.");
    }

    // Create and unlock both AudioContexts synchronously inside the user gesture
    // BEFORE awaiting getUserMedia (permission prompts expire gesture tokens).
    this.inputCtx = createAudioContext(TARGET_INPUT_SAMPLE_RATE);
    this.outputCtx = createAudioContext(OUTPUT_SAMPLE_RATE);

    if (this.inputCtx.state === "suspended") {
      void this.inputCtx.resume();
    }
    if (this.outputCtx.state === "suspended") {
      void this.outputCtx.resume();
    }

    this.outputGainNode = this.outputCtx.createGain();
    this.outputAnalyser = this.outputCtx.createAnalyser();
    this.outputAnalyser.fftSize = 256;
    this.outputAnalyser.smoothingTimeConstant = 0.78;
    this.outputGainNode.connect(this.outputAnalyser);
    this.outputAnalyser.connect(this.outputCtx.destination);

    // Prime output AudioContext with a silent 1-sample buffer during user gesture
    try {
      const unlockBuf = this.outputCtx.createBuffer(1, 1, OUTPUT_SAMPLE_RATE);
      const unlockSrc = this.outputCtx.createBufferSource();
      unlockSrc.buffer = unlockBuf;
      unlockSrc.connect(this.outputGainNode);
      unlockSrc.start(0);
    } catch {
      // Non-fatal
    }

    // Acquire microphone stream (with relaxed constraint fallback)
    try {
      this.mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch {
      try {
        this.mediaStream = await navigator.mediaDevices.getUserMedia({
          audio: true,
        });
      } catch (err) {
        const name = err instanceof DOMException ? err.name : "";
        const rawMsg = err instanceof Error ? err.message : "";
        if (
          name === "NotAllowedError" ||
          name === "PermissionDeniedError" ||
          /permission|denied|not allowed/i.test(rawMsg)
        ) {
          throw new Error(
            "Microphone permission denied. Allow mic access in your browser's address bar settings (or open this app in a standalone tab) and try again."
          );
        }
        if (name === "NotFoundError" || name === "DevicesNotFoundError") {
          throw new Error(
            "No microphone was found on this device. Connect a mic and try again."
          );
        }
        if (name === "NotReadableError" || name === "TrackStartError") {
          throw new Error(
            "Your microphone is busy in another app or tab. Close it and try again."
          );
        }
        throw err instanceof Error
          ? err
          : new Error("Microphone access was denied or unavailable.");
      }
    }

    if (this.inputCtx.state === "suspended") {
      await this.inputCtx.resume();
    }
    if (this.outputCtx.state === "suspended") {
      await this.outputCtx.resume();
    }

    this.inputAnalyser = this.inputCtx.createAnalyser();
    this.inputAnalyser.fftSize = 256;
    this.inputAnalyser.smoothingTimeConstant = 0.8;

    this.sourceNode = this.inputCtx.createMediaStreamSource(this.mediaStream);
    this.silentGainNode = this.inputCtx.createGain();
    this.silentGainNode.gain.value = 0;

    this.sourceNode.connect(this.inputAnalyser);

    const handlePcmFrame = (rawSamples: Float32Array) => {
      if (!this.isCapturing || this.isMuted || !this.inputCtx) return;
      const samples16k = downsampleFloat32(
        rawSamples,
        this.inputCtx.sampleRate,
        TARGET_INPUT_SAMPLE_RATE
      );
      const base64 = float32ToPcm16Base64(samples16k);
      this.options.onAudioInput(base64);
    };

    let workletAttached = false;
    if (this.inputCtx.audioWorklet) {
      try {
        const blob = new Blob([WORKLET_PROCESSOR_CODE], {
          type: "application/javascript",
        });
        this.workletUrl = URL.createObjectURL(blob);
        await this.inputCtx.audioWorklet.addModule(this.workletUrl);
        this.workletNode = new AudioWorkletNode(
          this.inputCtx,
          "pcm-capture-processor"
        );
        this.workletNode.port.onmessage = (
          event: MessageEvent<Float32Array>
        ) => {
          handlePcmFrame(event.data);
        };
        this.inputAnalyser.connect(this.workletNode);
        this.workletNode.connect(this.silentGainNode);
        this.silentGainNode.connect(this.inputCtx.destination);
        workletAttached = true;
      } catch {
        workletAttached = false;
      }
    }

    if (!workletAttached) {
      this.scriptNode = this.inputCtx.createScriptProcessor(1024, 1, 1);
      this.scriptNode.onaudioprocess = (event) => {
        handlePcmFrame(event.inputBuffer.getChannelData(0));
      };
      this.inputAnalyser.connect(this.scriptNode);
      this.scriptNode.connect(this.silentGainNode);
      this.silentGainNode.connect(this.inputCtx.destination);
    }
  }

  public startCapture(): void {
    this.isCapturing = true;
    if (this.inputCtx?.state === "suspended") {
      void this.inputCtx.resume();
    }
    if (this.outputCtx?.state === "suspended") {
      void this.outputCtx.resume();
    }
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
  }

  public getMuted(): boolean {
    return this.isMuted;
  }

  public enqueueOutputAudio(base64Pcm16: string): void {
    if (!this.outputCtx || !this.outputGainNode) return;

    if (this.outputCtx.state === "suspended") {
      void this.outputCtx.resume();
    }

    const float32 = base64Pcm16ToFloat32(base64Pcm16);
    if (float32.length === 0) return;

    const buffer = this.outputCtx.createBuffer(
      1,
      float32.length,
      OUTPUT_SAMPLE_RATE
    );
    buffer.getChannelData(0).set(float32);

    const source = this.outputCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.outputGainNode);

    const now = this.outputCtx.currentTime;
    if (this.nextStartTime < now) {
      this.nextStartTime = now + 0.02;
    }

    const startTime = this.nextStartTime;
    this.nextStartTime = startTime + buffer.duration;

    this.activeSources.add(source);
    if (!this.isPlaying) {
      this.isPlaying = true;
      this.options.onPlaybackChange(true);
    }

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0 && this.isPlaying) {
        this.isPlaying = false;
        this.nextStartTime = 0;
        this.options.onPlaybackChange(false);
      }
    };

    source.start(startTime);
  }

  public interrupt(): void {
    for (const source of this.activeSources) {
      try {
        source.onended = null;
        source.stop();
        source.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.activeSources.clear();
    this.nextStartTime = 0;
    if (this.isPlaying) {
      this.isPlaying = false;
      this.options.onPlaybackChange(false);
    }
  }

  public sampleSpectrum(
    targetBins: Uint8Array<ArrayBuffer>,
    channel: "input" | "output"
  ): number {
    const analyser =
      channel === "output" ? this.outputAnalyser : this.inputAnalyser;

    if (!analyser || (channel === "input" && this.isMuted)) {
      targetBins.fill(0);
      return 0;
    }

    analyser.getByteFrequencyData(targetBins);
    let sum = 0;
    for (let i = 0; i < targetBins.length; i++) {
      sum += targetBins[i];
    }
    return Math.min(1, sum / (targetBins.length * 145));
  }

  public sampleVoiceMetrics(
    scratchBins: Uint8Array<ArrayBuffer>,
    channel: "input" | "output"
  ): { energy: number; vocalLow: number; vocalMid: number; vocalHigh: number } {
    const analyser =
      channel === "output" ? this.outputAnalyser : this.inputAnalyser;

    if (!analyser || (channel === "input" && this.isMuted)) {
      return { energy: 0, vocalLow: 0, vocalMid: 0, vocalHigh: 0 };
    }

    analyser.getByteFrequencyData(scratchBins);
    const len = scratchBins.length;
    let lowSum = 0;
    let midSum = 0;
    let highSum = 0;

    const lowEnd = Math.min(10, len);
    const midEnd = Math.min(36, len);
    const highEnd = Math.min(72, len);

    for (let i = 1; i < lowEnd; i++) lowSum += scratchBins[i];
    for (let i = lowEnd; i < midEnd; i++) midSum += scratchBins[i];
    for (let i = midEnd; i < highEnd; i++) highSum += scratchBins[i];

    const vocalLow = Math.min(1, lowSum / Math.max(1, (lowEnd - 1) * 185));
    const vocalMid = Math.min(
      1,
      midSum / Math.max(1, (midEnd - lowEnd) * 155)
    );
    const vocalHigh = Math.min(
      1,
      highSum / Math.max(1, (highEnd - midEnd) * 115)
    );
    const energy = Math.min(
      1,
      vocalLow * 0.45 + vocalMid * 0.42 + vocalHigh * 0.13
    );

    return { energy, vocalLow, vocalMid, vocalHigh };
  }

  public async dispose(): Promise<void> {
    this.isCapturing = false;
    this.interrupt();

    try {
      this.workletNode?.port.close();
      this.workletNode?.disconnect();
    } catch {
      // Ignore cleanup errors
    }

    try {
      this.scriptNode?.disconnect();
    } catch {
      // Ignore cleanup errors
    }

    try {
      this.sourceNode?.disconnect();
      this.inputAnalyser?.disconnect();
      this.silentGainNode?.disconnect();
      this.outputGainNode?.disconnect();
      this.outputAnalyser?.disconnect();
    } catch {
      // Ignore cleanup errors
    }

    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        track.stop();
      }
    }

    if (this.workletUrl) {
      URL.revokeObjectURL(this.workletUrl);
      this.workletUrl = null;
    }

    if (this.inputCtx && this.inputCtx.state !== "closed") {
      await this.inputCtx.close().catch(() => undefined);
    }
    if (this.outputCtx && this.outputCtx.state !== "closed") {
      await this.outputCtx.close().catch(() => undefined);
    }

    this.inputCtx = null;
    this.outputCtx = null;
    this.mediaStream = null;
    this.sourceNode = null;
    this.workletNode = null;
    this.scriptNode = null;
    this.silentGainNode = null;
    this.inputAnalyser = null;
    this.outputAnalyser = null;
    this.outputGainNode = null;
  }
}

export function playTimerChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const notes = [587.33, 783.99, 1046.5]; // D5 -> G5 -> C6 crystalline chime
    const startAt = ctx.currentTime + 0.02;

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = startAt + idx * 0.14;

      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.16, t + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.6);
    });

    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 1500);
  } catch {
    // Ignore autoplay restriction if audio context cannot start
  }
}

export function playWakeChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const notes = [523.25, 783.99]; // C5 -> G5 crisp Siri-style wake ping
    const startAt = ctx.currentTime + 0.01;

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = startAt + idx * 0.085;

      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.14, t + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.32);
    });

    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 900);
  } catch {
    // Ignore autoplay restriction if audio context cannot start
  }
}
