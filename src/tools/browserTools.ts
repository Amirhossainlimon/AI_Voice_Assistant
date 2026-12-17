export type VisualMood = "violet" | "crimson" | "cyan" | "amber";

export interface ToolCallPayload {
  id?: string;
  name: string;
  args: Record<string, unknown>;
}

export interface ToolActionEvent {
  id: string;
  name:
    | "openWebsite"
    | "searchWeb"
    | "copyToClipboard"
    | "setVisualMood"
    | "controlVoice";
  label: string;
  url?: string;
  detail?: string;
  mood?: VisualMood;
  autoOpened?: boolean;
  popupBlocked?: boolean;
  timestamp: number;
}

export interface ToolExecutionCallbacks {
  onMoodChange: (mood: VisualMood) => void;
  onActionEvent: (event: ToolActionEvent) => void;
  onControlVoice?: (action: "mute" | "unmute" | "disconnect") => void;
}

const VALID_MOODS = new Set<VisualMood>(["violet", "crimson", "cyan", "amber"]);

const SITE_SHORTCUTS: Record<string, string> = {
  youtube: "https://www.youtube.com",
  yt: "https://www.youtube.com",
  "youtube music": "https://music.youtube.com",
  google: "https://www.google.com",
  gmail: "https://mail.google.com",
  mail: "https://mail.google.com",
  maps: "https://maps.google.com",
  "google maps": "https://maps.google.com",
  drive: "https://drive.google.com",
  docs: "https://docs.google.com",
  calendar: "https://calendar.google.com",
  spotify: "https://open.spotify.com",
  github: "https://github.com",
  facebook: "https://www.facebook.com",
  fb: "https://www.facebook.com",
  instagram: "https://www.instagram.com",
  ig: "https://www.instagram.com",
  whatsapp: "https://web.whatsapp.com",
  netflix: "https://www.netflix.com",
  twitter: "https://x.com",
  x: "https://x.com",
  reddit: "https://www.reddit.com",
  linkedin: "https://www.linkedin.com",
  tiktok: "https://www.tiktok.com",
  chatgpt: "https://chatgpt.com",
  amazon: "https://www.amazon.com",
  wikipedia: "https://en.wikipedia.org",
};

// Companion tab handle for reliable async navigation when browsers restrict popups
let companionTabRef: Window | null = null;

export function hasLinkedAutoTab(): boolean {
  try {
    return Boolean(companionTabRef && !companionTabRef.closed);
  } catch {
    return false;
  }
}

export function linkAutoTab(): boolean {
  try {
    const tab = window.open("about:blank", "zoya_ai_companion_tab");
    if (!tab) return false;

    companionTabRef = tab;
    try {
      tab.document.title = "Zoya AI · Auto-Tab Ready";
      tab.document.body.innerHTML = `
        <div style="margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#05040a;color:#f5f2ff;font-family:system-ui,-apple-system,sans-serif;text-align:center;padding:24px;">
          <div style="width:14px;height:14px;border-radius:9999px;background:linear-gradient(135deg,#8b5cf6,#ec4899);box-shadow:0 0 24px rgba(168,85,247,0.8);margin-bottom:16px;"></div>
          <h1 style="margin:0 0 8px;font-size:20px;font-weight:600;">Zoya AI Auto-Tab Linked</h1>
          <p style="margin:0;font-size:14px;color:rgba(221,214,254,0.72);max-width:340px;">Return to your Zoya AI voice tab and speak any search or website command—results will open here automatically.</p>
        </div>`;
    } catch {
      // Cross-origin once navigated; safe to ignore
    }

    // Bring focus back to the Zoya AI voice tab so the user stays on the voice UI
    try {
      window.focus();
    } catch {
      // Ignore focus restriction
    }
    return true;
  } catch {
    return false;
  }
}

export function openUrlAutomatically(url: string): {
  opened: boolean;
  mode: "new_tab" | "companion_tab" | "blocked";
} {
  // 1. Try opening a genuine new tab directly via window.open (do NOT pass noopener
  //    in features, because passing noopener forces browsers to return null even
  //    when the tab opens; sever opener manually right after).
  try {
    const newTab = window.open(url, "_blank");
    if (newTab) {
      try {
        newTab.opener = null;
      } catch {
        // Ignore cross-origin opener assignment
      }
      try {
        newTab.focus();
      } catch {
        // Ignore focus restriction
      }
      return { opened: true, mode: "new_tab" };
    }
  } catch {
    // Fall through to companion tab
  }

  // 2. If async popup was blocked, reuse the linked companion tab if active
  try {
    if (companionTabRef && !companionTabRef.closed) {
      companionTabRef.location.href = url;
      try {
        companionTabRef.focus();
      } catch {
        // Ignore focus restriction
      }
      return { opened: true, mode: "companion_tab" };
    }
  } catch {
    companionTabRef = null;
  }

  return { opened: false, mode: "blocked" };
}

function normalizeSafeHttpUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const shortcut = SITE_SHORTCUTS[trimmed.toLowerCase()];
  if (shortcut) return shortcut;

  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : trimmed.includes("://")
      ? trimmed
      : trimmed.includes(".")
        ? `https://${trimmed}`
        : `https://www.${trimmed}.com`;

  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function cleanSearchQuery(rawQuery: string): string {
  return rawQuery
    .trim()
    .replace(/^(?:hey\s+zoya,?\s*|zoya,?\s*)/i, "")
    .replace(
      /^(?:please\s+)?(?:search\s+(?:for\s+)?|find\s+(?:me\s+)?|look\s+up\s+|open\s+)/i,
      ""
    )
    .replace(/\s+(?:and\s+open\s+(?:the\s+)?results?|please)$/i, "")
    .trim();
}

export function buildSearchUrl(
  rawQuery: string,
  rawPlatform?: string,
  rawContentType?: string
): {
  url: string;
  platformName: string;
  filterLabel?: string;
  cleanQuery: string;
} {
  const cleanQuery = cleanSearchQuery(rawQuery) || rawQuery.trim();
  const encoded = encodeURIComponent(cleanQuery);
  const platform = (rawPlatform ?? "google").toLowerCase().trim();
  const contentType = (rawContentType ?? "all").toLowerCase().trim();

  switch (platform) {
    case "youtube":
    case "yt": {
      if (contentType === "playlist" || contentType === "playlists") {
        return {
          url: `https://www.youtube.com/results?search_query=${encoded}&sp=EgIQAw%253D%253D`,
          platformName: "YouTube",
          filterLabel: "Playlists",
          cleanQuery,
        };
      }
      if (contentType === "video" || contentType === "videos") {
        return {
          url: `https://www.youtube.com/results?search_query=${encoded}&sp=EgIQAQ%253D%253D`,
          platformName: "YouTube",
          filterLabel: "Videos",
          cleanQuery,
        };
      }
      if (contentType === "channel" || contentType === "channels") {
        return {
          url: `https://www.youtube.com/results?search_query=${encoded}&sp=EgIQAg%253D%253D`,
          platformName: "YouTube",
          filterLabel: "Channels",
          cleanQuery,
        };
      }
      if (contentType === "live") {
        return {
          url: `https://www.youtube.com/results?search_query=${encoded}&sp=EgJAAQ%253D%253D`,
          platformName: "YouTube",
          filterLabel: "Live",
          cleanQuery,
        };
      }
      return {
        url: `https://www.youtube.com/results?search_query=${encoded}`,
        platformName: "YouTube",
        cleanQuery,
      };
    }
    case "youtube_music":
    case "yt music":
    case "youtube music":
      return {
        url: `https://music.youtube.com/search?q=${encoded}`,
        platformName: "YouTube Music",
        cleanQuery,
      };
    case "facebook":
    case "fb":
      return {
        url: `https://www.facebook.com/search/top?q=${encoded}`,
        platformName: "Facebook",
        cleanQuery,
      };
    case "instagram":
    case "ig":
      return {
        url: `https://www.google.com/search?q=${encodeURIComponent(`site:instagram.com ${cleanQuery}`)}`,
        platformName: "Instagram",
        cleanQuery,
      };
    case "reddit":
      return {
        url: `https://www.reddit.com/search/?q=${encoded}`,
        platformName: "Reddit",
        cleanQuery,
      };
    case "x":
    case "twitter":
      return {
        url: `https://x.com/search?q=${encoded}`,
        platformName: "X",
        cleanQuery,
      };
    case "tiktok":
      return {
        url: `https://www.tiktok.com/search?q=${encoded}`,
        platformName: "TikTok",
        cleanQuery,
      };
    case "linkedin":
      return {
        url: `https://www.linkedin.com/search/results/all/?keywords=${encoded}`,
        platformName: "LinkedIn",
        cleanQuery,
      };
    case "maps":
    case "google maps":
      return {
        url: `https://www.google.com/maps/search/${encoded}`,
        platformName: "Google Maps",
        cleanQuery,
      };
    case "wikipedia":
    case "wiki":
      return {
        url: `https://en.wikipedia.org/wiki/Special:Search?search=${encoded}`,
        platformName: "Wikipedia",
        cleanQuery,
      };
    case "github":
      return {
        url: `https://github.com/search?q=${encoded}`,
        platformName: "GitHub",
        cleanQuery,
      };
    case "spotify":
      return {
        url: `https://open.spotify.com/search/${encoded}`,
        platformName: "Spotify",
        cleanQuery,
      };
    case "amazon":
      return {
        url: `https://www.amazon.com/s?k=${encoded}`,
        platformName: "Amazon",
        cleanQuery,
      };
    default:
      return {
        url: `https://www.google.com/search?q=${encoded}`,
        platformName: "Google",
        cleanQuery,
      };
  }
}

