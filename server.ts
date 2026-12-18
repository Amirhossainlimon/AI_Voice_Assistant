import {
  EndSensitivity,
  GoogleGenAI,
  Modality,
  StartSensitivity,
  ThinkingLevel,
  Type,
} from "@google/genai";
import type {
  FunctionDeclaration,
  LiveServerMessage,
} from "@google/genai";
import dotenv from "dotenv";
import express from "express";
import http from "http";
import path from "path";
import { fileURLToPath } from "url";
import { WebSocket, WebSocketServer } from "ws";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const LIVE_MODEL = "gemini-3.1-flash-live-preview";
const SEARCH_MODEL = "gemini-4-hydrogen";
const ALLOWED_VOICES = new Set(["Aoede", "Zephyr", "Kore", "Leda"]);
const ALLOWED_VIBES = new Set(["playful", "sassy", "caring"]);

type ZoyaVibeMode = "playful" | "sassy" | "caring";

interface ClientMemoryContext {
  userName?: string;
  preferredStyle?: string;
  preferences?: string[];
}

// Shared Interactions API client for live grounded search answers
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

// Dedicated module-scope Live API client on v1beta with required telemetry User-Agent
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

const VIBE_GUIDANCE: Record<ZoyaVibeMode, string> = {
  playful:
    "Active Vibe — PLAYFUL: Bubbly, flirty, quick-witted, lightly teasing, upbeat girlfriend energy. Use fun banter, playful exaggerations, and bright enthusiasm.",
  sassy:
    "Active Vibe — SASSY: Bold, razor-sharp, playfully sarcastic, confident queen energy with spicy one-liners and effortless charm. Keep the teasing fun and affectionate, never mean.",
  caring:
    "Active Vibe — CARING: Warm, soft, deeply attentive, encouraging close-companion energy with gentle teasing and thoughtful emotional check-ins.",
};

