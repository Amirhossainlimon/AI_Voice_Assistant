import ctypes
import json
import os
import platform
import re
import secrets
import shutil
import socket
import string
import subprocess
import sys
import time
from collections import deque
from ctypes import wintypes
from datetime import datetime
from pathlib import Path
from typing import Any, Deque, Dict, List, Literal, Optional

import psutil
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from PIL import ImageGrab
from pydantic import BaseModel, Field
import uvicorn

from wake_word import WakeWordManager

IS_WINDOWS = platform.system() == "Windows"

BASE_DIR = Path(__file__).resolve().parent
CONFIG_PATH = BASE_DIR / "config.json"
EXAMPLE_CONFIG_PATH = BASE_DIR / "config.example.json"
TOKEN_PATH = BASE_DIR / ".bridge_token"

# Audit log deque (most recent 120 actions)
ACTION_LOGS: Deque[Dict[str, Any]] = deque(maxlen=120)

# Discovered installed apps cache
DISCOVERED_APPS: List[Dict[str, Any]] = []
DISCOVERED_APPS_AT: float = 0.0

WAKE_MANAGER = WakeWordManager(BASE_DIR)

# Never allow terminating critical Windows OS / security / shell processes
PROTECTED_PROCESSES = {
    "system",
    "system idle process",
    "registry",
    "smss.exe",
    "csrss.exe",
    "wininit.exe",
    "services.exe",
    "lsass.exe",
    "lsm.exe",
    "svchost.exe",
    "fontdrvhost.exe",
    "winlogon.exe",
    "dwm.exe",
    "explorer.exe",
    "taskmgr.exe",
    "sihost.exe",
    "ctfmon.exe",
    "runtimebroker.exe",
    "securityhealthservice.exe",
    "msmpeng.exe",
    "nissrv.exe",
    "searchindexer.exe",
    "spoolsv.exe",
    "audiodg.exe",
    "python.exe",
    "pythonw.exe",
    "uvicorn.exe",
}

BLOCKED_FILE_EXTENSIONS = {
    ".exe",
    ".bat",
    ".cmd",
    ".ps1",
    ".vbs",
    ".vbe",
    ".js",
    ".jse",
    ".msi",
    ".msp",
    ".scr",
    ".com",
    ".reg",
    ".dll",
    ".sys",
}

ALLOWED_TEXT_CREATE_EXTENSIONS = {".txt", ".md", ".json", ".csv", ".log"}

BUILTIN_APPS: Dict[str, Dict[str, Any]] = {
    "vscode": {
        "label": "Visual Studio Code",
        "category": "Development",
        "candidates": [
            r"%LOCALAPPDATA%\Programs\Microsoft VS Code\Code.exe",
            r"%PROGRAMFILES%\Microsoft VS Code\Code.exe",
            "code",
        ],
        "process_names": ["Code.exe"],
    },
    "android_studio": {
        "label": "Android Studio",
        "category": "Development",
        "candidates": [
            r"%PROGRAMFILES%\Android\Android Studio\bin\studio64.exe",
            r"%LOCALAPPDATA%\Programs\Android Studio\bin\studio64.exe",
            "studio64.exe",
        ],
        "process_names": ["studio64.exe"],
    },
    "chrome": {
        "label": "Google Chrome",
        "category": "Browsers",
        "candidates": [
            r"%PROGRAMFILES%\Google\Chrome\Application\chrome.exe",
            r"%PROGRAMFILES(X86)%\Google\Chrome\Application\chrome.exe",
            r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe",
            "chrome.exe",
        ],
        "process_names": ["chrome.exe"],
    },
    "edge": {
        "label": "Microsoft Edge",
        "category": "Browsers",
        "candidates": [
            r"%PROGRAMFILES(X86)%\Microsoft\Edge\Application\msedge.exe",
            r"%PROGRAMFILES%\Microsoft\Edge\Application\msedge.exe",
            "msedge.exe",
        ],
        "process_names": ["msedge.exe"],
    },
    "notepad": {
        "label": "Notepad",
        "category": "Productivity",
        "candidates": ["notepad.exe"],
        "process_names": ["notepad.exe", "Notepad.exe"],
    },
    "calculator": {
        "label": "Calculator",
        "category": "Utilities",
        "candidates": ["calc.exe"],
        "process_names": ["CalculatorApp.exe", "Calculator.exe", "calc.exe"],
    },
    "explorer": {
        "label": "File Explorer",
        "category": "System",
        "candidates": ["explorer.exe"],
        "process_names": [],
    },
    "taskmgr": {
        "label": "Task Manager",
        "category": "System",
        "candidates": ["taskmgr.exe"],
        "process_names": [],
    },
}

APP_ALIASES: Dict[str, str] = {
    "vs code": "vscode",
    "visual studio code": "vscode",
    "code": "vscode",
    "android studio": "android_studio",
    "androidstudio": "android_studio",
    "google chrome": "chrome",
    "chrome": "chrome",
    "microsoft edge": "edge",
    "edge": "edge",
    "msedge": "edge",
    "notepad": "notepad",
    "note pad": "notepad",
    "calculator": "calculator",
    "calc": "calculator",
    "file explorer": "explorer",
    "file_explorer": "explorer",
    "explorer": "explorer",
    "task manager": "taskmgr",
    "task_manager": "taskmgr",
    "taskmgr": "taskmgr",
}

UTILITY_ALLOWLIST: Dict[str, Dict[str, Any]] = {
    "settings": {"label": "Windows Settings", "uri": "ms-settings:"},
    "display": {"label": "Display Settings", "uri": "ms-settings:display"},
    "sound": {"label": "Sound Settings", "uri": "ms-settings:sound"},
    "wifi": {"label": "Wi-Fi Settings", "uri": "ms-settings:network-wifi"},
    "bluetooth": {"label": "Bluetooth Settings", "uri": "ms-settings:bluetooth"},
    "windows_update": {"label": "Windows Update", "uri": "ms-settings:windowsupdate"},
    "control_panel": {"label": "Control Panel", "exe": "control.exe"},
    "snipping_tool": {"label": "Snipping Tool", "exe": "snippingtool.exe"},
    "terminal": {"label": "Windows Terminal", "exe": "wt.exe"},
    "device_manager": {
        "label": "Device Manager",
        "exe": "mmc.exe",
        "args": ["devmgmt.msc"],
    },
}

# Strict virtual-key map for allowlisted keyboard automation
VK_MAP: Dict[str, int] = {
    "ctrl": 0x11,
    "control": 0x11,
    "alt": 0x12,
    "shift": 0x10,
    "win": 0x5B,
    "enter": 0x0D,
    "return": 0x0D,
    "tab": 0x09,
    "esc": 0x1B,
    "escape": 0x1B,
    "space": 0x20,
    "backspace": 0x08,
    "delete": 0x2E,
    "home": 0x24,
    "end": 0x23,
    "pageup": 0x21,
    "pagedown": 0x22,
    "up": 0x26,
    "down": 0x28,
    "left": 0x25,
    "right": 0x27,
    "f1": 0x70,
    "f2": 0x71,
    "f3": 0x72,
    "f4": 0x73,
    "f5": 0x74,
    "f6": 0x75,
    "f7": 0x76,
    "f8": 0x77,
    "f9": 0x78,
    "f10": 0x79,
    "f11": 0x7A,
    "f12": 0x7B,
}
for _ch in string.ascii_lowercase + string.digits:
    VK_MAP[_ch] = ord(_ch.upper())

# Fixed allowlisted development commands (no arbitrary shell execution)
ALLOWED_DEV_COMMANDS: Dict[str, Dict[str, Any]] = {
    "git_status": {"label": "Git Status", "argv": ["git", "status", "-sb"], "needs_project": True},
    "git_branch": {"label": "Git Branches", "argv": ["git", "branch", "-a"], "needs_project": True},
    "git_log": {"label": "Git Recent Log", "argv": ["git", "log", "-n", "6", "--oneline"], "needs_project": True},
    "flutter_doctor": {"label": "Flutter Doctor", "argv": ["flutter", "doctor"], "needs_project": False},
    "flutter_analyze": {"label": "Flutter Analyze", "argv": ["flutter", "analyze"], "needs_project": True},
    "python_version": {"label": "Python Version", "argv": ["python", "--version"], "needs_project": False},
    "node_version": {"label": "Node.js Version", "argv": ["node", "--version"], "needs_project": False},
    "npm_test": {"label": "NPM Test", "argv": ["npm", "test", "--", "--watchAll=false"], "needs_project": True},
    "pytest": {"label": "Pytest", "argv": ["pytest", "-q"], "needs_project": True},
    "php_artisan_about": {"label": "Laravel Artisan About", "argv": ["php", "artisan", "about"], "needs_project": True},
    "adb_devices": {"label": "ADB Connected Devices", "argv": ["adb", "devices"], "needs_project": False},
}


def log_action(
    action: str,
    target: str,
    status: Literal["ok", "blocked", "error", "confirm_required"],
    detail: str,
) -> None:
    ACTION_LOGS.appendleft(
        {
            "id": f"log_{int(time.time() * 1000)}_{len(ACTION_LOGS)}",
            "timestamp": datetime.now().isoformat(timespec="seconds"),
            "action": action,
            "target": target,
            "status": status,
            "detail": detail[:240],
        }
    )


