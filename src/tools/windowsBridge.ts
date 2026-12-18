export type WindowsBridgeStatus =
  | "offline"
  | "needs_pairing"
  | "not_windows"
  | "connected";

export interface WindowsDriveInfo {
  mount: string;
  free_gb: number;
  total_gb: number;
  percent: number;
}

export interface WindowsSystemInfo {
  ok: boolean;
  hostname: string;
  os: string;
  os_version: string;
  cpu_cores: number;
  cpu_percent: number;
  ram_used_gb: number;
  ram_total_gb: number;
  ram_percent: number;
  disk_free_gb: number;
  disk_total_gb: number;
  drives?: WindowsDriveInfo[];
  active_window?: string | null;
  uptime_minutes: number;
  battery_percent: number | null;
  battery_plugged: boolean | null;
}

export interface WindowsCatalog {
  apps: Array<{ key: string; label: string; category?: string }>;
  total_discovered?: number;
  projects: Record<string, string>;
  utilities: string[];
}

export interface DiscoveredWindowsApp {
  key: string;
  name: string;
  executable: string;
  category: string;
  source: string;
  running: boolean;
}

export interface WindowsAuditLogItem {
  id: string;
  timestamp: string;
  action: string;
  target: string;
  status: "ok" | "blocked" | "error" | "confirm_required";
  detail: string;
}

export interface DevToolStatus {
  name: string;
  installed: boolean;
  path: string | null;
  version: string | null;
}

export interface DevProjectItem {
  key: string;
  name: string;
  path: string;
  exists: boolean;
  type: string;
}

export interface DevToolsSnapshot {
  ok: boolean;
  tools: DevToolStatus[];
  projects: DevProjectItem[];
  allowed_commands: Array<{
    key: string;
    label: string;
    needs_project: boolean;
  }>;
}

export interface VisibleWindowItem {
  hwnd: number;
  title: string;
  pid: number;
  process: string;
}

export interface WindowsWakeWordState {
  ok: boolean;
  running: boolean;
  engine: string;
  mic_permitted: boolean;
  sensitivity: number;
  phrases: string[];
  autostart: boolean;
  last_error?: string | null;
  latest_event_id: number;
  pending_events: Array<{
    id: number;
    phrase: string;
    source: string;
    timestamp: number;
  }>;
}

export interface WindowsExecutionStatus {
  ok: boolean;
  label: string;
  detail: string;
  appName?: string;
  endpoint?: string;
  timestamp: number;
}

export interface PendingWindowsConfirmation {
  id: string;
  kind:
    | "close_app"
    | "create_item"
    | "delete_file"
    | "system_power"
    | "close_window";
  title: string;
  detail: string;
  endpoint:
    | "/apps/close"
    | "/files/create"
    | "/files/manage"
    | "/system/power"
    | "/windows/manage";
  payload: Record<string, unknown>;
  createdAt: number;
}

export interface WindowsToolCallbacks {
  onStatusChange?: (status: WindowsBridgeStatus) => void;
  onActionFeedback?: (event: {
    label: string;
    detail?: string;
    isError?: boolean;
  }) => void;
  onExecutionStatus?: (status: WindowsExecutionStatus) => void;
  onRequestConfirmation?: (pending: PendingWindowsConfirmation) => void;
  onSystemInfo?: (info: WindowsSystemInfo) => void;
}

export interface AllowedWindowsApp {
  key: string;
  label: string;
  apiAppNames: string[];
  aliases: string[];
}

// Built-in core allowlist (extended dynamically by /catalog and /apps/discovered)
export const PREDEFINED_WINDOWS_APPS: AllowedWindowsApp[] = [
  {
    key: "notepad",
    label: "Notepad",
    apiAppNames: ["notepad"],
    aliases: ["notepad", "note pad", "notepad.exe"],
  },
  {
    key: "calculator",
    label: "Calculator",
    apiAppNames: ["calculator", "calc"],
    aliases: ["calculator", "calc", "calc.exe"],
  },
  {
    key: "chrome",
    label: "Chrome",
    apiAppNames: ["chrome", "google chrome"],
    aliases: ["chrome", "google chrome", "chrome.exe"],
  },
  {
    key: "explorer",
    label: "File Explorer",
    apiAppNames: ["explorer", "file_explorer", "file explorer"],
    aliases: ["file explorer", "file_explorer", "explorer", "explorer.exe"],
  },
  {
    key: "taskmgr",
    label: "Task Manager",
    apiAppNames: ["taskmgr", "task_manager", "task manager"],
    aliases: ["task manager", "task_manager", "taskmgr", "taskmgr.exe"],
  },
  {
    key: "vscode",
    label: "VS Code",
    apiAppNames: ["vscode", "vs code"],
    aliases: ["vscode", "vs code", "visual studio code", "code"],
  },
  {
    key: "android_studio",
    label: "Android Studio",
    apiAppNames: ["android_studio", "android studio"],
    aliases: ["android studio", "android_studio", "studio64"],
  },
  {
    key: "edge",
    label: "Microsoft Edge",
    apiAppNames: ["edge", "microsoft edge"],
    aliases: ["edge", "microsoft edge", "msedge", "msedge.exe"],
  },
];

