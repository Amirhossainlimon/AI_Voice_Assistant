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
import fs from "fs";
import http from "http";
import path from "path";
import { fileURLToPath } from "url";
import { WebSocket, WebSocketServer } from "ws";
import zlib from "zlib";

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

interface ClientWindowsContext {
  status?: string;
  projects?: string[];
  apps?: string[];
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
  windowsContext?: ClientWindowsContext;
  localTimeIso?: string;
  timeZone?: string;
}): string {
  const { vibe, memory, windowsContext, localTimeIso, timeZone } = options;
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

  const winProjects = (windowsContext?.projects ?? []).filter(Boolean);
  const winApps = (windowsContext?.apps ?? []).filter(Boolean);
  const windowsSection = `\nWindows 11 Desktop Bridge Status: ${windowsContext?.status || "unknown"}${
    winProjects.length > 0 ? `\n- Configured project folders: ${winProjects.join(", ")}` : ""
  }${winApps.length > 0 ? `\n- Permitted installed apps: ${winApps.join(", ")}` : ""}\n`;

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
${memorySection}${timeSection}${windowsSection}
Windows 11 Desktop & JARVIS Control Rules (CRITICAL):
- You can control the user's real Windows 11 PC ONLY through the dedicated Windows tools below. Never invent or claim arbitrary shell execution.
- Dynamic App Discovery & Launching:
  * "Open Android Studio" / "Open VS Code" / "Open Notepad" / "Launch Calculator" / "Open Chrome" / "Open File Explorer" / "Open Task Manager" -> windowsOpenApp.
  * "Show all installed applications" / "What apps do I have installed?" -> windowsListApps.
  * "Close Chrome" / "Close Notepad" -> windowsCloseApp (always confirmed: false first).
- Advanced Desktop, Browser & Files:
  * Mouse & Keyboard: windowsMouseControl (move, click, double_click, scroll) and windowsKeyboardControl (type text, hotkeys like ctrl+c, alt+tab).
  * Windows & Clipboard: windowsWindowManage (list open windows, switch/focus, minimize, maximize, close) and windowsClipboard (read or write clipboard).
  * Screen Vision & OCR: "Read my screen" / "What error is on my screen?" -> windowsScreenOcr (captures screen + extracts text so you can read and explain it!). "Take a screenshot" -> windowsTakeScreenshot.
  * Browser Tabs: "Next tab" / "Close this tab" / "Reopen closed tab" / "Go back" -> windowsBrowserNav.
  * Files: "Open Downloads folder" / "Open my EduNex project" -> windowsOpenFolder; "Search for resume.pdf" -> windowsSearchFiles; "Open report.pdf" -> windowsOpenFile; "Create folder" -> windowsCreateItem; "Rename/Copy/Move/Delete file" -> windowsManageFile (delete requires confirmation).
- System Monitoring & Power:
  * "Show system info" / "Check CPU, RAM, battery, storage" -> windowsSystemInfo.
  * "Mute volume" / "Volume 60%" -> windowsControlVolume.
  * "Brightness 70%" / "Turn brightness down" -> windowsControlBrightness.
  * "Open Windows Settings" / "Open Terminal" -> windowsOpenUtility.
  * "Lock screen" / "Sleep" / "Restart PC" / "Shut down PC" -> windowsSystemPower (shutdown/restart/sleep ALWAYS confirmed: false first!).
- Developer Assistant:
  * "Open my Flutter/Laravel/Python project" -> windowsOpenDevProject (supports vscode, android_studio, explorer, terminal).
  * "Check git status" / "Run flutter doctor" / "Run flutter analyze" / "Run pytest" / "Check adb devices" -> windowsRunDevCommand (explain any errors clearly and help debug!).
- Confirmation Rules for Sensitive Operations:
  * For windowsCloseApp, windowsCreateItem, windowsManageFile (delete), windowsWindowManage (close), and windowsSystemPower (shutdown/restart/sleep), ALWAYS pass confirmed: false first unless the user already explicitly confirmed that exact action in the prior turn!
  * When awaitingUserConfirmation: true is returned, ask clearly in 1 sentence to confirm verbally or tap Approve on screen.
- Strict Honesty & Spoken Feedback Rule:
  * ONLY confirm an action succeeded when toolResponse.success === true!
  * If bridgeOffline: true, tell them honestly the local Windows Desktop Bridge isn't running on http://127.0.0.1:8000 right now.
  * If needsPairing: true, tell them to paste the terminal pairing code in Hub -> Win 11.

Memory, Notes, Tasks & Vibe Controls:
- Name / Style / Preferences: IMMEDIATELY call rememberUserFact ("Call me Limon", "Speak Banglish", "Remember I prefer dark mode") or forgetUserFact.
- Personal Notes & Tasks: "Take a note..." / "What are my notes?" -> manageNote; "Add task..." / "Mark task done" / "What's on my to-do list?" -> manageTask.
- Vibe Mode: "be more sassy" / "switch to caring mode" / "go playful" -> setVibeMode.

Live Answers (Weather, News, Sports, Facts):
- Whenever the user asks about live weather, current news, recent sports scores, stock/crypto prices, release dates, or real-time facts, ALWAYS call lookupLiveInfo first instead of guessing, then answer concisely in your voice using the grounded result.

Timers, Alarms & Focus Reminders:
- "set a 10 minute timer", "wake me up at 7:30 AM", "start a 25 minute focus block" -> setTimerOrReminder; list/pause/resume/cancel/dismiss -> manageTimer.

Smart Browser Search & Auto-Navigation:
- Web searches / websites ("search YouTube for Flutter playlists", "open Gmail", "open GitHub"): CALL searchWeb or openWebsite immediately without asking permission.
- Extract clean keywords, set platform & YouTube contentType ('playlist', 'video', 'channel', 'live', 'all'), and remember prior context for follow-ups.
- Voice confirmation after tool response: if opened is true confirm crisply; if popupBlocked is true ask them playfully to tap Open or Auto-Tabs once.`;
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
  {
    name: "windowsOpenApp",
    description:
      "Opens any discovered or allowlisted Windows 11 application via POST /open on the local Windows Desktop Bridge (Notepad, Calculator, Chrome, File Explorer, Task Manager, VS Code, Android Studio, Edge, or any Start Menu/Registry installed app).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        appName: {
          type: Type.STRING,
          description: "Installed app name or key (e.g. 'notepad', 'calculator', 'chrome', 'explorer', 'taskmgr', 'vscode', 'Android Studio', or any installed app).",
        },
      },
      required: ["appName"],
    },
  },
  {
    name: "windowsListApps",
    description:
      "Searches or lists dynamically discovered installed applications from Windows Start Menu and Registry.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: "Optional filter keyword (e.g. 'android', 'adobe', 'browser').",
        },
        category: {
          type: Type.STRING,
          description: "Optional category: all, Development, Browsers, Productivity, Communication, Media, System, Utilities.",
        },
      },
    },
  },
  {
    name: "windowsCloseApp",
    description:
      "Closes an allowlisted running Windows application by name. Protected OS processes can never be closed. Always pass confirmed: false first unless user explicitly confirmed.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        appName: {
          type: Type.STRING,
          description: "App name to close (e.g. 'notepad', 'chrome', 'vscode', 'calculator').",
        },
        confirmed: {
          type: Type.BOOLEAN,
          description: "Set true ONLY after the user explicitly confirmed closing the app.",
        },
        force: {
          type: Type.BOOLEAN,
          description: "Set true only if the user specifically asked to force-close.",
        },
      },
      required: ["appName"],
    },
  },
  {
    name: "windowsOpenFolder",
    description:
      "Opens a Windows user folder (Downloads, Desktop, Documents, Pictures, Screenshots) or predefined project folder (e.g. EduNex) in File Explorer or VS Code.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        target: {
          type: Type.STRING,
          description: "Folder shortcut or project name (e.g. 'Downloads', 'Desktop', 'Documents', 'EduNex').",
        },
        openInVsCode: {
          type: Type.BOOLEAN,
          description: "Optional true to open the project folder directly in VS Code instead of File Explorer.",
        },
      },
      required: ["target"],
    },
  },
  {
    name: "windowsOpenFile",
    description:
      "Opens a non-executable document or media file inside allowed Windows directories with its default Windows application.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        filePath: {
          type: Type.STRING,
          description: "Relative shortcut like 'Downloads/notes.txt' or full path inside permitted directories.",
        },
      },
      required: ["filePath"],
    },
  },
  {
    name: "windowsCreateItem",
    description:
      "Creates a new folder or safe text file (.txt, .md, .json, .csv, .log) inside permitted Windows directories. Always pass confirmed: false first unless user already confirmed.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        itemType: {
          type: Type.STRING,
          description: "One of: folder, file",
        },
        location: {
          type: Type.STRING,
          description: "Parent folder shortcut (e.g. 'Desktop', 'Documents', 'Downloads', or project name).",
        },
        name: {
          type: Type.STRING,
          description: "Name of the new folder or text file.",
        },
        content: {
          type: Type.STRING,
          description: "Optional initial text content when itemType is 'file'.",
        },
        confirmed: {
          type: Type.BOOLEAN,
          description: "Set true ONLY after the user explicitly confirmed creating the item.",
        },
      },
      required: ["itemType", "location", "name"],
    },
  },
  {
    name: "windowsTakeScreenshot",
    description:
      "Captures a screenshot of the Windows 11 screen and saves it to Pictures/Zoya Screenshots.",
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: "windowsControlVolume",
    description:
      "Reads or adjusts the Windows 11 master speaker volume or mute state.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: "One of: get, set, up, down, mute, unmute",
        },
        level: {
          type: Type.NUMBER,
          description: "Target volume percentage (0-100) for 'set', or step amount for 'up'/'down'.",
        },
      },
      required: ["action"],
    },
  },
  {
    name: "windowsSystemInfo",
    description:
      "Fetches live Windows 11 system stats including CPU %, RAM usage, free disk space, uptime, and battery.",
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: "windowsOpenUtility",
    description:
      "Opens an allowlisted Windows 11 Settings page or system utility.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        utility: {
          type: Type.STRING,
          description: "One of: settings, display, sound, wifi, bluetooth, windows_update, control_panel, snipping_tool, terminal, device_manager",
        },
      },
      required: ["utility"],
    },
  },
  {
    name: "windowsMouseControl",
    description: "Controls Windows 11 mouse cursor movement, clicks, double-click, or wheel scroll.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: "One of: move, left_click, right_click, double_click, scroll" },
        x: { type: Type.NUMBER, description: "Optional screen X coordinate." },
        y: { type: Type.NUMBER, description: "Optional screen Y coordinate." },
        scrollAmount: { type: Type.NUMBER, description: "Scroll delta (negative scrolls down, positive scrolls up)." },
      },
      required: ["action"],
    },
  },
  {
    name: "windowsKeyboardControl",
    description: "Types text or presses allowlisted keyboard shortcuts (e.g. ctrl+c, ctrl+v, alt+tab, win+d) on Windows 11.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: "One of: type, hotkey, press" },
        text: { type: Type.STRING, description: "Text to type when action is 'type'." },
        keys: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "Key list for 'hotkey'/'press' (e.g. ['ctrl', 'c'] or ['alt', 'tab']).",
        },
      },
      required: ["action"],
    },
  },
  {
    name: "windowsWindowManage",
    description: "Lists open desktop windows or switches, minimizes, maximizes, restores, or closes a window by title.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: "One of: list, focus, minimize, maximize, restore, close" },
        title: { type: Type.STRING, description: "Window title or process substring when focusing/managing a window." },
        confirmed: { type: Type.BOOLEAN, description: "Set true only after explicit confirmation when closing a window." },
      },
      required: ["action"],
    },
  },
  {
    name: "windowsClipboard",
    description: "Reads from or writes text to the Windows 11 system clipboard.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: "One of: read, write" },
        text: { type: Type.STRING, description: "Text to copy when action is 'write'." },
      },
      required: ["action"],
    },
  },
  {
    name: "windowsScreenOcr",
    description: "Captures the Windows 11 screen and extracts readable text (OCR) so Zoya can read what's on screen or explain visible errors.",
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: "windowsBrowserNav",
    description: "Controls open Windows desktop browser tabs and navigation via allowlisted browser shortcuts.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: "One of: new_tab, close_tab, next_tab, prev_tab, reopen_tab, back, forward, refresh, address_bar",
        },
      },
      required: ["action"],
    },
  },
  {
    name: "windowsSearchFiles",
    description: "Searches for files and folders inside permitted Windows directories (Desktop, Documents, Downloads, Pictures, Projects).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: "Filename or keyword to search." },
        location: { type: Type.STRING, description: "Optional folder shortcut like Downloads, Documents, Desktop, or project name." },
      },
      required: ["query"],
    },
  },
  {
    name: "windowsManageFile",
    description: "Renames, copies, moves, or deletes a file/folder inside permitted Windows directories. Deletion requires confirmed: true.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: "One of: rename, copy, move, delete" },
        source: { type: Type.STRING, description: "Source path or shortcut like 'Downloads/notes.txt'." },
        destination: { type: Type.STRING, description: "New name (for rename) or target path/folder." },
        confirmed: { type: Type.BOOLEAN, description: "Set true ONLY after explicit user confirmation for deletion." },
      },
      required: ["action", "source"],
    },
  },
  {
    name: "windowsControlBrightness",
    description: "Reads or adjusts Windows screen brightness (0-100) where supported by hardware.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: "One of: get, set, up, down" },
        level: { type: Type.NUMBER, description: "Target brightness percentage (0-100)." },
      },
      required: ["action"],
    },
  },
  {
    name: "windowsSystemPower",
    description: "Locks, sleeps, restarts, or shuts down the Windows 11 PC. Shutdown, restart, and sleep MUST pass confirmed: false first.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: "One of: lock, sleep, restart, shutdown" },
        confirmed: { type: Type.BOOLEAN, description: "Set true ONLY after user explicitly confirms power action." },
      },
      required: ["action"],
    },
  },
  {
    name: "windowsOpenDevProject",
    description: "Opens a local coding project (Flutter, Python, Laravel, Node, Android, EduNex, etc.) in VS Code, Android Studio, Explorer, or Terminal.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        target: { type: Type.STRING, description: "Project key or folder name." },
        ide: { type: Type.STRING, description: "One of: vscode, android_studio, explorer, terminal" },
      },
      required: ["target"],
    },
  },
  {
    name: "windowsRunDevCommand",
    description: "Runs an approved read-only or test developer command inside a project and returns stdout/stderr so Zoya can report status or explain errors.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        commandKey: {
          type: Type.STRING,
          description: "One of: git_status, git_branch, git_log, flutter_doctor, flutter_analyze, python_version, node_version, npm_test, pytest, php_artisan_about, adb_devices",
        },
        target: { type: Type.STRING, description: "Optional project name or folder shortcut." },
      },
      required: ["commandKey"],
    },
  },
  {
    name: "manageNote",
    description: "Creates, lists, or deletes persistent personal notes in Zoya's local storage.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: "One of: add, list, delete" },
        title: { type: Type.STRING, description: "Short note title." },
        content: { type: Type.STRING, description: "Note body text when adding." },
        keyword: { type: Type.STRING, description: "Keyword when deleting a note." },
      },
      required: ["action"],
    },
  },
  {
    name: "manageTask",
    description: "Adds, lists, completes, or deletes personal to-do tasks in Zoya.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: "One of: add, list, complete, delete" },
        title: { type: Type.STRING, description: "Task description when adding." },
        priority: { type: Type.STRING, description: "One of: low, normal, high" },
        dueText: { type: Type.STRING, description: "Optional due hint like 'Today 5 PM'." },
        keyword: { type: Type.STRING, description: "Task title or keyword when completing/deleting." },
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
      windowsContext?: ClientWindowsContext;
      localTimeIso?: string;
      timeZone?: string;
    }
  | { type: "audio"; data: string }
  | { type: "set_vibe"; vibe: string }
  | { type: "timer_alert"; kind: string; label: string }
  | { type: "user_text"; text: string }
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

const BRIDGE_EXPORT_FILES = [
  "main.py",
  "wake_word.py",
  "requirements.txt",
  "config.example.json",
  "README.md",
  "start-zoya-bridge.bat",
] as const;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipBuffer(entries: Array<{ name: string; content: Buffer }>): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const crc = crc32(entry.content);
    const compressed = zlib.deflateRawSync(entry.content);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0x0021, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(entry.content.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localChunks.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x0021, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(entry.content.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDirSize = centralChunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, ...centralChunks, eocd]);
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, model: LIVE_MODEL });
  });

  app.get("/api/windows-bridge/download", (_req, res) => {
    try {
      const bridgeDir = path.resolve(__dirname, "windows-bridge");
      const entries = BRIDGE_EXPORT_FILES.map((fileName) => {
        const filePath = path.join(bridgeDir, fileName);
        return {
          name: `windows-bridge/${fileName}`,
          content: fs.readFileSync(filePath),
        };
      });
      const zipBuffer = buildZipBuffer(entries);
      res.setHeader("Content-Type", "application/zip");
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="zoya-windows-bridge.zip"'
      );
      res.setHeader("Cache-Control", "no-store");
      res.send(zipBuffer);
    } catch (err) {
      console.error("[windows-bridge/download] error:", err);
      res.status(500).json({ error: "Failed to package Windows bridge files." });
    }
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
    let windowsContext: ClientWindowsContext | undefined;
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
          windowsContext,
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
      } else if (msg.type === "user_text" && typeof msg.text === "string" && msg.text.trim()) {
        try {
          liveSession.sendClientContent({
            turns: [
              {
                role: "user",
                parts: [{ text: msg.text.trim().slice(0, 500) }],
              },
            ],
            turnComplete: true,
          });
        } catch (err) {
          console.warn("[user_text forward skipped]", err);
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
          windowsContext = msg.windowsContext;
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
        windowsContext,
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
          inputAudioTranscription: {},
          outputAudioTranscription: {},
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

            if (message.serverContent?.inputTranscription?.text) {
              sendJson(clientWs, {
                type: "transcript",
                role: "user",
                text: message.serverContent.inputTranscription.text,
              });
            }

            if (message.serverContent?.outputTranscription?.text) {
              sendJson(clientWs, {
                type: "transcript",
                role: "zoya",
                text: message.serverContent.outputTranscription.text,
              });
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