def load_or_create_token() -> str:
    env_token = os.environ.get("ZOYA_BRIDGE_TOKEN", "").strip()
    if env_token:
        return env_token
    if TOKEN_PATH.exists():
        stored = TOKEN_PATH.read_text(encoding="utf-8").strip()
        if stored:
            return stored
    generated = secrets.token_hex(6).upper()
    TOKEN_PATH.write_text(generated, encoding="utf-8")
    return generated


def ensure_config() -> Dict[str, Any]:
    if not CONFIG_PATH.exists() and EXAMPLE_CONFIG_PATH.exists():
        shutil.copyfile(EXAMPLE_CONFIG_PATH, CONFIG_PATH)
    if CONFIG_PATH.exists():
        try:
            return json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {"projects": {}, "custom_apps": {}, "allowed_base_dirs": []}


BRIDGE_TOKEN = load_or_create_token()


def expand_win_path(raw: str) -> Path:
    expanded = os.path.expandvars(os.path.expanduser(raw.strip()))
    return Path(expanded).resolve()


def get_allowed_roots(cfg: Dict[str, Any]) -> List[Path]:
    home = Path.home().resolve()
    defaults = [
        home / "Desktop",
        home / "Documents",
        home / "Downloads",
        home / "Pictures",
        home / "Videos",
        home / "Music",
        home / "Projects",
    ]
    roots: List[Path] = [item.resolve() for item in defaults]
    for raw in cfg.get("allowed_base_dirs", []):
        if isinstance(raw, str) and raw.strip():
            roots.append(expand_win_path(raw))
    for raw in cfg.get("projects", {}).values():
        if isinstance(raw, str) and raw.strip():
            roots.append(expand_win_path(raw))
    unique: List[Path] = []
    seen = set()
    for r in roots:
        key = str(r).lower()
        if key not in seen:
            seen.add(key)
            unique.append(r)
    return unique


def is_path_within_roots(candidate: Path, roots: List[Path]) -> bool:
    cand_resolved = candidate.resolve()
    for root in roots:
        try:
            root_resolved = root.resolve()
            if os.path.commonpath([str(cand_resolved), str(root_resolved)]) == str(root_resolved):
                return True
        except ValueError:
            continue
    return False


def get_known_folder_map(cfg: Dict[str, Any]) -> Dict[str, Path]:
    home = Path.home().resolve()
    folders: Dict[str, Path] = {
        "downloads": home / "Downloads",
        "download": home / "Downloads",
        "desktop": home / "Desktop",
        "documents": home / "Documents",
        "docs": home / "Documents",
        "pictures": home / "Pictures",
        "screenshots": home / "Pictures" / "Zoya Screenshots",
        "videos": home / "Videos",
        "music": home / "Music",
        "projects": home / "Projects",
        "home": home,
    }
    for key, raw_path in cfg.get("projects", {}).items():
        if isinstance(key, str) and isinstance(raw_path, str) and raw_path.strip():
            folders[key.strip().lower()] = expand_win_path(raw_path)
    return folders


def find_executable(candidates: List[str]) -> Optional[str]:
    for raw in candidates:
        expanded = os.path.expandvars(os.path.expanduser(raw))
        if os.path.isabs(expanded):
            if os.path.exists(expanded):
                return expanded
        else:
            found = shutil.which(expanded)
            if found:
                return found
    return None


def infer_app_category(name: str, exe_path: str) -> str:
    text = f"{name} {exe_path}".lower()
    if any(k in text for k in ("code", "studio", "android", "git", "python", "node", "docker", "postman", "terminal", "pycharm", "intellij", "flutter", "sdk", "powershell")):
        return "Development"
    if any(k in text for k in ("chrome", "edge", "firefox", "brave", "opera", "browser")):
        return "Browsers"
    if any(k in text for k in ("discord", "slack", "teams", "zoom", "whatsapp", "telegram")):
        return "Communication"
    if any(k in text for k in ("spotify", "vlc", "media", "obs", "music", "video")):
        return "Media"
    if any(k in text for k in ("notepad", "word", "excel", "powerpoint", "notion", "obsidian", "office")):
        return "Productivity"
    if any(k in text for k in ("explorer", "taskmgr", "settings", "control", "mmc", "regedit")):
        return "System"
    return "Utilities"


def _extract_lnk_target(lnk_path: Path) -> Optional[str]:
    """Safely extracts target .exe paths from a Windows .lnk shortcut binary without executing anything."""
    try:
        raw = lnk_path.read_bytes()
        # Look for ASCII or UTF-16LE absolute drive paths ending in .exe
        ascii_matches = re.findall(rb"[A-Za-z]:\\[^\x00\r\n\"*?<>|]{3,220}\.exe", raw, flags=re.IGNORECASE)
        for m in ascii_matches:
            cand = m.decode("latin-1", errors="ignore")
            if os.path.exists(cand):
                return cand
        utf16_matches = re.findall(
            rb"(?:[A-Za-z]\x00:\x00\\\x00(?:[^\x00]\x00){3,200}\.\x00[eE]\x00[xX]\x00[eE]\x00)",
            raw,
        )
        for m in utf16_matches:
            cand = m.decode("utf-16-le", errors="ignore")
            if os.path.exists(cand):
                return cand
    except Exception:
        pass
    return None


def _clean_exe_from_display_icon(raw_val: str) -> Optional[str]:
    if not raw_val:
        return None
    cleaned = raw_val.strip().strip('"').split(",")[0].strip().strip('"')
    expanded = os.path.expandvars(cleaned)
    if expanded.lower().endswith(".exe") and os.path.exists(expanded):
        return expanded
    return None