const APP_ALIAS_MAP = new Map<string, AllowedWindowsApp>();
for (const entry of PREDEFINED_WINDOWS_APPS) {
  APP_ALIAS_MAP.set(entry.key.toLowerCase(), entry);
  APP_ALIAS_MAP.set(entry.label.toLowerCase(), entry);
  for (const alias of entry.aliases) {
    APP_ALIAS_MAP.set(alias.toLowerCase(), entry);
  }
}

let catalogCustomApps: Array<{ key: string; label: string }> = [];

export const DEFAULT_WINDOWS_BRIDGE_PORT = 8000;

// Kept strictly in JS memory (never written to localStorage)
let bridgePort = DEFAULT_WINDOWS_BRIDGE_PORT;
let bridgeToken = "";

export function getWindowsBridgeConfig(): { port: number; hasToken: boolean } {
  return { port: bridgePort, hasToken: bridgeToken.trim().length > 0 };
}

export function setWindowsBridgeConfig(port: number, token: string): void {
  const validPort =
    Number.isInteger(port) && port >= 1024 && port <= 65535
      ? port
      : DEFAULT_WINDOWS_BRIDGE_PORT;
  bridgePort = validPort;
  bridgeToken = token.trim();
}

export function getWindowsBridgeUrl(): string {
  return `http://127.0.0.1:${bridgePort}`;
}

export function resolveAllowedWindowsApp(
  rawAppName: string
): AllowedWindowsApp | null {
  const norm = rawAppName.trim().toLowerCase();
  if (!norm) return null;

  const builtIn = APP_ALIAS_MAP.get(norm);
  if (builtIn) return builtIn;

  // Match dynamically discovered installed apps from Start Menu / Registry
  const exactDiscovered = catalogCustomApps.find(
    (c) =>
      c.key.trim().toLowerCase() === norm ||
      c.label.trim().toLowerCase() === norm
  );
  const partialDiscovered =
    exactDiscovered ??
    catalogCustomApps.find(
      (c) =>
        c.label.trim().toLowerCase().includes(norm) ||
        c.key.trim().toLowerCase().includes(norm.replace(/\s+/g, "_"))
    );

  if (partialDiscovered) {
    return {
      key: partialDiscovered.key,
      label: partialDiscovered.label,
      apiAppNames: [partialDiscovered.label, partialDiscovered.key],
      aliases: [
        partialDiscovered.key.toLowerCase(),
        partialDiscovered.label.toLowerCase(),
      ],
    };
  }

  return null;
}