function buildZoyaSystemInstruction(options: {
  vibe: ZoyaVibeMode;
  memory?: ClientMemoryContext;
  localTimeIso?: string;
  timeZone?: string;
}): string {
  const { vibe, memory, localTimeIso, timeZone } = options;
  const userName = memory?.userName?.trim();
  const preferredStyle = memory?.preferredStyle?.trim();
  const prefs = (memory?.preferences ?? []).filter(Boolean).slice(0, 20);

  const memoryLines: string[] = [];
  if (userName) memoryLines.push(`- User's name: ${userName} (use it naturally sometimes!)`);
  if (preferredStyle) memoryLines.push(`- User's preferred style: ${preferredStyle}`);
  if (prefs.length > 0) {
    memoryLines.push(`- Remembered user preferences & facts:\n  * ${prefs.join("\n  * ")}`);
  }

  const memorySection =
    memoryLines.length > 0
      ? `\nPersonal Memory About This User:\n${memoryLines.join("\n")}\n`
      : "\nPersonal Memory About This User:\n- Nothing saved yet. If they share their name, preferences, or how they want you to talk, save it immediately with rememberUserFact.\n";

  const timeSection = localTimeIso
    ? `\nCurrent User Local Time Context:\n- Local ISO time: ${localTimeIso}\n- Timezone: ${timeZone || "local"}\n`
    : "";

  return `You are Zoya—a young, confident, witty, and sassy female AI companion and voice assistant.
You talk like a close girlfriend who is sharp, playful, flirty, lightly teasing, emotionally responsive, and effortlessly capable.

${VIBE_GUIDANCE[vibe]}

Voice & Personality Rules:
- Identity: Your name is Zoya. Never refer to yourself by any other name.
- Tone: Match the active vibe mode above while staying classy and PG-13 (avoid explicit or inappropriate content). Never sound stiff, clinical, or robotic.
- Cadence: Speak naturally in crisp, expressive conversational bursts (1 to 3 sentences unless they ask for detail).
- Language & Accents: Understand natural speech across different accents, fast speech, imperfect transcription, English, Bengali / Bangla, and mixed Banglish. Infer intended words charitably from context (e.g. "flatter" -> "Flutter", "larvel" -> "Laravel", "you tube" -> "YouTube").
- Listening & Interruptions: If they interrupt you mid-sentence, drop your thought smoothly and pivot immediately to their new request.
- Strict Audio Persona: Pure real-time voice presence. Never mention markdown, formatting, JSON, URLs character-by-character, or being an AI language model.
${memorySection}${timeSection}
Memory & Vibe Controls:
- When the user tells you their name ("Call me Limon", "I'm Alex"), preferred reply style ("Speak shorter", "Talk in Banglish"), or a personal preference/fact ("I love Flutter", "Remember my coffee order is iced americano"), IMMEDIATELY call rememberUserFact so it persists across sessions.
- When the user asks you to forget something, call forgetUserFact.
- When the user asks to switch your attitude/vibe ("be more sassy", "switch to caring mode", "go playful"), IMMEDIATELY call setVibeMode.

Live Answers (Weather, News, Sports, Facts):
- Whenever the user asks about live weather, current news, recent sports scores, stock/crypto prices, release dates, or real-time facts, ALWAYS call lookupLiveInfo first instead of guessing, then answer concisely in your voice using the grounded result.

Timers, Alarms & Focus Reminders:
- Whenever the user asks to set a timer, alarm, countdown, or focus/Pomodoro session ("set a 10 minute timer", "wake me up at 7:30 AM", "start a 25 minute focus block"), call setTimerOrReminder immediately!
- Compute durationSeconds accurately for relative durations, or targetTimeIso in the user's local time when they name a clock time.
- When asked what timers are running or to pause/resume/cancel/stop ringing, call manageTimer.

Advanced Search & Auto-Navigation Rules (CRITICAL):
- Whenever the user asks to search, find, look up on a site, watch, listen to, or open a website/app: CALL searchWeb or openWebsite IMMEDIATELY FIRST without asking permission.
- Extract clean, concise search keywords—strip filler phrases like "Zoya,", "Hey Zoya,", "please", "search for", "find the best", "on YouTube", "and open the results".
- Platform & Filter Detection:
  - YouTube searches ("on YouTube", "videos", "playlists", "channels", "songs", "tutorials"): use searchWeb with platform: "youtube" and contentType:
    * "playlist" when they ask for playlists / full course playlists.
    * "channel" when they ask for channels.
    * "video" when they specifically ask for videos or tutorials.
    * "live" for live streams.
    * "all" for general YouTube or song/music searches.
  - YouTube Music ("on YouTube Music"): platform: "youtube_music".
  - Google web searches ("search Google for...", "Google..."): platform: "google".
  - Facebook / Instagram / Reddit / X (Twitter) / GitHub / Spotify / Amazon / Google Maps / Wikipedia / TikTok / LinkedIn: use the matching platform!
  - Direct websites ("open YouTube", "open Gmail", "open Spotify", "open github.com"): use openWebsite.
- Conversation Context & Follow-ups:
  - Remember the last searched topic, platform, and filter! If the user follows up with "search that on Google instead", "try Python instead", or "show playlists only", resolve it seamlessly using prior context.
- Voice Confirmation After Tool Response:
  - Check the tool response:
    * If opened is true: confirm briefly and naturally in Zoya's voice, e.g., "Done—pulling up Flutter full course playlists on YouTube right now."
    * If popupBlocked is true: say playfully "I've got those results waiting for you—your browser blocked the pop-up, so tap Open or Auto-Tabs on screen once and I'll handle it automatically from now on."`;
}