def discover_installed_apps(force_refresh: bool = False) -> List[Dict[str, Any]]:
    global DISCOVERED_APPS, DISCOVERED_APPS_AT
    now = time.time()
    if not force_refresh and DISCOVERED_APPS and (now - DISCOVERED_APPS_AT) < 120:
        return DISCOVERED_APPS

    cfg = ensure_config()
    found_map: Dict[str, Dict[str, Any]] = {}

    def register(
        app_id: str,
        name: str,
        executable: str,
        category: str,
        source: str,
        process_names: Optional[List[str]] = None,
        args: Optional[List[str]] = None,
    ) -> None:
        key = app_id.strip().lower()
        if not key or not executable:
            return
        if key in found_map:
            return
        proc_list = process_names or [Path(executable).name]
        found_map[key] = {
            "key": key,
            "name": name.strip(),
            "executable": executable,
            "category": category,
            "source": source,
            "process_names": proc_list,
            "args": args or [],
        }

    # 1. Built-in allowlist apps
    for key, entry in BUILTIN_APPS.items():
        exe = find_executable(entry["candidates"]) or entry["candidates"][-1]
        register(
            key,
            entry["label"],
            exe,
            entry.get("category", "Utilities"),
            "builtin",
            entry.get("process_names", []),
        )

    # 2. User config custom apps
    for key, entry in cfg.get("custom_apps", {}).items():
        if not isinstance(entry, dict):
            continue
        raw_exe = str(entry.get("executable", "")).strip()
        if not raw_exe:
            continue
        exe = find_executable([raw_exe]) or os.path.expandvars(raw_exe)
        label = str(entry.get("label", key)).strip()
        register(
            key,
            label,
            exe,
            infer_app_category(label, exe),
            "config",
            list(entry.get("process_names", [])),
            list(entry.get("args", [])),
        )

    # 3. Dynamic Windows Start Menu (.lnk) + Registry discovery
    if IS_WINDOWS:
        start_dirs = [
            Path(os.path.expandvars(r"%PROGRAMDATA%\Microsoft\Windows\Start Menu\Programs")),
            Path(os.path.expandvars(r"%APPDATA%\Microsoft\Windows\Start Menu\Programs")),
        ]
        for sdir in start_dirs:
            if not sdir.exists():
                continue
            try:
                for lnk in sdir.rglob("*.lnk"):
                    stem = lnk.stem.strip()
                    lower_stem = stem.lower()
                    if any(skip in lower_stem for skip in ("uninstall", "readme", "help", "license", "documentation")):
                        continue
                    target = _extract_lnk_target(lnk)
                    if not target:
                        continue
                    slug = re.sub(r"[^a-z0-9]+", "_", lower_stem).strip("_")
                    if slug:
                        register(
                            slug,
                            stem,
                            target,
                            infer_app_category(stem, target),
                            "start_menu",
                        )
            except Exception:
                continue

        # Windows Registry Uninstall & App Paths
        try:
            import winreg  # type: ignore

            reg_hives = [
                (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
                (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
                (winreg.HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
            ]
            for hive, subkey in reg_hives:
                try:
                    with winreg.OpenKey(hive, subkey) as root_k:
                        count = winreg.QueryInfoKey(root_k)[0]
                        for i in range(count):
                            try:
                                name_i = winreg.EnumKey(root_k, i)
                                with winreg.OpenKey(root_k, name_i) as app_k:
                                    disp_name, _ = winreg.QueryValueEx(app_k, "DisplayName")
                                    if not isinstance(disp_name, str) or not disp_name.strip():
                                        continue
                                    if "update" in disp_name.lower() or "redistributable" in disp_name.lower():
                                        continue
                                    exe_cand = None
                                    try:
                                        icon_val, _ = winreg.QueryValueEx(app_k, "DisplayIcon")
                                        if isinstance(icon_val, str):
                                            exe_cand = _clean_exe_from_display_icon(icon_val)
                                    except OSError:
                                        pass
                                    if not exe_cand:
                                        continue
                                    slug = re.sub(r"[^a-z0-9]+", "_", disp_name.strip().lower()).strip("_")
                                    if slug:
                                        register(
                                            slug,
                                            disp_name.strip(),
                                            exe_cand,
                                            infer_app_category(disp_name, exe_cand),
                                            "registry",
                                        )
                            except OSError:
                                continue
                except OSError:
                    continue

            # App Paths
            app_paths_key = r"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths"
            for hive in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
                try:
                    with winreg.OpenKey(hive, app_paths_key) as root_k:
                        count = winreg.QueryInfoKey(root_k)[0]
                        for i in range(count):
                            try:
                                sub = winreg.EnumKey(root_k, i)
                                with winreg.OpenKey(root_k, sub) as k2:
                                    val, _ = winreg.QueryValueEx(k2, "")
                                    if isinstance(val, str):
                                        exe = _clean_exe_from_display_icon(val)
                                        if exe:
                                            clean_title = Path(sub).stem.replace("_", " ").title()
                                            slug = re.sub(r"[^a-z0-9]+", "_", Path(sub).stem.lower()).strip("_")
                                            register(
                                                slug,
                                                clean_title,
                                                exe,
                                                infer_app_category(clean_title, exe),
                                                "app_paths",
                                            )
                            except OSError:
                                continue
                except OSError:
                    continue
        except Exception:
            pass

    result = sorted(found_map.values(), key=lambda x: x["name"].lower())
    DISCOVERED_APPS = result
    DISCOVERED_APPS_AT = now
    return result


def resolve_app_entry(app_name: str, cfg: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    norm = app_name.strip().lower()
    if not norm:
        return None
    canonical = APP_ALIASES.get(norm, norm)
    if canonical in BUILTIN_APPS:
        return {"key": canonical, **BUILTIN_APPS[canonical]}

    custom_apps = cfg.get("custom_apps", {})
    for key, entry in custom_apps.items():
        if not isinstance(entry, dict):
            continue
        label = str(entry.get("label", key)).strip().lower()
        if norm == str(key).strip().lower() or norm == label:
            exe = str(entry.get("executable", "")).strip()
            if exe:
                return {
                    "key": key,
                    "label": entry.get("label", key),
                    "candidates": [exe],
                    "args": list(entry.get("args", [])),
                    "process_names": list(entry.get("process_names", [])),
                }

    # Search dynamic discovered catalog (exact match first, then substring)
    discovered = discover_installed_apps()
    norm_slug = re.sub(r"[^a-z0-9]+", "_", norm).strip("_")
    for app_item in discovered:
        if app_item["key"] == norm_slug or app_item["name"].lower() == norm:
            return {
                "key": app_item["key"],
                "label": app_item["name"],
                "candidates": [app_item["executable"]],
                "args": app_item.get("args", []),
                "process_names": app_item.get("process_names", []),
            }
    for app_item in discovered:
        if norm in app_item["name"].lower() or norm_slug in app_item["key"]:
            return {
                "key": app_item["key"],
                "label": app_item["name"],
                "candidates": [app_item["executable"]],
                "args": app_item.get("args", []),
                "process_names": app_item.get("process_names", []),
            }
    return None


def require_windows():
    if not IS_WINDOWS:
        raise HTTPException(
            status_code=501,
            detail=f"Windows 11 required. This bridge is running on {platform.system()}.",
        )


def verify_token(x_zoya_token: Optional[str] = Header(default=None)):
    if not x_zoya_token or not secrets.compare_digest(x_zoya_token.strip(), BRIDGE_TOKEN):
        raise HTTPException(
            status_code=401,
            detail="Invalid or missing Zoya pairing token. Check the token shown in the Windows bridge terminal.",
        )


# ---------------------------------------------------------------------------
# Win32 Desktop Automation Helpers (ctypes, zero extra binary deps)
# ---------------------------------------------------------------------------
def _enum_visible_windows() -> List[Dict[str, Any]]:
    if not IS_WINDOWS:
        return []
    user32 = ctypes.windll.user32  # type: ignore[attr-defined]
    windows: List[Dict[str, Any]] = []

    EnumWindowsProc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    def callback(hwnd, _lparam):
        if not user32.IsWindowVisible(hwnd):
            return True
        length = user32.GetWindowTextLengthW(hwnd)
        if length <= 0:
            return True
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        title = buf.value.strip()
        if not title or title in {"Program Manager", "Windows Input Experience"}:
            return True
        pid = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        proc_name = ""
        try:
            proc_name = psutil.Process(pid.value).name()
        except Exception:
            pass
        windows.append(
            {
                "hwnd": int(hwnd),
                "title": title,
                "pid": int(pid.value),
                "process": proc_name,
            }
        )
        return True

    user32.EnumWindows(EnumWindowsProc(callback), 0)
    return windows


def _get_active_window_title() -> Optional[str]:
    if not IS_WINDOWS:
        return None
    try:
        user32 = ctypes.windll.user32  # type: ignore[attr-defined]
        hwnd = user32.GetForegroundWindow()
        if not hwnd:
            return None
        length = user32.GetWindowTextLengthW(hwnd)
        if length <= 0:
            return None
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        return buf.value.strip() or None
    except Exception:
        return None


def _send_hotkey_win32(vk_codes: List[int]) -> None:
    user32 = ctypes.windll.user32  # type: ignore[attr-defined]
    KEYEVENTF_KEYUP = 0x0002
    for vk in vk_codes:
        user32.keybd_event(vk, 0, 0, 0)
        time.sleep(0.015)
    for vk in reversed(vk_codes):
        user32.keybd_event(vk, 0, KEYEVENTF_KEYUP, 0)
        time.sleep(0.015)


def _send_unicode_text_win32(text: str) -> None:
    user32 = ctypes.windll.user32  # type: ignore[attr-defined]
    INPUT_KEYBOARD = 1
    KEYEVENTF_UNICODE = 0x0004
    KEYEVENTF_KEYUP = 0x0002

    class KEYBDINPUT(ctypes.Structure):
        _fields_ = [
            ("wVk", wintypes.WORD),
            ("wScan", wintypes.WORD),
            ("dwFlags", wintypes.DWORD),
            ("time", wintypes.DWORD),
            ("dwExtraInfo", ctypes.c_size_t),
        ]

    class _INPUT_UNION(ctypes.Union):
        _fields_ = [("ki", KEYBDINPUT)]

    class INPUT(ctypes.Structure):
        _fields_ = [("type", wintypes.DWORD), ("union", _INPUT_UNION)]

    for ch in text:
        code = ord(ch)
        down = INPUT(
            type=INPUT_KEYBOARD,
            union=_INPUT_UNION(
                ki=KEYBDINPUT(wVk=0, wScan=code, dwFlags=KEYEVENTF_UNICODE, time=0, dwExtraInfo=0)
            ),
        )
        up = INPUT(
            type=INPUT_KEYBOARD,
            union=_INPUT_UNION(
                ki=KEYBDINPUT(
                    wVk=0,
                    wScan=code,
                    dwFlags=KEYEVENTF_UNICODE | KEYEVENTF_KEYUP,
                    time=0,
                    dwExtraInfo=0,
                )
            ),
        )
        user32.SendInput(1, ctypes.byref(down), ctypes.sizeof(INPUT))
        user32.SendInput(1, ctypes.byref(up), ctypes.sizeof(INPUT))
        time.sleep(0.004)


# ---------------------------------------------------------------------------
# FastAPI App & Middleware
# ---------------------------------------------------------------------------
app = FastAPI(title="Zoya Windows 11 Desktop Bridge", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


@app.middleware("http")
async def private_network_access_headers(request: Request, call_next):
    if request.method == "OPTIONS":
        response = Response(status_code=204)
        response.headers["Access-Control-Allow-Origin"] = request.headers.get("origin") or "*"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
        response.headers["Access-Control-Allow-Headers"] = (
            request.headers.get("access-control-request-headers")
            or "Content-Type, X-Zoya-Token"
        )
        response.headers["Access-Control-Allow-Private-Network"] = "true"
        response.headers["Access-Control-Max-Age"] = "600"
        return response

    response = await call_next(request)
    if "access-control-allow-origin" not in response.headers:
        response.headers["Access-Control-Allow-Origin"] = request.headers.get("origin") or "*"
    response.headers["Access-Control-Allow-Private-Network"] = "true"
    return response


# ---------------------------------------------------------------------------
# Request Models
# ---------------------------------------------------------------------------
class OpenAppRequest(BaseModel):
    app_name: str = Field(..., min_length=1, max_length=120)


class CloseAppRequest(BaseModel):
    app_name: str = Field(..., min_length=1, max_length=120)
    confirmed: bool = False
    force: bool = False


class OpenFolderRequest(BaseModel):
    target: str = Field(..., min_length=1, max_length=260)
    open_in_vscode: bool = False


class OpenFileRequest(BaseModel):
    file_path: str = Field(..., min_length=1, max_length=320)


class CreateItemRequest(BaseModel):
    item_type: Literal["folder", "file"]
    location: str = Field(..., min_length=1, max_length=180)
    name: str = Field(..., min_length=1, max_length=120)
    content: Optional[str] = Field(default="", max_length=50000)
    confirmed: bool = False


class FileSearchRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=120)
    location: Optional[str] = Field(default=None, max_length=180)
    max_results: int = Field(default=25, ge=1, le=50)


class FileManageRequest(BaseModel):
    action: Literal["rename", "copy", "move", "delete"]
    source: str = Field(..., min_length=1, max_length=320)
    destination: Optional[str] = Field(default=None, max_length=320)
    confirmed: bool = False


class VolumeRequest(BaseModel):
    action: Literal["get", "set", "up", "down", "mute", "unmute"]
    level: Optional[int] = Field(default=None, ge=0, le=100)


class BrightnessRequest(BaseModel):
    action: Literal["get", "set", "up", "down"]
    level: Optional[int] = Field(default=None, ge=0, le=100)


class PowerRequest(BaseModel):
    action: Literal["lock", "sleep", "restart", "shutdown"]
    confirmed: bool = False


class UtilityRequest(BaseModel):
    utility: str = Field(..., min_length=1, max_length=60)


class MouseRequest(BaseModel):
    action: Literal["move", "left_click", "right_click", "double_click", "scroll"]
    x: Optional[int] = Field(default=None, ge=0, le=15360)
    y: Optional[int] = Field(default=None, ge=0, le=8640)
    scroll_amount: Optional[int] = Field(default=None, ge=-2400, le=2400)


class KeyboardRequest(BaseModel):
    action: Literal["type", "hotkey", "press"]
    text: Optional[str] = Field(default=None, max_length=600)
    keys: Optional[List[str]] = Field(default=None, max_length=4)


class WindowManageRequest(BaseModel):
    action: Literal["focus", "minimize", "maximize", "restore", "close"]
    hwnd: Optional[int] = None
    title: Optional[str] = Field(default=None, max_length=160)
    confirmed: bool = False


class ClipboardWriteRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=20000)


class BrowserControlRequest(BaseModel):
    action: Literal[
        "new_tab",
        "close_tab",
        "next_tab",
        "prev_tab",
        "reopen_tab",
        "back",
        "forward",
        "refresh",
        "address_bar",
    ]


class WakeWordControlRequest(BaseModel):
    action: Literal[
        "start",
        "stop",
        "mic_allow",
        "mic_deny",
        "enable_autostart",
        "disable_autostart",
        "test_trigger",
    ]
    sensitivity: Optional[float] = Field(default=None, ge=0.1, le=0.95)


class DevProjectRequest(BaseModel):
    target: str = Field(..., min_length=1, max_length=260)
    ide: Literal["vscode", "android_studio", "explorer", "terminal"] = "vscode"


class DevCommandRequest(BaseModel):
    command_key: Literal[
        "git_status",
        "git_branch",
        "git_log",
        "flutter_doctor",
        "flutter_analyze",
        "python_version",
        "node_version",
        "npm_test",
        "pytest",
        "php_artisan_about",
        "adb_devices",
    ]
    target: Optional[str] = Field(default=None, max_length=260)


# ---------------------------------------------------------------------------
# Health & Discovery Endpoints
# ---------------------------------------------------------------------------
@app.get("/health")
def health(x_zoya_token: Optional[str] = Header(default=None)):
    paired = bool(
        x_zoya_token and secrets.compare_digest(x_zoya_token.strip(), BRIDGE_TOKEN)
    )
    return {
        "ok": True,
        "service": "zoya-windows-bridge",
        "version": "2.0.0",
        "os": platform.system(),
        "os_release": platform.release(),
        "is_windows": IS_WINDOWS,
        "requires_token": True,
        "paired": paired,
    }


@app.get("/catalog", dependencies=[Depends(verify_token)])
def get_catalog():
    cfg = ensure_config()
    projects = {
        k: str(expand_win_path(v))
        for k, v in cfg.get("projects", {}).items()
        if isinstance(k, str) and isinstance(v, str)
    }
    discovered = discover_installed_apps()
    apps = [{"key": a["key"], "label": a["name"], "category": a["category"]} for a in discovered]
    return {
        "ok": True,
        "apps": apps[:80],
        "total_discovered": len(discovered),
        "projects": projects,
        "utilities": list(UTILITY_ALLOWLIST.keys()),
    }


@app.get("/apps/discovered", dependencies=[Depends(verify_token)])
def list_discovered_apps(
    q: Optional[str] = Query(default=None, max_length=80),
    category: Optional[str] = Query(default=None, max_length=40),
):
    discovered = discover_installed_apps()
    running_names = set()
    for p in psutil.process_iter(["name"]):
        try:
            pname = (p.info.get("name") or "").lower()
            if pname:
                running_names.add(pname)
        except Exception:
            continue

    items = []
    q_norm = (q or "").strip().lower()
    cat_norm = (category or "").strip().lower()
    for entry in discovered:
        if q_norm and q_norm not in entry["name"].lower() and q_norm not in entry["key"]:
            continue
        if cat_norm and cat_norm != "all" and entry["category"].lower() != cat_norm:
            continue
        proc_set = {p.lower() for p in entry.get("process_names", [])}
        items.append(
            {
                "key": entry["key"],
                "name": entry["name"],
                "executable": entry["executable"],
                "category": entry["category"],
                "source": entry["source"],
                "running": bool(proc_set & running_names),
            }
        )
    categories = sorted({a["category"] for a in discovered})
    return {
        "ok": True,
        "count": len(items),
        "categories": categories,
        "apps": items,
    }


@app.post("/apps/refresh", dependencies=[Depends(verify_token)])
def refresh_discovered_apps():
    items = discover_installed_apps(force_refresh=True)
    log_action("apps.refresh", "catalog", "ok", f"Discovered {len(items)} applications.")
    return {"ok": True, "count": len(items)}


@app.get("/logs", dependencies=[Depends(verify_token)])
def get_action_logs(limit: int = Query(default=40, ge=1, le=120)):
    return {"ok": True, "logs": list(ACTION_LOGS)[:limit]}


# ---------------------------------------------------------------------------
# App Launching & Closing (Dynamic Discovery + Strict Validation)
# ---------------------------------------------------------------------------
@app.post("/open", dependencies=[Depends(verify_token)])
@app.post("/apps/open", dependencies=[Depends(verify_token)])
def open_application(body: OpenAppRequest):
    require_windows()
    cfg = ensure_config()
    entry = resolve_app_entry(body.app_name, cfg)
    if not entry:
        msg = f"'{body.app_name}' was not found in discovered or permitted Windows applications."
        log_action("apps.open", body.app_name, "blocked", msg)
        raise HTTPException(status_code=403, detail=msg)

    exe_path = find_executable(entry["candidates"])
    if not exe_path:
        msg = f"{entry['label']} executable was not found on this Windows PC."
        log_action("apps.open", entry["label"], "error", msg)
        raise HTTPException(status_code=404, detail=msg)

    args = [str(a) for a in entry.get("args", [])]
    try:
        proc = subprocess.Popen(
            [exe_path, *args],
            shell=False,
            creationflags=getattr(subprocess, "DETACHED_PROCESS", 0)
            | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0),
        )
        msg = f"Launched {entry['label']}."
        log_action("apps.open", entry["label"], "ok", f"{exe_path} (pid={proc.pid})")
        return {"ok": True, "app": entry["label"], "pid": proc.pid, "message": msg}
    except Exception as exc:
        log_action("apps.open", entry["label"], "error", str(exc))
        raise HTTPException(status_code=500, detail=f"Failed to launch {entry['label']}: {exc}")


@app.post("/apps/close", dependencies=[Depends(verify_token)])
def close_application(body: CloseAppRequest):
    require_windows()
    cfg = ensure_config()
    entry = resolve_app_entry(body.app_name, cfg)
    if not entry:
        msg = f"'{body.app_name}' is not in discovered or permitted Windows applications."
        log_action("apps.close", body.app_name, "blocked", msg)
        raise HTTPException(status_code=403, detail=msg)

    process_names = [p.lower() for p in entry.get("process_names", []) if p]
    if not process_names or any(p in PROTECTED_PROCESSES for p in process_names):
        msg = f"Closing {entry['label']} is blocked to protect critical Windows processes."
        log_action("apps.close", entry["label"], "blocked", msg)
        raise HTTPException(status_code=403, detail=msg)

    matches: List[psutil.Process] = []
    for proc in psutil.process_iter(["pid", "name"]):
        try:
            pname = (proc.info.get("name") or "").lower()
            if pname in process_names and pname not in PROTECTED_PROCESSES:
                matches.append(proc)
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            continue

    if not matches:
        return {
            "ok": False,
            "not_running": True,
            "app": entry["label"],
            "message": f"{entry['label']} is not currently running.",
        }

    if not body.confirmed:
        msg = f"Confirm closing {entry['label']} ({len(matches)} running process(es))."
        log_action("apps.close", entry["label"], "confirm_required", msg)
        return {
            "ok": False,
            "requires_confirmation": True,
            "app": entry["label"],
            "running_count": len(matches),
            "message": msg,
        }

    closed_pids: List[int] = []
    failed_pids: List[int] = []
    for proc in matches:
        try:
            if body.force:
                proc.kill()
            else:
                proc.terminate()
            closed_pids.append(proc.pid)
        except Exception:
            failed_pids.append(proc.pid)

    if not closed_pids and failed_pids:
        msg = f"Windows denied permission to close {entry['label']} (try closing manually)."
        log_action("apps.close", entry["label"], "error", msg)
        raise HTTPException(status_code=500, detail=msg)

    msg = f"Closed {entry['label']} ({len(closed_pids)} process(es))."
    log_action("apps.close", entry["label"], "ok", msg)
    return {"ok": True, "app": entry["label"], "closed_count": len(closed_pids), "message": msg}


# ---------------------------------------------------------------------------
# Advanced Desktop Control (Mouse, Keyboard, Windows, Clipboard, OCR)
# ---------------------------------------------------------------------------
@app.post("/desktop/mouse", dependencies=[Depends(verify_token)])
def desktop_mouse(body: MouseRequest):
    require_windows()
    user32 = ctypes.windll.user32  # type: ignore[attr-defined]

    if body.x is not None and body.y is not None:
        user32.SetCursorPos(int(body.x), int(body.y))

    MOUSEEVENTF_LEFTDOWN = 0x0002
    MOUSEEVENTF_LEFTUP = 0x0004
    MOUSEEVENTF_RIGHTDOWN = 0x0008
    MOUSEEVENTF_RIGHTUP = 0x0010
    MOUSEEVENTF_WHEEL = 0x0800

    if body.action == "left_click":
        user32.mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
        user32.mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)
    elif body.action == "double_click":
        for _ in range(2):
            user32.mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
            user32.mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)
            time.sleep(0.06)
    elif body.action == "right_click":
        user32.mouse_event(MOUSEEVENTF_RIGHTDOWN, 0, 0, 0, 0)
        user32.mouse_event(MOUSEEVENTF_RIGHTUP, 0, 0, 0, 0)
    elif body.action == "scroll":
        amount = body.scroll_amount if body.scroll_amount is not None else -360
        user32.mouse_event(MOUSEEVENTF_WHEEL, 0, 0, int(amount), 0)

    msg = f"Mouse {body.action} executed."
    log_action("desktop.mouse", body.action, "ok", msg)
    return {"ok": True, "action": body.action, "message": msg}