async function fetchBridgeJson<T>(
  path: string,
  options: {
    method?: "GET" | "POST";
    body?: Record<string, unknown>;
    timeoutMs?: number;
  } = {}
): Promise<{ status: number; ok: boolean; data: T | null; networkError?: string }> {
  const controller = new AbortController();
  const timer = window.setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? 6000
  );

  try {
    const headers: Record<string, string> = {};
    if (bridgeToken) {
      headers["X-Zoya-Token"] = bridgeToken;
    }
    if (options.body) {
      headers["Content-Type"] = "application/json";
    }

    const res = await fetch(`${getWindowsBridgeUrl()}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    let data: T | null = null;
    try {
      data = (await res.json()) as T;
    } catch {
      data = null;
    }
    return { status: res.status, ok: res.ok, data };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === "AbortError"
        ? `Windows bridge timed out at ${getWindowsBridgeUrl()}.`
        : `Cannot reach Windows bridge at ${getWindowsBridgeUrl()}.`;
    return { status: 0, ok: false, data: null, networkError: msg };
  } finally {
    window.clearTimeout(timer);
  }
}

export function isRunningInsideIframe(): boolean {
  try {
    return typeof window !== "undefined" && window.self !== window.top;
  } catch {
    return true;
  }
}

export async function checkWindowsBridgeHealth(): Promise<{
  status: WindowsBridgeStatus;
  os?: string;
  service?: string;
  errorDetail?: string;
}> {
  let res = await fetchBridgeJson<{
    ok?: boolean;
    status?: string;
    service?: string;
    is_windows?: boolean;
    requires_token?: boolean;
    paired?: boolean;
    os?: string;
  }>("/health", { timeoutMs: 2200 });

  if (res.status === 404) {
    res = await fetchBridgeJson<{
      ok?: boolean;
      status?: string;
      service?: string;
      is_windows?: boolean;
      requires_token?: boolean;
      paired?: boolean;
      os?: string;
    }>("/", { timeoutMs: 2200 });
  }

  if (res.status === 0) {
    const iframeHint = isRunningInsideIframe()
      ? " If your Python bridge IS running, Chrome often blocks localhost inside embedded preview frames — open Zoya in its own browser tab."
      : " Make sure the Python bridge is running on this exact port on your Windows PC.";
    return {
      status: "offline",
      errorDetail: `${res.networkError || `Cannot reach ${getWindowsBridgeUrl()}.`}${iframeHint}`,
    };
  }

  if (!res.ok) {
    return {
      status: "offline",
      errorDetail: `Endpoint ${getWindowsBridgeUrl()} returned HTTP ${res.status}.`,
    };
  }

  if (res.data?.requires_token === true && res.data?.paired === false) {
    return {
      status: "needs_pairing",
      os: res.data.os,
      service: res.data.service,
      errorDetail: `Bridge reachable at ${getWindowsBridgeUrl()}, but the Pairing Token did not match. Copy the 12-character token from your Windows terminal.`,
    };
  }
  if (res.data?.is_windows === false) {
    return {
      status: "not_windows",
      os: res.data.os,
      service: res.data.service,
      errorDetail: `Bridge at ${getWindowsBridgeUrl()} is running on ${res.data.os ?? "a non-Windows OS"}, not Windows 11.`,
    };
  }
  return {
    status: "connected",
    os: typeof res.data?.os === "string" ? res.data.os : "Windows",
    service: res.data?.service,
  };
}

export async function fetchWindowsCatalog(): Promise<WindowsCatalog | null> {
  const res = await fetchBridgeJson<WindowsCatalog & { ok?: boolean }>(
    "/catalog",
    { timeoutMs: 2500 }
  );
  if (!res.ok || !res.data?.ok) return null;

  const apps = res.data.apps ?? [];
  const builtInKeys = new Set(PREDEFINED_WINDOWS_APPS.map((a) => a.key));
  catalogCustomApps = apps.filter((a) => !builtInKeys.has(a.key.toLowerCase()));

  return {
    apps,
    total_discovered: res.data.total_discovered,
    projects: res.data.projects ?? {},
    utilities: res.data.utilities ?? [],
  };
}

export async function fetchDiscoveredApps(
  q = "",
  category = "all"
): Promise<{
  ok: boolean;
  apps: DiscoveredWindowsApp[];
  categories: string[];
  count: number;
} | null> {
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q.trim());
  if (category.trim() && category !== "all") params.set("category", category);
  const qs = params.toString() ? `?${params.toString()}` : "";
  const res = await fetchBridgeJson<{
    ok: boolean;
    apps: DiscoveredWindowsApp[];
    categories: string[];
    count: number;
  }>(`/apps/discovered${qs}`, { timeoutMs: 3500 });
  if (!res.ok || !res.data?.ok) return null;

  // Keep discovered allowlist synced in memory for dynamic voice launches
  const builtInKeys = new Set(PREDEFINED_WINDOWS_APPS.map((a) => a.key));
  catalogCustomApps = (res.data.apps ?? [])
    .filter((a) => !builtInKeys.has(a.key.toLowerCase()))
    .map((a) => ({ key: a.key, label: a.name }));

  return res.data;
}

export async function refreshDiscoveredApps(): Promise<boolean> {
  const res = await fetchBridgeJson<{ ok: boolean }>("/apps/refresh", {
    method: "POST",
    body: {},
    timeoutMs: 6000,
  });
  return Boolean(res.ok && res.data?.ok);
}

export async function fetchWindowsSystemInfo(): Promise<WindowsSystemInfo | null> {
  const res = await fetchBridgeJson<WindowsSystemInfo>("/system/info", {
    timeoutMs: 3000,
  });
  if (!res.ok || !res.data?.ok) return null;
  return res.data;
}

export async function fetchWindowsLogs(
  limit = 40
): Promise<WindowsAuditLogItem[]> {
  const res = await fetchBridgeJson<{
    ok: boolean;
    logs: WindowsAuditLogItem[];
  }>(`/logs?limit=${limit}`, { timeoutMs: 2500 });
  if (!res.ok || !res.data?.ok) return [];
  return res.data.logs ?? [];
}

export async function fetchDevTools(): Promise<DevToolsSnapshot | null> {
  const res = await fetchBridgeJson<DevToolsSnapshot>("/dev/tools", {
    timeoutMs: 5000,
  });
  if (!res.ok || !res.data?.ok) return null;
  return res.data;
}

export async function fetchVisibleWindows(): Promise<{
  active: string | null;
  windows: VisibleWindowItem[];
} | null> {
  const res = await fetchBridgeJson<{
    ok: boolean;
    active: string | null;
    windows: VisibleWindowItem[];
  }>("/windows/list", { timeoutMs: 3000 });
  if (!res.ok || !res.data?.ok) return null;
  return { active: res.data.active, windows: res.data.windows ?? [] };
}

export async function fetchWakeWordStatus(
  sinceId = 0
): Promise<WindowsWakeWordState | null> {
  const res = await fetchBridgeJson<WindowsWakeWordState>(
    `/wakeword/status?since_id=${sinceId}`,
    { timeoutMs: 2200 }
  );
  if (!res.ok || !res.data?.ok) return null;
  return res.data;
}

export async function controlWakeWord(
  action:
    | "start"
    | "stop"
    | "mic_allow"
    | "mic_deny"
    | "enable_autostart"
    | "disable_autostart"
    | "test_trigger",
  sensitivity?: number
): Promise<WindowsWakeWordState & { message?: string; error?: string }> {
  const res = await fetchBridgeJson<
    WindowsWakeWordState & { message?: string; error?: string }
  >("/wakeword/control", {
    method: "POST",
    body: {
      action,
      ...(sensitivity !== undefined ? { sensitivity } : {}),
    },
    timeoutMs: 3500,
  });
  if (!res.ok || !res.data) {
    return {
      ok: false,
      running: false,
      engine: "offline",
      mic_permitted: false,
      sensitivity: 0.55,
      phrases: ["hey zoya", "hello zoya"],
      autostart: false,
      latest_event_id: 0,
      pending_events: [],
      error: res.networkError || `HTTP ${res.status}`,
    };
  }
  return res.data;
}

function isPayloadFailure(data: Record<string, unknown> | null): boolean {
  if (!data) return false;
  if (data.ok === false) return true;
  if (typeof data.status === "string" && data.status.toLowerCase() === "error") {
    return true;
  }
  if (typeof data.error === "string" && data.error.trim().length > 0) {
    return true;
  }
  return false;
}

function extractApiMessage(
  data: Record<string, unknown> | null,
  fallback: string
): string {
  if (!data) return fallback;
  const candidate =
    data.detail ?? data.error ?? data.message ?? data.status_message;
  if (typeof candidate === "string" && candidate.trim()) {
    return candidate.trim();
  }
  return fallback;
}

export async function openAllowedWindowsApp(
  rawAppName: string
): Promise<{
  ok: boolean;
  label: string;
  appName?: string;
  message: string;
  endpoint?: string;
  bridgeOffline?: boolean;
  needsPairing?: boolean;
  blockedByAllowlist?: boolean;
  data?: Record<string, unknown>;
}> {
  // Ensure discovered catalog is loaded if bridge is connected and custom list is empty
  if (catalogCustomApps.length === 0) {
    await fetchWindowsCatalog().catch(() => null);
  }

  const resolved = resolveAllowedWindowsApp(rawAppName);
  if (!resolved) {
    const clean = rawAppName.trim() || "(empty)";
    return {
      ok: false,
      label: `Not found: ${clean}`,
      blockedByAllowlist: true,
      message: `'${clean}' was not found in Zoya's discovered or allowlisted Windows applications.`,
    };
  }

  let lastError = `Failed to open ${resolved.label}.`;
  let needsPairing = false;
  let bridgeOffline = false;

  for (const candidateName of resolved.apiAppNames) {
    let endpointUsed = "/open";
    let res = await fetchBridgeJson<Record<string, unknown>>(endpointUsed, {
      method: "POST",
      body: { app_name: candidateName },
      timeoutMs: 5000,
    });

    if (res.status === 404) {
      endpointUsed = "/apps/open";
      res = await fetchBridgeJson<Record<string, unknown>>(endpointUsed, {
        method: "POST",
        body: { app_name: candidateName },
        timeoutMs: 5000,
      });
    }

    if (res.status === 0) {
      bridgeOffline = true;
      lastError =
        res.networkError ||
        `Windows Desktop Bridge is offline at ${getWindowsBridgeUrl()}.`;
      break;
    }

    if (res.status === 401) {
      needsPairing = true;
      lastError =
        "Pairing token missing or invalid. Enter it in Hub → Win 11.";
      break;
    }

    if (res.ok && !isPayloadFailure(res.data)) {
      const msg = extractApiMessage(
        res.data,
        `Launched ${resolved.label} via POST ${endpointUsed}.`
      );
      return {
        ok: true,
        label: `Opened ${resolved.label}`,
        appName: candidateName,
        endpoint: endpointUsed,
        message: msg,
        data: res.data ?? undefined,
      };
    }

    lastError = extractApiMessage(
      res.data,
      `Windows bridge returned HTTP ${res.status} for '${candidateName}'.`
    );

    const isUnknownAliasStatus =
      res.status === 400 ||
      res.status === 403 ||
      res.status === 404 ||
      res.status === 422;
    if (!isUnknownAliasStatus) {
      break;
    }
  }

  return {
    ok: false,
    label: `Couldn't open ${resolved.label}`,
    appName: resolved.apiAppNames[0],
    endpoint: "/open",
    bridgeOffline,
    needsPairing,
    message: lastError,
  };
}