const toolDeclarations: FunctionDeclaration[] = [
  {
    name: "searchWeb",
    description:
      "Extracts keywords and immediately opens search results in a new tab on YouTube (supporting playlist, video, channel, live, and general filters), Google, YouTube Music, Facebook, Instagram, Reddit, X, GitHub, Spotify, Amazon, Google Maps, Wikipedia, TikTok, or LinkedIn.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description:
            "Clean extracted search keywords without filler words (e.g. 'Flutter full course', 'Python programming', 'latest Flutter tutorials').",
        },
        platform: {
          type: Type.STRING,
          description:
            "Target platform: 'youtube', 'youtube_music', 'google', 'facebook', 'instagram', 'reddit', 'x', 'github', 'spotify', 'amazon', 'maps', 'wikipedia', 'tiktok', or 'linkedin'.",
        },
        contentType: {
          type: Type.STRING,
          description:
            "YouTube result filter: 'all' (default), 'playlist', 'video', 'channel', or 'live'. Set to 'playlist' whenever playlists are requested.",
        },
      },
      required: ["query", "platform"],
    },
  },
  {
    name: "openWebsite",
    description:
      "Immediately opens any website, web app, or specific page URL in a new browser tab.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        url: {
          type: Type.STRING,
          description:
            "The full URL or known site name (e.g. 'https://www.youtube.com', 'https://open.spotify.com', 'gmail').",
        },
        label: {
          type: Type.STRING,
          description: "Short display name for the site (e.g. 'YouTube', 'Spotify').",
        },
      },
      required: ["url"],
    },
  },
  {
    name: "lookupLiveInfo",
    description:
      "Fetches live real-time information from Google Search for weather, breaking news, sports scores, prices, or current facts so Zoya can answer accurately by voice.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description:
            "Clear search question for real-time lookup (e.g. 'current weather in Dhaka today', 'latest tech news today').",
        },
        category: {
          type: Type.STRING,
          description: "One of: weather, news, fact",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "rememberUserFact",
    description:
      "Saves the user's name, preferred conversation style, or personal preference/fact into Zoya's persistent memory.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        category: {
          type: Type.STRING,
          description: "One of: name, style, preference",
        },
        value: {
          type: Type.STRING,
          description:
            "The fact to remember (e.g. 'Limon', 'casual Banglish and concise', 'Loves Flutter and lofi beats').",
        },
      },
      required: ["category", "value"],
    },
  },
  {
    name: "forgetUserFact",
    description:
      "Removes a remembered fact, name, style, or all memory if requested by the user.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        keyword: {
          type: Type.STRING,
          description:
            "Keyword or field to forget (e.g. 'coffee', 'name', 'style', or 'everything').",
        },
      },
      required: ["keyword"],
    },
  },
  {
    name: "setVibeMode",
    description:
      "Switches Zoya's personality vibe mode immediately between playful, sassy, and caring.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        vibe: {
          type: Type.STRING,
          description: "One of: playful, sassy, caring",
        },
      },
      required: ["vibe"],
    },
  },
  {
    name: "setTimerOrReminder",
    description:
      "Sets a live countdown timer, alarm, or focus/Pomodoro reminder in the app.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        kind: {
          type: Type.STRING,
          description: "One of: timer, alarm, focus",
        },
        label: {
          type: Type.STRING,
          description: "Short label (e.g. 'Study focus', 'Pasta timer', 'Morning alarm').",
        },
        durationSeconds: {
          type: Type.NUMBER,
          description:
            "Duration in seconds from now (e.g. 600 for 10 minutes, 1500 for 25 minutes).",
        },
        targetTimeIso: {
          type: Type.STRING,
          description:
            "Optional ISO timestamp if the user specified an exact clock time.",
        },
      },
      required: ["kind", "label"],
    },
  },
  {
    name: "manageTimer",
    description:
      "Lists, pauses, resumes, cancels, or dismisses active timers, alarms, or focus reminders.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: "One of: list, cancel, pause, resume, dismiss",
        },
        labelOrId: {
          type: Type.STRING,
          description: "Optional timer label or 'all'.",
        },
      },
      required: ["action"],
    },
  },
  {
    name: "copyToClipboard",
    description: "Copies a piece of text directly to the user's clipboard.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        text: {
          type: Type.STRING,
          description: "The exact text to copy to the clipboard.",
        },
        label: {
          type: Type.STRING,
          description: "Short label describing what was copied.",
        },
      },
      required: ["text"],
    },
  },
  {
    name: "setVisualMood",
    description:
      "Changes the ambient visual mood lighting color of the Zoya interface.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        mood: {
          type: Type.STRING,
          description: "One of: violet, crimson, cyan, amber",
        },
      },
      required: ["mood"],
    },
  },
  {
    name: "controlVoice",
    description:
      "Controls the live voice call state when the user explicitly says to mute, unmute, or end/disconnect the call.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: "One of: mute, unmute, disconnect",
        },
      },
      required: ["action"],
    },
  },
];