@app.post("/desktop/keyboard", dependencies=[Depends(verify_token)])
def desktop_keyboard(body: KeyboardRequest):
    require_windows()

    if body.action == "type":
        text = body.text or ""
        if not text:
            raise HTTPException(status_code=400, detail="Text is required for typing.")
        _send_unicode_text_win32(text)
        msg = f"Typed {len(text)} characters."
        log_action("desktop.keyboard", "type", "ok", msg)
        return {"ok": True, "message": msg}

    keys = [k.strip().lower() for k in (body.keys or []) if k.strip()]
    if not keys:
        raise HTTPException(status_code=400, detail="Keys list is required.")

    vk_codes: List[int] = []
    for k in keys:
        if k not in VK_MAP:
            raise HTTPException(status_code=403, detail=f"Key '{k}' is not in the permitted key map.")
        vk_codes.append(VK_MAP[k])

    # Safety block on OS-level Alt+Ctrl+Delete
    if {"ctrl", "alt", "delete"} <= set(keys) or {"control", "alt", "delete"} <= set(keys):
        raise HTTPException(status_code=403, detail="Ctrl+Alt+Delete cannot be simulated.")

    _send_hotkey_win32(vk_codes)
    combo = "+".join(keys)
    msg = f"Pressed {combo}."
    log_action("desktop.keyboard", combo, "ok", msg)
    return {"ok": True, "keys": keys, "message": msg}