export async function confirmPendingWindowsAction(
  pending: PendingWindowsConfirmation
): Promise<{ ok: boolean; message: string }> {
  const res = await fetchBridgeJson<{
    ok?: boolean;
    message?: string;
    detail?: string;
  }>(pending.endpoint, {
    method: "POST",
    body: { ...pending.payload, confirmed: true },
    timeoutMs: 6000,
  });

  if (res.status === 0) {
    return {
      ok: false,
      message: res.networkError || "Windows bridge is unreachable.",
    };
  }
  if (!res.ok || res.data?.ok === false) {
    return {
      ok: false,
      message:
        res.data?.detail ||
        res.data?.message ||
        `Windows command failed (HTTP ${res.status}).`,
    };
  }
  return {
    ok: true,
    message: res.data?.message || "Completed on Windows 11.",
  };
}

export async function executeWindowsBridgeDirect(
  path: string,
  body?: Record<string, unknown>
): Promise<{ ok: boolean; message: string; data?: Record<string, unknown> }> {
  const res = await fetchBridgeJson<Record<string, unknown>>(path, {
    method: body ? "POST" : "GET",
    body,
    timeoutMs: 12000,
  });

  if (res.status === 0) {
    return {
      ok: false,
      message: res.networkError || "Windows bridge is offline.",
    };
  }
  if (res.status === 401) {
    return {
      ok: false,
      message:
        "Pairing token missing or invalid. Enter the terminal token in Hub → Win 11.",
    };
  }
  if (!res.ok || isPayloadFailure(res.data)) {
    return {
      ok: false,
      message: extractApiMessage(res.data, `Request failed (HTTP ${res.status}).`),
      data: res.data ?? undefined,
    };
  }
  return {
    ok: true,
    message: extractApiMessage(res.data, "Executed on Windows 11."),
    data: res.data ?? undefined,
  };
}

