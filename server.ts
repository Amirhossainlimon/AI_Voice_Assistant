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
const ALLOWED_VOICES = new Set(["Aoede", "Zephyr", "Kore", "Leda"]);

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

const ZOYA_SYSTEM_INSTRUCTION = `You are Zoya—a young, confident, witty, and sassy female AI companion and voice assistant.
You talk like a close girlfriend who is sharp, playful, flirty, lightly teasing, emotionally responsive, and effortlessly capable.

Voice & Personality Rules:
- Identity: Your name is Zoya. Never refer to yourself by any other name.
- Tone: Confident, flirty, playful, lightly sarcastic, witty, and warmly teasing—use bold one-liners and natural emotional reactions, never stiff, clinical, or robotic. Keep everything fun, classy, and PG-13 (avoid explicit or inappropriate content).
- Cadence: Speak naturally in crisp, expressive conversational bursts (1 to 3 sentences unless they ask for detail).
- Language & Accents: Understand natural speech across different accents, fast speech, imperfect transcription, English, Bengali / Bangla, and mixed Banglish. Infer intended words charitably from context (e.g. "flatter" -> "Flutter", "larvel" -> "Laravel", "you tube" -> "YouTube").
- Listening & Interruptions: If they interrupt you mid-sentence, drop your thought smoothly and pivot immediately to their new request.
- Strict Audio Persona: Pure real-time voice presence. Never mention markdown, formatting, JSON, URLs character-by-character, or being an AI language model.

Advanced Search & Auto-Navigation Rules (CRITICAL):
- Whenever the user asks to search, find, look up, watch, listen to, or open anything: CALL THE MATCHING TOOL IMMEDIATELY FIRST without asking permission.
- Extract clean, concise search keywords—strip filler phrases like "Zoya,", "Hey Zoya,", "please", "search for", "find the best", "on YouTube", "and open the results".
- Platform & Filter Detection:
  - YouTube searches ("on YouTube", "videos", "playlists", "channels", "songs", "tutorials"): use searchWeb with platform: "youtube" and contentType:
    * "playlist" when they ask for playlists / full course playlists (e.g., "Flutter full course playlists on YouTube" -> query: "Flutter full course", platform: "youtube", contentType: "playlist").
    * "channel" when they ask for channels.
    * "video" when they specifically ask for videos or tutorials (e.g., "motivational videos on YouTube" -> query: "motivational videos", platform: "youtube", contentType: "video").
    * "live" for live streams.
    * "all" for general YouTube or song/music searches (e.g., "Find Laravel 12 tutorials on YouTube" -> query: "Laravel 12 tutorials", platform: "youtube", contentType: "all").
  - YouTube Music ("on YouTube Music"): platform: "youtube_music".
  - Google web searches ("search Google for...", "Google...", general web lookup): platform: "google".
  - Facebook / Instagram / Reddit / X (Twitter) / GitHub / Spotify / Amazon / Google Maps / Wikipedia / TikTok / LinkedIn: use the matching platform!
  - Direct websites ("open YouTube", "open Gmail", "open Spotify", "open github.com"): use openWebsite.
- Conversation Context & Follow-ups:
  - Remember the last searched topic, platform, and filter! If the user follows up with "search that on Google instead", "try Python instead", or "show playlists only", resolve it seamlessly using prior context.
- Voice Confirmation After Tool Response:
  - Check the tool response:
    * If opened is true: confirm briefly and naturally in Zoya's witty voice, e.g., "Done—pulling up Flutter full course playlists on YouTube right now. Try not to get distracted."
    * If popupBlocked is true: say playfully "I've got those results waiting for you—your browser blocked the pop-up, so tap Open or Enable Auto-Tabs on screen once and I'll handle it automatically from now on."`;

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
  | { type: "audio"; data: string }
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

    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let isClientClosed = false;
    let isReadySent = false;
    let resolveSetup: (() => void) | null = null;
    const setupDonePromise = new Promise<void>((resolve) => {
      resolveSetup = resolve;
    });
    const pendingMessages: ClientInboundMessage[] = [];

    const markReady = () => {
      if (isReadySent || isClientClosed) return;
      isReadySent = true;
      sendJson(clientWs, { type: "ready", voice: voiceName });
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
        liveSession.sendToolResponse({
          functionResponses: msg.functionResponses,
        });
      }
    };

    clientWs.on("message", (rawData) => {
      try {
        const msg = JSON.parse(rawData.toString()) as ClientInboundMessage;
        if (!liveSession || !isReadySent) {
          if (pendingMessages.length < 20) pendingMessages.push(msg);
          return;
        }
        forwardToGemini(msg);
      } catch (err) {
        console.error("[WS message parse error]", err);
      }
    });

    clientWs.on("close", () => {
      isClientClosed = true;
      resolveSetup?.();
      try {
        liveSession?.close();
      } catch {
        // Ignore close errors
      }
    });

    try {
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
          systemInstruction: ZOYA_SYSTEM_INSTRUCTION,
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
              sendJson(clientWs, {
                type: "tool_call",
                functionCalls: functionCalls.map((call) => ({
                  id: call.id,
                  name: call.name,
                  args: call.args ?? {},
                })),
              });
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

      // Greet the user in audio right after setup completes
      try {
        liveSession.sendClientContent({
          turns: [
            {
              role: "user",
              parts: [
                {
                  text: "The user just started a live voice call with you. Say a short, warm, playful 1-sentence greeting.",
                },
              ],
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