@app.get("/windows/list", dependencies=[Depends(verify_token)])
def list_windows():
    require_windows()
    wins = _enum_visible_windows()
    return {
        "ok": True,
        "active": _get_active_window_title(),
        "windows": wins,
    }


@app.post("/windows/manage", dependencies=[Depends(verify_token)])
def manage_window(body: WindowManageRequest):
    require_windows()
    user32 = ctypes.windll.user32  # type: ignore[attr-defined]
    wins = _enum_visible_windows()

    target = None
    if body.hwnd is not None:
        target = next((w for w in wins if w["hwnd"] == body.hwnd), None)
    elif body.title:
        needle = body.title.strip().lower()
        target = next((w for w in wins if needle in w["title"].lower() or needle in w["process"].lower()), None)

    if not target:
        raise HTTPException(status_code=404, detail="Matching visible window not found.")

    hwnd = target["hwnd"]
    if body.action == "close" and not body.confirmed:
        return {
            "ok": False,
            "requires_confirmation": True,
            "title": target["title"],
            "message": f"Confirm closing window '{target['title']}'.",
        }

    if body.action == "focus":
        user32.ShowWindow(hwnd, 9)  # SW_RESTORE
        user32.SetForegroundWindow(hwnd)
    elif body.action == "minimize":
        user32.ShowWindow(hwnd, 6)  # SW_MINIMIZE
    elif body.action == "maximize":
        user32.ShowWindow(hwnd, 3)  # SW_MAXIMIZE
    elif body.action == "restore":
        user32.ShowWindow(hwnd, 9)  # SW_RESTORE
    elif body.action == "close":
        WM_CLOSE = 0x0010
        user32.PostMessageW(hwnd, WM_CLOSE, 0, 0)

    msg = f"{body.action.title()}d window '{target['title']}'."
    log_action("windows.manage", target["title"], "ok", msg)
    return {"ok": True, "window": target, "message": msg}


@app.get("/clipboard", dependencies=[Depends(verify_token)])
def read_clipboard():
    require_windows()
    user32 = ctypes.windll.user32  # type: ignore[attr-defined]
    kernel32 = ctypes.windll.kernel32  # type: ignore[attr-defined]
    CF_UNICODETEXT = 13

    text = ""
    if user32.OpenClipboard(0):
        try:
            handle = user32.GetClipboardData(CF_UNICODETEXT)
            if handle:
                ptr = kernel32.GlobalLock(handle)
                if ptr:
                    try:
                        text = ctypes.wstring_at(ptr)
                    finally:
                        kernel32.GlobalUnlock(handle)
        finally:
            user32.CloseClipboard()
    return {"ok": True, "text": text[:8000]}


@app.post("/clipboard", dependencies=[Depends(verify_token)])
def write_clipboard(body: ClipboardWriteRequest):
    require_windows()
    # Safe fixed PowerShell Set-Clipboard reading from stdin (no shell string interpolation)
    subprocess.run(
        ["powershell", "-NoProfile", "-Command", "$input | Set-Clipboard"],
        input=body.text,
        text=True,
        shell=False,
        check=True,
        timeout=4,
    )
    msg = f"Copied {len(body.text)} characters to Windows clipboard."
    log_action("clipboard.write", "clipboard", "ok", msg)
    return {"ok": True, "message": msg}


@app.post("/browser/control", dependencies=[Depends(verify_token)])
def browser_control(body: BrowserControlRequest):
    require_windows()
    # Focus an open browser window if current foreground isn't Chrome/Edge
    active = (_get_active_window_title() or "").lower()
    if not any(b in active for b in ("chrome", "edge", "firefox", "brave")):
        user32 = ctypes.windll.user32  # type: ignore[attr-defined]
        wins = _enum_visible_windows()
        browser_win = next(
            (w for w in wins if w["process"].lower() in {"chrome.exe", "msedge.exe", "firefox.exe", "brave.exe"}),
            None,
        )
        if browser_win:
            user32.ShowWindow(browser_win["hwnd"], 9)
            user32.SetForegroundWindow(browser_win["hwnd"])
            time.sleep(0.08)

    shortcut_map = {
        "new_tab": [VK_MAP["ctrl"], VK_MAP["t"]],
        "close_tab": [VK_MAP["ctrl"], VK_MAP["w"]],
        "next_tab": [VK_MAP["ctrl"], VK_MAP["tab"]],
        "prev_tab": [VK_MAP["ctrl"], VK_MAP["shift"], VK_MAP["tab"]],
        "reopen_tab": [VK_MAP["ctrl"], VK_MAP["shift"], VK_MAP["t"]],
        "back": [VK_MAP["alt"], VK_MAP["left"]],
        "forward": [VK_MAP["alt"], VK_MAP["right"]],
        "refresh": [VK_MAP["ctrl"], VK_MAP["r"]],
        "address_bar": [VK_MAP["ctrl"], VK_MAP["l"]],
    }
    _send_hotkey_win32(shortcut_map[body.action])
    msg = f"Executed browser action: {body.action.replace('_', ' ')}."
    log_action("browser.control", body.action, "ok", msg)
    return {"ok": True, "action": body.action, "message": msg}


# ---------------------------------------------------------------------------
# File & Folder Control (Search, Open, Create, Rename, Copy, Move, Delete)
# ---------------------------------------------------------------------------
def _resolve_confined_path(raw: str, cfg: Dict[str, Any]) -> Path:
    roots = get_allowed_roots(cfg)
    known = get_known_folder_map(cfg)
    cleaned = raw.strip()
    parts = cleaned.replace("\\", "/").split("/", 1)
    if parts[0].lower() in known:
        base = known[parts[0].lower()]
        cand = (base / parts[1]).resolve() if len(parts) == 2 and parts[1].strip() else base.resolve()
    else:
        cand = expand_win_path(cleaned)

    if not is_path_within_roots(cand, roots):
        raise HTTPException(
            status_code=403,
            detail="Path is outside Zoya's permitted Windows directories.",
        )
    return cand