export function isWindowsToolName(name: string): boolean {
  return name.startsWith("windows");
}

export async function executeWindowsToolAsync(
  name: string,
  args: Record<string, unknown>,
  callbacks: WindowsToolCallbacks
): Promise<Record<string, unknown>> {
  const emitFeedback = (
    ok: boolean,
    label: string,
    detail: string,
    meta?: { appName?: string; endpoint?: string }
  ) => {
    callbacks.onActionFeedback?.({
      label,
      detail,
      isError: !ok,
    });
    callbacks.onExecutionStatus?.({
      ok,
      label,
      detail,
      appName: meta?.appName,
      endpoint: meta?.endpoint,
      timestamp: Date.now(),
    });
  };

  if (name === "windowsOpenApp") {
    const rawApp = typeof args.appName === "string" ? args.appName.trim() : "";
    const out = await openAllowedWindowsApp(rawApp);

    if (out.bridgeOffline) {
      callbacks.onStatusChange?.("offline");
    } else if (out.needsPairing) {
      callbacks.onStatusChange?.("needs_pairing");
    } else if (out.ok) {
      callbacks.onStatusChange?.("connected");
    }

    emitFeedback(out.ok, out.label, out.message, {
      appName: out.appName,
      endpoint: out.endpoint,
    });

    if (out.ok) {
      return {
        success: true,
        app: out.label.replace(/^Opened\s+/, ""),
        app_name: out.appName,
        message: out.message,
        ...(out.data ?? {}),
      };
    }

    return {
      success: false,
      ...(out.bridgeOffline ? { bridgeOffline: true } : {}),
      ...(out.needsPairing ? { needsPairing: true } : {}),
      ...(out.blockedByAllowlist ? { blockedByAllowlist: true } : {}),
      error: out.message,
    };
  }

  const health = await checkWindowsBridgeHealth();
  callbacks.onStatusChange?.(health.status);

  if (health.status === "offline") {
    const error = `Windows desktop bridge is offline at ${getWindowsBridgeUrl()}. Start your local FastAPI server first.`;
    emitFeedback(false, "Windows bridge offline", error);
    return { success: false, bridgeOffline: true, error };
  }

  if (health.status === "needs_pairing") {
    const error =
      "Windows bridge needs pairing. Paste the Pairing Token from your Windows terminal into Hub → Win 11.";
    emitFeedback(false, "Pairing required", "Open Hub → Win 11 to enter token");
    return { success: false, needsPairing: true, error };
  }

  if (health.status === "not_windows") {
    const error = `The connected bridge is running on ${health.os ?? "a non-Windows OS"}, not Windows 11.`;
    emitFeedback(false, "Windows 11 required", error);
    return { success: false, error };
  }

  switch (name) {
    case "windowsListApps": {
      const q = typeof args.query === "string" ? args.query.trim() : "";
      const cat = typeof args.category === "string" ? args.category.trim() : "all";
      const data = await fetchDiscoveredApps(q, cat);
      if (!data) {
        const error = "Could not retrieve installed applications list.";
        emitFeedback(false, "App discovery failed", error, { endpoint: "/apps/discovered" });
        return { success: false, error };
      }
      emitFeedback(true, `Found ${data.count} installed apps`, q ? `Filter: ${q}` : "Catalog loaded", {
        endpoint: "/apps/discovered",
      });
      return {
        success: true,
        count: data.count,
        categories: data.categories,
        apps: data.apps.slice(0, 35).map((a) => ({
          name: a.name,
          category: a.category,
          running: a.running,
        })),
      };
    }

    case "windowsCloseApp": {
      const appName = typeof args.appName === "string" ? args.appName.trim() : "";
      const confirmed = args.confirmed === true;
      const force = args.force === true;

      const res = await fetchBridgeJson<Record<string, unknown>>("/apps/close", {
        method: "POST",
        body: { app_name: appName, confirmed, force },
      });

      if (res.status === 0 || !res.ok) {
        const error = extractApiMessage(res.data, res.networkError || "Failed to close app.");
        emitFeedback(false, `Close ${appName} blocked`, error, { appName, endpoint: "/apps/close" });
        return { success: false, error };
      }

      if (res.data?.requires_confirmation) {
        const msg = String(res.data.message || `Confirm closing ${appName}.`);
        callbacks.onRequestConfirmation?.({
          id: `win_confirm_${Date.now()}`,
          kind: "close_app",
          title: `Close ${res.data.app || appName}?`,
          detail: msg,
          endpoint: "/apps/close",
          payload: { app_name: appName, force },
          createdAt: Date.now(),
        });
        return { success: false, awaitingUserConfirmation: true, message: msg };
      }

      if (res.data?.not_running) {
        const msg = String(res.data.message || `${appName} is not running.`);
        emitFeedback(true, `${appName} not running`, msg, { appName, endpoint: "/apps/close" });
        return { success: false, notRunning: true, error: msg };
      }

      const message = String(res.data?.message || `Closed ${appName}.`);
      emitFeedback(true, `Closed ${appName}`, message, { appName, endpoint: "/apps/close" });
      return { success: true, ...res.data };
    }

    case "windowsMouseControl": {
      const action = typeof args.action === "string" ? args.action.trim() : "left_click";
      const x = typeof args.x === "number" ? Math.round(args.x) : undefined;
      const y = typeof args.y === "number" ? Math.round(args.y) : undefined;
      const scrollAmount =
        typeof args.scrollAmount === "number" ? Math.round(args.scrollAmount) : undefined;
      const out = await executeWindowsBridgeDirect("/desktop/mouse", {
        action,
        ...(x !== undefined ? { x } : {}),
        ...(y !== undefined ? { y } : {}),
        ...(scrollAmount !== undefined ? { scroll_amount: scrollAmount } : {}),
      });
      emitFeedback(out.ok, out.ok ? `Mouse: ${action}` : "Mouse action failed", out.message, {
        endpoint: "/desktop/mouse",
      });
      return out.ok ? { success: true, ...out.data } : { success: false, error: out.message };
    }

    case "windowsKeyboardControl": {
      const action = typeof args.action === "string" ? args.action.trim() : "type";
      const text = typeof args.text === "string" ? args.text : undefined;
      const keys = Array.isArray(args.keys)
        ? args.keys.filter((k): k is string => typeof k === "string")
        : undefined;
      const out = await executeWindowsBridgeDirect("/desktop/keyboard", {
        action,
        ...(text !== undefined ? { text } : {}),
        ...(keys !== undefined ? { keys } : {}),
      });
      emitFeedback(out.ok, out.ok ? `Keyboard: ${action}` : "Keyboard action failed", out.message, {
        endpoint: "/desktop/keyboard",
      });
      return out.ok ? { success: true, ...out.data } : { success: false, error: out.message };
    }

    case "windowsWindowManage": {
      const action = typeof args.action === "string" ? args.action.trim() : "list";
      if (action === "list") {
        const snap = await fetchVisibleWindows();
        if (!snap) {
          emitFeedback(false, "Window list failed", "Could not enumerate visible windows.");
          return { success: false, error: "Could not list windows." };
        }
        emitFeedback(true, `${snap.windows.length} open windows`, snap.active || "Desktop");
        return { success: true, active: snap.active, windows: snap.windows.slice(0, 20) };
      }

      const title = typeof args.title === "string" ? args.title.trim() : undefined;
      const confirmed = args.confirmed === true;
      const res = await fetchBridgeJson<Record<string, unknown>>("/windows/manage", {
        method: "POST",
        body: { action, title, confirmed },
      });
      if (res.status === 0 || !res.ok) {
        const err = extractApiMessage(res.data, res.networkError || "Window action failed.");
        emitFeedback(false, "Window action failed", err, { endpoint: "/windows/manage" });
        return { success: false, error: err };
      }
      if (res.data?.requires_confirmation) {
        const msg = String(res.data.message || `Confirm closing window '${title}'.`);
        callbacks.onRequestConfirmation?.({
          id: `win_confirm_${Date.now()}`,
          kind: "close_window",
          title: `Close window: ${res.data.title || title}?`,
          detail: msg,
          endpoint: "/windows/manage",
          payload: { action: "close", title },
          createdAt: Date.now(),
        });
        return { success: false, awaitingUserConfirmation: true, message: msg };
      }
      const message = String(res.data?.message || "Window updated.");
      emitFeedback(true, `Window ${action}`, message, { endpoint: "/windows/manage" });
      return { success: true, ...res.data };
    }

    case "windowsClipboard": {
      const action = typeof args.action === "string" ? args.action.trim() : "read";
      const text = typeof args.text === "string" ? args.text : "";
      if (action === "write") {
        const out = await executeWindowsBridgeDirect("/clipboard", { text });
        emitFeedback(out.ok, out.ok ? "Copied to Windows clipboard" : "Clipboard write failed", out.message, {
          endpoint: "/clipboard",
        });
        return out.ok ? { success: true, ...out.data } : { success: false, error: out.message };
      }
      const out = await executeWindowsBridgeDirect("/clipboard");
      emitFeedback(out.ok, out.ok ? "Read Windows clipboard" : "Clipboard read failed", out.message, {
        endpoint: "/clipboard",
      });
      return out.ok ? { success: true, ...out.data } : { success: false, error: out.message };
    }

    case "windowsScreenOcr": {
      const out = await executeWindowsBridgeDirect("/system/ocr", {});
      emitFeedback(out.ok, out.ok ? "Screen OCR extracted" : "Screen OCR failed", out.message, {
        endpoint: "/system/ocr",
      });
      return out.ok ? { success: true, ...out.data } : { success: false, error: out.message };
    }

    case "windowsBrowserNav": {
      const action = typeof args.action === "string" ? args.action.trim() : "next_tab";
      const out = await executeWindowsBridgeDirect("/browser/control", { action });
      emitFeedback(out.ok, out.ok ? `Browser: ${action}` : "Browser control failed", out.message, {
        endpoint: "/browser/control",
      });
      return out.ok ? { success: true, ...out.data } : { success: false, error: out.message };
    }

    case "windowsOpenFolder": {
      const target = typeof args.target === "string" ? args.target.trim() : "";
      const openInVsCode = args.openInVsCode === true;
      const out = await executeWindowsBridgeDirect("/files/open-folder", {
        target,
        open_in_vscode: openInVsCode,
      });
      emitFeedback(out.ok, out.ok ? `Opened ${target}` : "Folder open failed", out.message, {
        endpoint: "/files/open-folder",
      });
      return out.ok ? { success: true, ...out.data } : { success: false, error: out.message };
    }

    case "windowsOpenFile": {
      const filePath = typeof args.filePath === "string" ? args.filePath.trim() : "";
      const out = await executeWindowsBridgeDirect("/files/open-file", { file_path: filePath });
      emitFeedback(out.ok, out.ok ? "Opened file" : "File open failed", out.message, {
        endpoint: "/files/open-file",
      });
      return out.ok ? { success: true, ...out.data } : { success: false, error: out.message };
    }

    case "windowsSearchFiles": {
      const query = typeof args.query === "string" ? args.query.trim() : "";
      const location = typeof args.location === "string" ? args.location.trim() : undefined;
      const out = await executeWindowsBridgeDirect("/files/search", {
        query,
        ...(location ? { location } : {}),
        max_results: 25,
      });
      emitFeedback(out.ok, out.ok ? `File search: ${query}` : "File search failed", out.message, {
        endpoint: "/files/search",
      });
      return out.ok ? { success: true, ...out.data } : { success: false, error: out.message };
    }

    case "windowsCreateItem": {
      const itemType = args.itemType === "folder" ? "folder" : "file";
      const location = typeof args.location === "string" ? args.location.trim() : "Desktop";
      const itemName = typeof args.name === "string" ? args.name.trim() : "";
      const content = typeof args.content === "string" ? args.content : "";
      const confirmed = args.confirmed === true;

      const payload = { item_type: itemType, location, name: itemName, content, confirmed };
      const res = await fetchBridgeJson<Record<string, unknown>>("/files/create", {
        method: "POST",
        body: payload,
      });

      if (res.status === 0 || !res.ok) {
        const error = extractApiMessage(res.data, res.networkError || "Failed to create item.");
        emitFeedback(false, "Creation failed", error, { endpoint: "/files/create" });
        return { success: false, error };
      }

      if (res.data?.requires_confirmation) {
        const msg = String(res.data.message || `Confirm creating ${itemType} ${itemName}.`);
        callbacks.onRequestConfirmation?.({
          id: `win_confirm_${Date.now()}`,
          kind: "create_item",
          title: `Create ${itemType}: ${itemName}`,
          detail: String(res.data.path || msg),
          endpoint: "/files/create",
          payload: { item_type: itemType, location, name: itemName, content },
          createdAt: Date.now(),
        });
        return { success: false, awaitingUserConfirmation: true, message: msg };
      }

      const message = String(res.data?.message || `Created ${itemName}.`);
      emitFeedback(true, `Created ${itemName}`, message, { endpoint: "/files/create" });
      return { success: true, ...res.data };
    }

    case "windowsManageFile": {
      const action = typeof args.action === "string" ? args.action.trim() : "rename";
      const source = typeof args.source === "string" ? args.source.trim() : "";
      const destination = typeof args.destination === "string" ? args.destination.trim() : undefined;
      const confirmed = args.confirmed === true;

      const res = await fetchBridgeJson<Record<string, unknown>>("/files/manage", {
        method: "POST",
        body: { action, source, destination, confirmed },
      });

      if (res.status === 0 || !res.ok) {
        const err = extractApiMessage(res.data, res.networkError || "File operation failed.");
        emitFeedback(false, `File ${action} failed`, err, { endpoint: "/files/manage" });
        return { success: false, error: err };
      }
      if (res.data?.requires_confirmation) {
        const msg = String(res.data.message || `Confirm deleting ${source}.`);
        callbacks.onRequestConfirmation?.({
          id: `win_confirm_${Date.now()}`,
          kind: "delete_file",
          title: `Delete: ${source}?`,
          detail: String(res.data.path || msg),
          endpoint: "/files/manage",
          payload: { action, source, destination },
          createdAt: Date.now(),
        });
        return { success: false, awaitingUserConfirmation: true, message: msg };
      }
      const message = String(res.data?.message || `File ${action} complete.`);
      emitFeedback(true, `File ${action}`, message, { endpoint: "/files/manage" });
      return { success: true, ...res.data };
    }

    case "windowsTakeScreenshot": {
      const out = await executeWindowsBridgeDirect("/system/screenshot", {});
      emitFeedback(out.ok, out.ok ? "Screenshot saved" : "Screenshot failed", out.message, {
        endpoint: "/system/screenshot",
      });
      return out.ok ? { success: true, ...out.data } : { success: false, error: out.message };
    }

    case "windowsControlVolume": {
      const action = typeof args.action === "string" ? args.action.toLowerCase().trim() : "get";
      const level =
        typeof args.level === "number" && Number.isFinite(args.level)
          ? Math.max(0, Math.min(100, Math.round(args.level)))
          : undefined;
      const out = await executeWindowsBridgeDirect("/system/volume", {
        action,
        ...(level !== undefined ? { level } : {}),
      });
      emitFeedback(out.ok, out.ok ? "Windows Volume" : "Volume control failed", out.message, {
        endpoint: "/system/volume",
      });
      return out.ok ? { success: true, ...out.data } : { success: false, error: out.message };
    }

    case "windowsControlBrightness": {
      const action = typeof args.action === "string" ? args.action.toLowerCase().trim() : "get";
      const level =
        typeof args.level === "number" && Number.isFinite(args.level)
          ? Math.max(0, Math.min(100, Math.round(args.level)))
          : undefined;
      const out = await executeWindowsBridgeDirect("/system/brightness", {
        action,
        ...(level !== undefined ? { level } : {}),
      });
      emitFeedback(out.ok, out.ok ? "Screen Brightness" : "Brightness failed", out.message, {
        endpoint: "/system/brightness",
      });
      return out.ok ? { success: true, ...out.data } : { success: false, error: out.message };
    }

    case "windowsSystemPower": {
      const action = typeof args.action === "string" ? args.action.toLowerCase().trim() : "lock";
      const confirmed = args.confirmed === true;
      const res = await fetchBridgeJson<Record<string, unknown>>("/system/power", {
        method: "POST",
        body: { action, confirmed },
      });
      if (res.status === 0 || !res.ok) {
        const err = extractApiMessage(res.data, res.networkError || "Power command failed.");
        emitFeedback(false, `Power ${action} failed`, err, { endpoint: "/system/power" });
        return { success: false, error: err };
      }
      if (res.data?.requires_confirmation) {
        const msg = String(res.data.message || `Confirm Windows ${action}?`);
        callbacks.onRequestConfirmation?.({
          id: `win_confirm_${Date.now()}`,
          kind: "system_power",
          title: `Confirm Windows ${action.toUpperCase()}?`,
          detail: msg,
          endpoint: "/system/power",
          payload: { action },
          createdAt: Date.now(),
        });
        return { success: false, awaitingUserConfirmation: true, message: msg };
      }
      const message = String(res.data?.message || `Executed ${action}.`);
      emitFeedback(true, `Windows ${action}`, message, { endpoint: "/system/power" });
      return { success: true, ...res.data };
    }

    case "windowsSystemInfo": {
      const info = await fetchWindowsSystemInfo();
      if (!info) {
        const error = "Could not fetch Windows system info.";
        emitFeedback(false, "System info failed", error, { endpoint: "/system/info" });
        return { success: false, error };
      }
      callbacks.onSystemInfo?.(info);
      emitFeedback(
        true,
        `${info.os} · CPU ${info.cpu_percent}%`,
        `RAM ${info.ram_used_gb}/${info.ram_total_gb} GB · Disk Free ${info.disk_free_gb} GB`,
        { endpoint: "/system/info" }
      );
      return { success: true, ...info };
    }

    case "windowsOpenUtility": {
      const utility = typeof args.utility === "string" ? args.utility.trim() : "settings";
      const out = await executeWindowsBridgeDirect("/system/utility", { utility });
      emitFeedback(out.ok, out.ok ? `Opened ${utility}` : "Utility launch failed", out.message, {
        endpoint: "/system/utility",
      });
      return out.ok ? { success: true, ...out.data } : { success: false, error: out.message };
    }

    case "windowsOpenDevProject": {
      const target = typeof args.target === "string" ? args.target.trim() : "";
      const ide = typeof args.ide === "string" ? args.ide.trim() : "vscode";
      const out = await executeWindowsBridgeDirect("/dev/project", { target, ide });
      emitFeedback(out.ok, out.ok ? `Opened ${target}` : "Project open failed", out.message, {
        endpoint: "/dev/project",
      });
      return out.ok ? { success: true, ...out.data } : { success: false, error: out.message };
    }

    case "windowsRunDevCommand": {
      const commandKey =
        typeof args.commandKey === "string" ? args.commandKey.trim() : "git_status";
      const target = typeof args.target === "string" ? args.target.trim() : undefined;
      const out = await executeWindowsBridgeDirect("/dev/command", {
        command_key: commandKey,
        ...(target ? { target } : {}),
      });
      emitFeedback(out.ok, out.ok ? `Dev: ${commandKey}` : `Dev failed: ${commandKey}`, out.message, {
        endpoint: "/dev/command",
      });
      return out.ok ? { success: true, ...out.data } : { success: false, error: out.message, ...out.data };
    }

    default:
      return { success: false, error: `Unknown Windows tool: ${name}` };
  }
}