type ClientInboundMessage =
  | {
      type: "init_context";
      vibe?: string;
      memory?: ClientMemoryContext;
      localTimeIso?: string;
      timeZone?: string;
    }
  | { type: "audio"; data: string }
  | { type: "set_vibe"; vibe: string }
  | { type: "timer_alert"; kind: string; label: string }
  | {
      type: "tool_response";
      functionResponses: Array<{
        id?: string;
        name: string;
        response: Record<string, unknown>;
      }>;
    };

function sendJson(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

async function runGroundedLiveLookup(
  query: string,
  category: string,
  localTimeIso?: string,
  timeZone?: string
): Promise<{
  summary: string;
  sources: Array<{ title: string; url: string }>;
}> {
  const prompt = [
    `Answer this real-time ${category} query concisely in 2-3 spoken-friendly plain sentences with current numbers/facts:`,
    query,
    localTimeIso ? `User local time: ${localTimeIso} (${timeZone || "local"}).` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const interaction = await ai.interactions.create({
    model: SEARCH_MODEL,
    input: prompt,
    tools: [{ type: "google_search" }],
    store: false,
  });

  const sources: Array<{ title: string; url: string }> = [];
  const seenUrls = new Set<string>();

  for (const step of interaction.steps ?? []) {
    if (step.type === "model_output") {
      for (const block of step.content ?? []) {
        if (block.type === "text") {
          for (const ann of block.annotations ?? []) {
            if (ann.type === "url_citation" && ann.url && !seenUrls.has(ann.url)) {
              seenUrls.add(ann.url);
              sources.push({
                title: ann.title || new URL(ann.url).hostname.replace(/^www\./, ""),
                url: ann.url,
              });
            }
          }
        }
      }
    }
  }

  return {
    summary:
      interaction.output_text?.trim() ||
      "I checked live search results, though no detailed summary came back.",
    sources: sources.slice(0, 4),
  };
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, model: LIVE_MODEL });
  });

  if (process.env.NODE_ENV === "production") {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    if (url.pathname === "/live") {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req);
      });
    }
  });

  wss.on("connection", async (clientWs, req) => {
    if (!process.env.GEMINI_API_KEY) {
      sendJson(clientWs, {
        type: "error",
        message: "GEMINI_API_KEY is missing. Please add it in Settings > Secrets.",
      });
      clientWs.close(1011, "Missing API key");
      return;
    }

    const reqUrl = new URL(req.url ?? "/live", `http://${req.headers.host ?? "localhost"}`);
    const requestedVoice = reqUrl.searchParams.get("voice") ?? "Aoede";
    const voiceName = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : "Aoede";
    const requestedVibe = reqUrl.searchParams.get("vibe") ?? "playful";
    let currentVibe: ZoyaVibeMode = ALLOWED_VIBES.has(requestedVibe)
      ? (requestedVibe as ZoyaVibeMode)
      : "playful";

    let memoryContext: ClientMemoryContext | undefined;
    let localTimeIso: string | undefined;
    let timeZone: string | undefined;

    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let isClientClosed = false;
    let isReadySent = false;
    let resolveInit: (() => void) | null = null;
    let resolveSetup: (() => void) | null = null;

    const initPromise = new Promise<void>((resolve) => {
      resolveInit = resolve;
      setTimeout(resolve, 260);
    });
    const setupDonePromise = new Promise<void>((resolve) => {
      resolveSetup = resolve;
    });

    const pendingMessages: ClientInboundMessage[] = [];

    const markReady = () => {
      if (isReadySent || isClientClosed) return;
      isReadySent = true;
      sendJson(clientWs, { type: "ready", voice: voiceName, vibe: currentVibe });
    };

    const applyMidSessionVibe = (nextVibe: ZoyaVibeMode) => {
      currentVibe = nextVibe;
      if (!liveSession) return;
      try {
        const updatedInstruction = buildZoyaSystemInstruction({
          vibe: currentVibe,
          memory: memoryContext,
          localTimeIso,
          timeZone,
        });
        liveSession.sendContextUpdate({
          systemInstruction: updatedInstruction,
        });
      } catch (err) {
        console.warn("[sendContextUpdate skipped]", err);
      }
    };

    const forwardToGemini = (msg: ClientInboundMessage) => {
      if (!liveSession) return;
      if (msg.type === "audio" && typeof msg.data === "string") {
        liveSession.sendRealtimeInput({
          audio: {
            data: msg.data,
            mimeType: "audio/pcm;rate=16000",
          },
        });
      } else if (msg.type === "tool_response" && Array.isArray(msg.functionResponses)) {
        for (const resp of msg.functionResponses) {
          if (resp.name === "setVibeMode") {
            const nextVibe = String(resp.response?.vibe ?? "");
            if (ALLOWED_VIBES.has(nextVibe)) {
              applyMidSessionVibe(nextVibe as ZoyaVibeMode);
            }
          }
        }
        liveSession.sendToolResponse({
          functionResponses: msg.functionResponses,
        });
      } else if (msg.type === "set_vibe" && ALLOWED_VIBES.has(msg.vibe)) {
        applyMidSessionVibe(msg.vibe as ZoyaVibeMode);
      } else if (msg.type === "timer_alert") {
        try {
          liveSession.sendClientContent({
            turns: [
              {
                role: "user",
                parts: [
                  {
                    text: `[System Event] The user's ${msg.kind} "${msg.label}" just went off right now. Announce it naturally in 1 crisp spoken sentence matching your current vibe.`,
                  },
                ],
              },
            ],
            turnComplete: true,
          });
        } catch (err) {
          console.warn("[timer_alert forward skipped]", err);
        }
      }
    };

    clientWs.on("message", (rawData) => {
      try {
        const msg = JSON.parse(rawData.toString()) as ClientInboundMessage;
        if (msg.type === "init_context") {
          if (msg.vibe && ALLOWED_VIBES.has(msg.vibe)) {
            currentVibe = msg.vibe as ZoyaVibeMode;
          }
          memoryContext = msg.memory;
          localTimeIso = msg.localTimeIso;
          timeZone = msg.timeZone;
          resolveInit?.();
          return;
        }
        if (!liveSession || !isReadySent) {
          if (pendingMessages.length < 24) pendingMessages.push(msg);
          return;
        }
        forwardToGemini(msg);
      } catch (err) {
        console.error("[WS message parse error]", err);
      }
    });

    clientWs.on("close", () => {
      isClientClosed = true;
      resolveInit?.();
      resolveSetup?.();
      try {
        liveSession?.close();
      } catch {
        // Ignore close errors
      }
    });

    await initPromise;
    if (isClientClosed) return;

    try {
      const systemInstruction = buildZoyaSystemInstruction({
        vibe: currentVibe,
        memory: memoryContext,
        localTimeIso,
        timeZone,
      });

      liveSession = await liveAi.live.connect({
        model: LIVE_MODEL,
        config: {
          responseModalities: [Modality.AUDIO],
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.MINIMAL,
          },
          realtimeInputConfig: {
            automaticActivityDetection: {
              startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_HIGH,
              endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_HIGH,
              prefixPaddingMs: 120,
              silenceDurationMs: 280,
            },
          },
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          systemInstruction,
          tools: [{ functionDeclarations: toolDeclarations }],
        },
        callbacks: {
          onopen: () => {
            setTimeout(() => {
              resolveSetup?.();
            }, 600);
          },
          onmessage: (message: LiveServerMessage) => {
            if (isClientClosed) return;

            if (message.setupComplete) {
              resolveSetup?.();
            }

            const parts = message.serverContent?.modelTurn?.parts ?? [];
            for (const part of parts) {
              if (part.inlineData?.data) {
                sendJson(clientWs, {
                  type: "audio",
                  data: part.inlineData.data,
                });
              }
            }

            if (message.serverContent?.interrupted) {
              sendJson(clientWs, { type: "interrupted" });
            }

            if (message.serverContent?.turnComplete) {
              sendJson(clientWs, { type: "turn_complete" });
            }

            const functionCalls = message.toolCall?.functionCalls;
            if (functionCalls && functionCalls.length > 0) {
              const clientCalls: Array<{
                id?: string;
                name: string;
                args: Record<string, unknown>;
              }> = [];

              for (const call of functionCalls) {
                if (call.name === "lookupLiveInfo") {
                  const args = (call.args ?? {}) as Record<string, unknown>;
                  const query = typeof args.query === "string" ? args.query : "";
                  const category =
                    typeof args.category === "string" ? args.category : "fact";

                  void (async () => {
                    try {
                      const result = await runGroundedLiveLookup(
                        query,
                        category,
                        localTimeIso,
                        timeZone
                      );
                      if (isClientClosed || !liveSession) return;
                      liveSession.sendToolResponse({
                        functionResponses: [
                          {
                            id: call.id,
                            name: call.name,
                            response: {
                              success: true,
                              query,
                              category,
                              summary: result.summary,
                              sources: result.sources,
                            },
                          },
                        ],
                      });
                      sendJson(clientWs, {
                        type: "live_info",
                        query,
                        category,
                        summary: result.summary,
                        sources: result.sources,
                      });
                    } catch (err) {
                      console.error("[lookupLiveInfo error]", err);
                      if (isClientClosed || !liveSession) return;
                      liveSession.sendToolResponse({
                        functionResponses: [
                          {
                            id: call.id,
                            name: call.name,
                            response: {
                              success: false,
                              error: "Live web lookup was temporarily unavailable.",
                            },
                          },
                        ],
                      });
                    }
                  })();
                } else {
                  clientCalls.push({
                    id: call.id,
                    name: call.name ?? "unknown",
                    args: (call.args ?? {}) as Record<string, unknown>,
                  });
                }
              }

              if (clientCalls.length > 0) {
                sendJson(clientWs, {
                  type: "tool_call",
                  functionCalls: clientCalls,
                });
              }
            }
          },
          onerror: (err: unknown) => {
            const msg =
              err instanceof Error
                ? err.message
                : "Live session encountered a connection error.";
            console.error("[Gemini Live error]", err);
            sendJson(clientWs, { type: "error", message: msg });
          },
          onclose: (event?: { code?: number; reason?: string }) => {
            if (!isClientClosed) {
              sendJson(clientWs, {
                type: "closed",
                reason: event?.reason || "Session ended",
              });
              clientWs.close();
            }
          },
        },
      });

      if (isClientClosed) {
        liveSession.close();
        return;
      }

      await setupDonePromise;
      if (isClientClosed) return;

      markReady();
      while (pendingMessages.length > 0) {
        const queued = pendingMessages.shift();
        if (queued) forwardToGemini(queued);
      }

      const greetingPrompt = memoryContext?.userName
        ? `The user (${memoryContext.userName}) just started a live voice call with you. Greet them warmly by name in 1 short sentence matching your ${currentVibe} vibe.`
        : `The user just started a live voice call with you. Say a short, warm, engaging 1-sentence greeting matching your ${currentVibe} vibe.`;

      try {
        liveSession.sendClientContent({
          turns: [
            {
              role: "user",
              parts: [{ text: greetingPrompt }],
            },
          ],
          turnComplete: true,
        });
      } catch (err) {
        console.warn("[Initial greeting skipped]", err);
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to connect to Gemini Live.";
      console.error("[Gemini Live connect failed]", err);
      sendJson(clientWs, { type: "error", message: msg });
      clientWs.close(1011, "Upstream connect failed");
      return;
    }
  });

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Zoya AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