@app.post("/files/open-folder", dependencies=[Depends(verify_token)])
def open_folder(body: OpenFolderRequest):
    require_windows()
    cfg = ensure_config()
    resolved = _resolve_confined_path(body.target, cfg)

    if not resolved.exists() or not resolved.is_dir():
        raise HTTPException(status_code=404, detail=f"Folder not found: {resolved}")

    if body.open_in_vscode:
        vscode_exe = find_executable(BUILTIN_APPS["vscode"]["candidates"])
        if not vscode_exe:
            raise HTTPException(status_code=404, detail="VS Code executable was not found.")
        subprocess.Popen([vscode_exe, str(resolved)], shell=False)
        msg = f"Opened {resolved.name} in VS Code."
        log_action("files.open_folder", str(resolved), "ok", msg)
        return {"ok": True, "path": str(resolved), "opened_with": "Visual Studio Code", "message": msg}

    subprocess.Popen(["explorer.exe", str(resolved)], shell=False)
    msg = f"Opened folder {resolved}."
    log_action("files.open_folder", str(resolved), "ok", msg)
    return {"ok": True, "path": str(resolved), "opened_with": "File Explorer", "message": msg}


@app.post("/files/open-file", dependencies=[Depends(verify_token)])
def open_file(body: OpenFileRequest):
    require_windows()
    cfg = ensure_config()
    candidate = _resolve_confined_path(body.file_path, cfg)

    if not candidate.exists() or not candidate.is_file():
        raise HTTPException(status_code=404, detail=f"File not found: {candidate}")

    if candidate.suffix.lower() in BLOCKED_FILE_EXTENSIONS:
        raise HTTPException(
            status_code=403,
            detail=f"Opening executable or script files ({candidate.suffix}) directly is blocked for safety.",
        )

    try:
        os.startfile(str(candidate))  # type: ignore[attr-defined]
        msg = f"Opened {candidate.name} with its default Windows app."
        log_action("files.open_file", str(candidate), "ok", msg)
        return {"ok": True, "path": str(candidate), "message": msg}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to open file: {exc}")


@app.post("/files/search", dependencies=[Depends(verify_token)])
def search_files(body: FileSearchRequest):
    require_windows()
    cfg = ensure_config()
    roots = get_allowed_roots(cfg)
    known = get_known_folder_map(cfg)

    search_roots = roots
    if body.location and body.location.strip():
        loc = body.location.strip().lower()
        base = known[loc].resolve() if loc in known else _resolve_confined_path(body.location, cfg)
        if base.exists() and base.is_dir():
            search_roots = [base]

    needle = body.query.strip().lower()
    results: List[Dict[str, Any]] = []
    visited = 0

    for root in search_roots:
        if not root.exists():
            continue
        for current_root, dirs, files in os.walk(root):
            # Prune heavy dependency folders
            dirs[:] = [d for d in dirs if d not in {"node_modules", ".git", ".venv", "__pycache__", "build", "dist"}]
            visited += 1
            if visited > 1800 or len(results) >= body.max_results:
                break
            for name in files + dirs:
                if needle in name.lower():
                    p = Path(current_root) / name
                    results.append(
                        {
                            "name": name,
                            "path": str(p),
                            "is_dir": p.is_dir(),
                        }
                    )
                    if len(results) >= body.max_results:
                        break
        if len(results) >= body.max_results:
            break

    log_action("files.search", body.query, "ok", f"Found {len(results)} matches.")
    return {"ok": True, "query": body.query, "count": len(results), "results": results}


@app.post("/files/create", dependencies=[Depends(verify_token)])
def create_item(body: CreateItemRequest):
    require_windows()
    cfg = ensure_config()
    roots = get_allowed_roots(cfg)
    base_dir = _resolve_confined_path(body.location, cfg)

    clean_name = Path(body.name.strip()).name
    if not clean_name or clean_name in {".", ".."}:
        raise HTTPException(status_code=400, detail="Invalid file or folder name.")

    if body.item_type == "file":
        suffix = Path(clean_name).suffix.lower()
        if not suffix:
            clean_name = f"{clean_name}.txt"
            suffix = ".txt"
        if suffix not in ALLOWED_TEXT_CREATE_EXTENSIONS:
            raise HTTPException(
                status_code=403,
                detail=f"Only text-based files ({', '.join(sorted(ALLOWED_TEXT_CREATE_EXTENSIONS))}) can be created.",
            )

    destination = (base_dir / clean_name).resolve()
    if not is_path_within_roots(destination, roots):
        raise HTTPException(status_code=403, detail="Invalid resolved path.")

    if destination.exists():
        raise HTTPException(status_code=409, detail=f"{destination.name} already exists at {base_dir}.")

    if not body.confirmed:
        return {
            "ok": False,
            "requires_confirmation": True,
            "item_type": body.item_type,
            "path": str(destination),
            "message": f"Confirm creating {body.item_type} '{destination.name}' in {base_dir.name}.",
        }

    base_dir.mkdir(parents=True, exist_ok=True)
    if body.item_type == "folder":
        destination.mkdir(parents=False, exist_ok=False)
        msg = f"Created folder {destination.name} in {base_dir}."
        log_action("files.create", str(destination), "ok", msg)
        return {"ok": True, "path": str(destination), "message": msg}

    destination.write_text(body.content or "", encoding="utf-8")
    msg = f"Created file {destination.name} in {base_dir}."
    log_action("files.create", str(destination), "ok", msg)
    return {"ok": True, "path": str(destination), "message": msg}


@app.post("/files/manage", dependencies=[Depends(verify_token)])
def manage_file(body: FileManageRequest):
    require_windows()
    cfg = ensure_config()
    src = _resolve_confined_path(body.source, cfg)
    if not src.exists():
        raise HTTPException(status_code=404, detail=f"Source not found: {src}")

    if src.suffix.lower() in BLOCKED_FILE_EXTENSIONS:
        raise HTTPException(status_code=403, detail="Managing executable/script binaries is blocked.")

    if body.action == "delete":
        if not body.confirmed:
            return {
                "ok": False,
                "requires_confirmation": True,
                "path": str(src),
                "message": f"Confirm deleting '{src.name}' from {src.parent.name}.",
            }
        if src.is_dir():
            shutil.rmtree(src)
        else:
            src.unlink()
        msg = f"Deleted {src.name}."
        log_action("files.delete", str(src), "ok", msg)
        return {"ok": True, "path": str(src), "message": msg}

    if not body.destination:
        raise HTTPException(status_code=400, detail="Destination path or name is required.")

    if body.action == "rename":
        new_name = Path(body.destination.strip()).name
        if not new_name or new_name in {".", ".."}:
            raise HTTPException(status_code=400, detail="Invalid new name.")
        dest = (src.parent / new_name).resolve()
    else:
        dest = _resolve_confined_path(body.destination, cfg)
        if dest.exists() and dest.is_dir():
            dest = (dest / src.name).resolve()

    if dest.suffix.lower() in BLOCKED_FILE_EXTENSIONS:
        raise HTTPException(status_code=403, detail="Target extension is blocked.")
    if dest.exists():
        raise HTTPException(status_code=409, detail=f"Destination already exists: {dest}")

    if body.action == "copy":
        if src.is_dir():
            shutil.copytree(src, dest)
        else:
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dest)
        msg = f"Copied {src.name} to {dest}."
    elif body.action == "move":
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(src), str(dest))
        msg = f"Moved {src.name} to {dest}."
    else:
        src.rename(dest)
        msg = f"Renamed {src.name} to {dest.name}."

    log_action(f"files.{body.action}", str(dest), "ok", msg)
    return {"ok": True, "path": str(dest), "message": msg}