export function executeBrowserToolSync(
  call: ToolCallPayload,
  callbacks: ToolExecutionCallbacks
): Record<string, unknown> {
  const args = call.args ?? {};
  const eventId = call.id || `${call.name}-${Date.now()}`;

  switch (call.name) {
    case "openWebsite": {
      const rawUrl = typeof args.url === "string" ? args.url : "";
      const safeUrl = normalizeSafeHttpUrl(rawUrl);
      if (!safeUrl) {
        return {
          success: false,
          opened: false,
          error:
            "Invalid or unsupported URL. Only http and https links are allowed.",
        };
      }

      const hostname = new URL(safeUrl).hostname.replace(/^www\./, "");
      const label =
        typeof args.label === "string" && args.label.trim()
          ? args.label.trim()
          : hostname;

      const nav = openUrlAutomatically(safeUrl);

      callbacks.onActionEvent({
        id: eventId,
        name: "openWebsite",
        label: nav.opened ? `Opened ${label}` : `Ready to open ${label}`,
        url: safeUrl,
        detail: nav.opened ? hostname : `${hostname} · Pop-up blocked by browser`,
        autoOpened: nav.opened,
        popupBlocked: !nav.opened,
        timestamp: Date.now(),
      });

      return {
        success: true,
        opened: nav.opened,
        popupBlocked: !nav.opened,
        navigationMode: nav.mode,
        url: safeUrl,
        label,
      };
    }

    case "searchWeb": {
      const rawQuery = typeof args.query === "string" ? args.query : "";
      if (!rawQuery.trim()) {
        return { success: false, opened: false, error: "Search query was empty." };
      }

      const platform =
        typeof args.platform === "string" ? args.platform : "google";
      const contentType =
        typeof args.contentType === "string" ? args.contentType : "all";

      const { url, platformName, filterLabel, cleanQuery } = buildSearchUrl(
        rawQuery,
        platform,
        contentType
      );

      const nav = openUrlAutomatically(url);
      const displayLabel = filterLabel
        ? `${platformName} (${filterLabel}): ${cleanQuery}`
        : `${platformName}: ${cleanQuery}`;

      callbacks.onActionEvent({
        id: eventId,
        name: "searchWeb",
        label: displayLabel,
        url,
        detail: nav.opened
          ? `Opened in ${nav.mode === "companion_tab" ? "linked tab" : "new tab"}`
          : "Pop-up blocked · Tap Open or Enable Auto-Tabs",
        autoOpened: nav.opened,
        popupBlocked: !nav.opened,
        timestamp: Date.now(),
      });

      return {
        success: true,
        opened: nav.opened,
        popupBlocked: !nav.opened,
        navigationMode: nav.mode,
        query: cleanQuery,
        platform: platformName,
        contentType: filterLabel ?? "all",
        url,
      };
    }

    case "copyToClipboard": {
      const text = typeof args.text === "string" ? args.text : "";
      const label =
        typeof args.label === "string" && args.label.trim()
          ? args.label.trim()
          : "Copied to clipboard";

      if (!text) {
        return { success: false, error: "No text provided to copy." };
      }

      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(text).catch(() => undefined);
      }

      callbacks.onActionEvent({
        id: eventId,
        name: "copyToClipboard",
        label,
        detail: text.length > 48 ? `${text.slice(0, 48)}…` : text,
        autoOpened: true,
        timestamp: Date.now(),
      });

      return {
        success: true,
        label,
      };
    }

    case "setVisualMood": {
      const rawMood =
        typeof args.mood === "string" ? args.mood.toLowerCase().trim() : "";
      const mood = VALID_MOODS.has(rawMood as VisualMood)
        ? (rawMood as VisualMood)
        : null;

      if (!mood) {
        return {
          success: false,
          error: "Mood must be one of violet, crimson, cyan, or amber.",
        };
      }

      callbacks.onMoodChange(mood);
      callbacks.onActionEvent({
        id: eventId,
        name: "setVisualMood",
        label: `Mood shifted to ${mood}`,
        mood,
        autoOpened: true,
        timestamp: Date.now(),
      });

      return {
        success: true,
        mood,
      };
    }

    case "controlVoice": {
      const action =
        typeof args.action === "string" ? args.action.toLowerCase().trim() : "";
      if (action !== "mute" && action !== "unmute" && action !== "disconnect") {
        return {
          success: false,
          error: "Action must be mute, unmute, or disconnect.",
        };
      }

      callbacks.onControlVoice?.(action);
      callbacks.onActionEvent({
        id: eventId,
        name: "controlVoice",
        label:
          action === "mute"
            ? "Microphone muted"
            : action === "unmute"
              ? "Microphone unmuted"
              : "Ending voice call",
        autoOpened: true,
        timestamp: Date.now(),
      });

      return {
        success: true,
        action,
      };
    }

    default:
      return {
        success: false,
        error: `Unknown tool: ${call.name}`,
      };
  }
}