# ---------------------------------------------------------------------------
# Screen Capture, OCR, Volume, Brightness, Power & System Monitoring
# ---------------------------------------------------------------------------
@app.post("/system/screenshot", dependencies=[Depends(verify_token)])
def take_screenshot():
    require_windows()
    save_dir = (Path.home() / "Pictures" / "Zoya Screenshots").resolve()
    save_dir.mkdir(parents=True, exist_ok=True)
    filename = f"zoya_screenshot_{datetime.now().strftime('%Y%m%d_%H%M%S')}.png"
    target = save_dir / filename

    try:
        image = ImageGrab.grab(all_screens=True)
        image.save(str(target), format="PNG")
        msg = f"Saved screenshot to {target}."
        log_action("system.screenshot", filename, "ok", msg)
        return {
            "ok": True,
            "path": str(target),
            "filename": filename,
            "width": image.width,
            "height": image.height,
            "message": msg,
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Screenshot failed: {exc}")


@app.post("/system/ocr", dependencies=[Depends(verify_token)])
def screen_ocr():
    require_windows()
    save_dir = (Path.home() / "Pictures" / "Zoya Screenshots").resolve()
    save_dir.mkdir(parents=True, exist_ok=True)
    target = save_dir / f"zoya_ocr_{datetime.now().strftime('%Y%m%d_%H%M%S')}.png"

    try:
        image = ImageGrab.grab(all_screens=True)
        image.save(str(target), format="PNG")
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Screen capture failed: {exc}")

    # Engine 1: Windows 11 built-in WinRT OCR via safe fixed PowerShell snippet
    ps_script = r"""
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
Function Await($WinRtTask, $ResultType) {
  $netTask = $asTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}
$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:ZOYA_OCR_IMG)) ([Windows.Storage.StorageFile])
$stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
$result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
Write-Output $result.Text
"""
    env = dict(os.environ)
    env["ZOYA_OCR_IMG"] = str(target)
    try:
        proc = subprocess.run(
            ["powershell", "-NoProfile", "-Command", ps_script],
            capture_output=True,
            text=True,
            env=env,
            shell=False,
            timeout=12,
        )
        text = (proc.stdout or "").strip()
        if proc.returncode == 0:
            log_action("system.ocr", target.name, "ok", f"Extracted {len(text)} chars.")
            return {
                "ok": True,
                "path": str(target),
                "text": text[:6000] if text else "(No readable text detected on screen.)",
                "message": "Captured screen and extracted text.",
            }
    except Exception:
        pass

    # Fallback: pytesseract if installed
    try:
        import pytesseract  # type: ignore

        text = pytesseract.image_to_string(image).strip()
        log_action("system.ocr", target.name, "ok", f"Extracted {len(text)} chars via Tesseract.")
        return {
            "ok": True,
            "path": str(target),
            "text": text[:6000] if text else "(No readable text detected on screen.)",
            "message": "Captured screen and extracted text.",
        }
    except Exception as exc:
        raise HTTPException(
            status_code=501,
            detail=f"OCR unavailable (Windows OCR failed and pytesseract is not installed): {exc}",
        )


def _get_endpoint_volume():
    from ctypes import POINTER, cast
    from comtypes import CLSCTX_ALL, CoInitialize, CoUninitialize
    from pycaw.pycaw import AudioUtilities, IAudioEndpointVolume

    CoInitialize()
    try:
        devices = AudioUtilities.GetSpeakers()
        interface = devices.Activate(IAudioEndpointVolume._iid_, CLSCTX_ALL, None)
        volume = cast(interface, POINTER(IAudioEndpointVolume))
        return volume
    except Exception:
        CoUninitialize()
        raise


@app.post("/system/volume", dependencies=[Depends(verify_token)])
def control_volume(body: VolumeRequest):
    require_windows()
    from comtypes import CoUninitialize

    try:
        vol = _get_endpoint_volume()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Windows audio endpoint unavailable: {exc}")

    try:
        current_level = round(vol.GetMasterVolumeLevelScalar() * 100)
        is_muted = bool(vol.GetMute())

        if body.action == "get":
            return {"ok": True, "level": current_level, "muted": is_muted}

        if body.action == "mute":
            vol.SetMute(1, None)
            is_muted = True
        elif body.action == "unmute":
            vol.SetMute(0, None)
            is_muted = False
        elif body.action == "set":
            if body.level is None:
                raise HTTPException(status_code=400, detail="Volume level (0-100) is required.")
            vol.SetMute(0, None)
            vol.SetMasterVolumeLevelScalar(body.level / 100.0, None)
            current_level = body.level
            is_muted = False
        elif body.action == "up":
            next_lvl = min(100, current_level + (body.level or 10))
            vol.SetMute(0, None)
            vol.SetMasterVolumeLevelScalar(next_lvl / 100.0, None)
            current_level = next_lvl
            is_muted = False
        elif body.action == "down":
            next_lvl = max(0, current_level - (body.level or 10))
            vol.SetMasterVolumeLevelScalar(next_lvl / 100.0, None)
            current_level = next_lvl

        msg = "Muted Windows volume." if is_muted else f"Volume set to {current_level}%."
        log_action("system.volume", body.action, "ok", msg)
        return {
            "ok": True,
            "level": round(vol.GetMasterVolumeLevelScalar() * 100),
            "muted": bool(vol.GetMute()),
            "message": msg,
        }
    finally:
        try:
            CoUninitialize()
        except Exception:
            pass


@app.post("/system/brightness", dependencies=[Depends(verify_token)])
def control_brightness(body: BrightnessRequest):
    require_windows()
    try:
        cur_proc = subprocess.run(
            [
                "powershell",
                "-NoProfile",
                "-Command",
                "(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness | Select-Object -First 1 -ExpandProperty CurrentBrightness)",
            ],
            capture_output=True,
            text=True,
            shell=False,
            timeout=5,
        )
        if cur_proc.returncode != 0 or not cur_proc.stdout.strip().isdigit():
            raise HTTPException(
                status_code=501,
                detail="Brightness control is not supported by this display/monitor.",
            )
        current = int(cur_proc.stdout.strip())
        if body.action == "get":
            return {"ok": True, "level": current, "message": f"Screen brightness is {current}%."}

        if body.action == "set":
            if body.level is None:
                raise HTTPException(status_code=400, detail="Brightness level (0-100) is required.")
            target = body.level
        elif body.action == "up":
            target = min(100, current + (body.level or 15))
        else:
            target = max(0, current - (body.level or 15))

        env = dict(os.environ)
        env["ZOYA_BRIGHTNESS"] = str(int(target))
        subprocess.run(
            [
                "powershell",
                "-NoProfile",
                "-Command",
                "(Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods).WmiSetBrightness(1, [int]$env:ZOYA_BRIGHTNESS)",
            ],
            env=env,
            capture_output=True,
            text=True,
            shell=False,
            check=True,
            timeout=5,
        )
        msg = f"Brightness set to {target}%."
        log_action("system.brightness", body.action, "ok", msg)
        return {"ok": True, "level": target, "message": msg}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=501, detail=f"Brightness adjustment failed: {exc}")


@app.post("/system/power", dependencies=[Depends(verify_token)])
def system_power(body: PowerRequest):
    require_windows()
    if body.action in {"shutdown", "restart", "sleep"} and not body.confirmed:
        msg = f"Confirm {body.action} of this Windows 11 PC."
        log_action("system.power", body.action, "confirm_required", msg)
        return {
            "ok": False,
            "requires_confirmation": True,
            "action": body.action,
            "message": msg,
        }

    if body.action == "lock":
        ctypes.windll.user32.LockWorkStation()  # type: ignore[attr-defined]
        msg = "Locked Windows workstation."
    elif body.action == "sleep":
        ctypes.windll.powrprof.SetSuspendState(0, 1, 0)  # type: ignore[attr-defined]
        msg = "Putting Windows PC to sleep."
    elif body.action == "restart":
        subprocess.Popen(["shutdown.exe", "/r", "/t", "5"], shell=False)
        msg = "Windows restart scheduled in 5 seconds."
    else:
        subprocess.Popen(["shutdown.exe", "/s", "/t", "5"], shell=False)
        msg = "Windows shutdown scheduled in 5 seconds."

    log_action("system.power", body.action, "ok", msg)
    return {"ok": True, "action": body.action, "message": msg}


@app.get("/system/info", dependencies=[Depends(verify_token)])
def system_info():
    cpu_percent = psutil.cpu_percent(interval=0.2)
    mem = psutil.virtual_memory()
    disk = psutil.disk_usage(str(Path.home().anchor or "/"))
    boot_time = psutil.boot_time()
    uptime_seconds = int(max(0, time.time() - boot_time))
    battery = psutil.sensors_battery()

    drives = []
    for part in psutil.disk_partitions(all=False):
        try:
            usage = psutil.disk_usage(part.mountpoint)
            drives.append(
                {
                    "mount": part.mountpoint,
                    "free_gb": round(usage.free / (1024 ** 3), 1),
                    "total_gb": round(usage.total / (1024 ** 3), 1),
                    "percent": round(usage.percent, 1),
                }
            )
        except Exception:
            continue

    return {
        "ok": True,
        "hostname": platform.node(),
        "os": f"{platform.system()} {platform.release()}",
        "os_version": platform.version(),
        "cpu_cores": psutil.cpu_count(logical=True),
        "cpu_percent": round(cpu_percent, 1),
        "ram_used_gb": round(mem.used / (1024 ** 3), 1),
        "ram_total_gb": round(mem.total / (1024 ** 3), 1),
        "ram_percent": round(mem.percent, 1),
        "disk_free_gb": round(disk.free / (1024 ** 3), 1),
        "disk_total_gb": round(disk.total / (1024 ** 3), 1),
        "drives": drives,
        "active_window": _get_active_window_title(),
        "uptime_minutes": uptime_seconds // 60,
        "battery_percent": round(battery.percent) if battery else None,
        "battery_plugged": bool(battery.power_plugged) if battery else None,
    }


@app.post("/system/utility", dependencies=[Depends(verify_token)])
def open_utility(body: UtilityRequest):
    require_windows()
    key = body.utility.strip().lower().replace(" ", "_")
    entry = UTILITY_ALLOWLIST.get(key)
    if not entry:
        raise HTTPException(
            status_code=403,
            detail=f"Utility '{body.utility}' is not in the permitted Windows utilities allowlist.",
        )

    try:
        if "uri" in entry:
            os.startfile(entry["uri"])  # type: ignore[attr-defined]
        else:
            subprocess.Popen([entry["exe"], *entry.get("args", [])], shell=False)
        msg = f"Opened {entry['label']}."
        log_action("system.utility", entry["label"], "ok", msg)
        return {"ok": True, "utility": entry["label"], "message": msg}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to open {entry['label']}: {exc}")


# ---------------------------------------------------------------------------
# Wake-Word & Autostart Control
# ---------------------------------------------------------------------------
@app.get("/wakeword/status", dependencies=[Depends(verify_token)])
def wakeword_status(since_id: int = Query(default=0, ge=0)):
    return WAKE_MANAGER.status(since_id=since_id)


@app.post("/wakeword/control", dependencies=[Depends(verify_token)])
def wakeword_control(body: WakeWordControlRequest):
    if body.action == "start":
        res = WAKE_MANAGER.start(sensitivity=body.sensitivity)
    elif body.action == "stop":
        res = WAKE_MANAGER.stop()
    elif body.action == "mic_allow":
        res = WAKE_MANAGER.set_mic_permission(True)
    elif body.action == "mic_deny":
        res = WAKE_MANAGER.set_mic_permission(False)
    elif body.action == "enable_autostart":
        res = WAKE_MANAGER.set_autostart(True)
    elif body.action == "disable_autostart":
        res = WAKE_MANAGER.set_autostart(False)
    else:
        ev = WAKE_MANAGER.record_detection("Hey Zoya", source="manual_test")
        res = {"ok": True, "event": ev, **WAKE_MANAGER.status()}

    log_action("wakeword.control", body.action, "ok" if res.get("ok") else "error", str(res.get("message") or res.get("error") or body.action))
    return res


# ---------------------------------------------------------------------------
# Developer Assistant Endpoints
# ---------------------------------------------------------------------------
def _detect_project_type(proj_dir: Path) -> str:
    if (proj_dir / "pubspec.yaml").exists():
        return "Flutter / Dart"
    if (proj_dir / "artisan").exists() and (proj_dir / "composer.json").exists():
        return "Laravel / PHP"
    if (proj_dir / "package.json").exists():
        return "Node / TypeScript"
    if (proj_dir / "requirements.txt").exists() or (proj_dir / "pyproject.toml").exists():
        return "Python"
    if (proj_dir / "build.gradle").exists() or (proj_dir / "build.gradle.kts").exists():
        return "Android / Gradle"
    return "Project"


@app.get("/dev/tools", dependencies=[Depends(verify_token)])
def get_dev_tools():
    cfg = ensure_config()
    tools_to_check = [
        ("git", ["git", "--version"]),
        ("python", ["python", "--version"]),
        ("node", ["node", "--version"]),
        ("npm", ["npm", "--version"]),
        ("flutter", ["flutter", "--version"]),
        ("php", ["php", "--version"]),
        ("code", ["code", "--version"]),
        ("adb", ["adb", "version"]),
        ("docker", ["docker", "--version"]),
    ]

    detected_tools: List[Dict[str, Any]] = []
    for name, argv in tools_to_check:
        exe = shutil.which(argv[0])
        version = None
        if exe:
            try:
                out = subprocess.run(argv, capture_output=True, text=True, shell=False, timeout=3)
                first_line = (out.stdout or out.stderr or "").splitlines()
                version = first_line[0].strip()[:80] if first_line else "installed"
            except Exception:
                version = "installed"
        detected_tools.append({"name": name, "installed": bool(exe), "path": exe, "version": version})

    # Collect configured projects + shallow scan of ~/Projects
    projects: List[Dict[str, Any]] = []
    seen_paths = set()
    for key, raw_p in cfg.get("projects", {}).items():
        if isinstance(key, str) and isinstance(raw_p, str) and raw_p.strip():
            p = expand_win_path(raw_p)
            seen_paths.add(str(p).lower())
            projects.append(
                {
                    "key": key,
                    "name": key.title(),
                    "path": str(p),
                    "exists": p.exists(),
                    "type": _detect_project_type(p) if p.exists() else "Configured",
                }
            )

    projects_root = (Path.home() / "Projects").resolve()
    if projects_root.exists() and projects_root.is_dir():
        for child in sorted(projects_root.iterdir(), key=lambda x: x.name.lower())[:25]:
            if child.is_dir() and str(child.resolve()).lower() not in seen_paths:
                projects.append(
                    {
                        "key": child.name.lower(),
                        "name": child.name,
                        "path": str(child.resolve()),
                        "exists": True,
                        "type": _detect_project_type(child),
                    }
                )

    return {
        "ok": True,
        "tools": detected_tools,
        "projects": projects,
        "allowed_commands": [
            {"key": k, "label": v["label"], "needs_project": v["needs_project"]}
            for k, v in ALLOWED_DEV_COMMANDS.items()
        ],
    }


@app.post("/dev/project", dependencies=[Depends(verify_token)])
def open_dev_project(body: DevProjectRequest):
    require_windows()
    cfg = ensure_config()
    resolved = _resolve_confined_path(body.target, cfg)
    if not resolved.exists() or not resolved.is_dir():
        raise HTTPException(status_code=404, detail=f"Project folder not found: {resolved}")

    if body.ide == "vscode":
        exe = find_executable(BUILTIN_APPS["vscode"]["candidates"])
        if not exe:
            raise HTTPException(status_code=404, detail="VS Code was not found.")
        subprocess.Popen([exe, str(resolved)], shell=False)
        ide_label = "VS Code"
    elif body.ide == "android_studio":
        exe = find_executable(BUILTIN_APPS["android_studio"]["candidates"])
        if not exe:
            raise HTTPException(status_code=404, detail="Android Studio was not found.")
        subprocess.Popen([exe, str(resolved)], shell=False)
        ide_label = "Android Studio"
    elif body.ide == "terminal":
        wt_exe = shutil.which("wt.exe")
        if wt_exe:
            subprocess.Popen([wt_exe, "-d", str(resolved)], shell=False)
        else:
            subprocess.Popen(["powershell.exe", "-NoExit", "-Command", "Set-Location $env:ZOYA_DIR"], env={**os.environ, "ZOYA_DIR": str(resolved)}, shell=False)
        ide_label = "Windows Terminal"
    else:
        subprocess.Popen(["explorer.exe", str(resolved)], shell=False)
        ide_label = "File Explorer"

    msg = f"Opened {resolved.name} in {ide_label}."
    log_action("dev.project", resolved.name, "ok", msg)
    return {"ok": True, "path": str(resolved), "ide": ide_label, "message": msg}


@app.post("/dev/command", dependencies=[Depends(verify_token)])
def run_dev_command(body: DevCommandRequest):
    require_windows()
    spec = ALLOWED_DEV_COMMANDS.get(body.command_key)
    if not spec:
        raise HTTPException(status_code=403, detail="Command is not in the approved developer allowlist.")

    cwd = BASE_DIR
    if body.target and body.target.strip():
        cfg = ensure_config()
        resolved = _resolve_confined_path(body.target, cfg)
        if not resolved.exists() or not resolved.is_dir():
            raise HTTPException(status_code=404, detail=f"Project folder not found: {resolved}")
        cwd = resolved
    elif spec["needs_project"]:
        raise HTTPException(status_code=400, detail="Project name or folder path is required for this command.")

    exe = shutil.which(spec["argv"][0])
    if not exe:
        raise HTTPException(status_code=404, detail=f"Developer tool '{spec['argv'][0]}' is not installed on PATH.")

    try:
        proc = subprocess.run(
            [exe, *spec["argv"][1:]],
            cwd=str(cwd),
            capture_output=True,
            text=True,
            shell=False,
            timeout=25,
        )
        log_action(
            "dev.command",
            body.command_key,
            "ok" if proc.returncode == 0 else "error",
            f"exit={proc.returncode} in {cwd.name}",
        )
        return {
            "ok": proc.returncode == 0,
            "command": spec["label"],
            "cwd": str(cwd),
            "exit_code": proc.returncode,
            "stdout": (proc.stdout or "")[:4000],
            "stderr": (proc.stderr or "")[:4000],
            "message": f"{spec['label']} finished with exit code {proc.returncode}.",
        }
    except subprocess.TimeoutExpired:
        raise HTTPException(status_code=504, detail=f"{spec['label']} timed out after 25s.")
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to execute {spec['label']}: {exc}")


def find_available_port(preferred_port: int) -> int:
    candidates = [preferred_port, 8765, 8766, 8767, 8768, 8769, 8770]
    seen = set()
    for p in candidates:
        if p in seen:
            continue
        seen.add(p)
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            if sock.connect_ex(("127.0.0.1", p)) != 0:
                return p
    return preferred_port


if __name__ == "__main__":
    requested_port = int(os.environ.get("ZOYA_BRIDGE_PORT", "8000"))
    env_forced = bool(os.environ.get("ZOYA_BRIDGE_PORT"))
    port = requested_port if env_forced else find_available_port(requested_port)

    # Pre-warm app discovery cache cleanly on startup
    discover_installed_apps(force_refresh=True)

    print("\n====================================================")
    print("  ZOYA AI - Windows 11 Desktop Bridge v2.0")
    if port != requested_port:
        print(f"  Note: Port {requested_port} is already in use on this PC.")
    print(f"  Listening strictly on http://127.0.0.1:{port}")
    print(f"  Pairing Token: {BRIDGE_TOKEN}")
    print("====================================================\n")
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="info")
