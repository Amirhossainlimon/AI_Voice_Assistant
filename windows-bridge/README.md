# Zoya AI — Windows 11 Desktop Bridge Setup

This local Python FastAPI service lets **Zoya AI** safely control your Windows 11 PC via voice commands while binding strictly to `127.0.0.1:8000`.

## 1. Prerequisites
- **Windows 11**
- **Python 3.10+** installed (check `Add python.exe to PATH` during installation)

## 2. Install Dependencies
Open PowerShell or Windows Terminal inside the `windows-bridge` folder:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

## 3. Configure Custom Projects & Installed Apps
Copy `config.example.json` to `config.json` (or run `python main.py` once to auto-create it), then edit `config.json` with your real folder paths (for example, your `EduNex` project) and any custom apps:

```json
{
  "projects": {
    "edunex": "C:\\Users\\YourName\\Projects\\EduNex"
  },
  "custom_apps": {
    "discord": {
      "label": "Discord",
      "executable": "%LOCALAPPDATA%\\Discord\\Update.exe",
      "args": ["--processStart", "Discord.exe"],
      "process_names": ["Discord.exe"]
    }
  }
}
```

## 4. Start the Bridge
```powershell
python main.py
```

The terminal prints a **12-character Pairing Token** (saved in `.bridge_token`) and starts listening on `http://127.0.0.1:8000` (automatically falling back to `8765..8770` if port `8000` is busy).

## 5. Pair with Zoya AI
1. Open **Zoya AI** in a full Chrome or Edge tab (not an embedded preview iframe, which blocks localhost fetches).
2. Click the **Win Off** / **Win 11** status button in the top bar (or open **Hub → Win 11**).
3. Paste the **Pairing Token** from your terminal and click **Connect & Verify**.
4. Optionally enable **"Hey Zoya"** wake word standby or **Windows Startup** inside **Hub → Win 11** (always requires your explicit toggle/permission).

## 6. Capabilities Included (v2.0)
- **Dynamic Installed App Discovery**: Scans Start Menu `.lnk` shortcuts and Registry entries (`/apps/discovered`, `/apps/refresh`, `/open`, `/apps/close`).
- **Always-On Wake Word (`wake_word.py`)**: Background `"Hey Zoya"` / `"Hello Zoya"` listener using **built-in Windows 11 offline `System.Speech`** (works on Python 3.10–3.14 with zero extra pip installs!), plus optional `openwakeword` (Python <3.13), mic privacy toggle, and user-approved Windows autostart (`HKCU\...\Run`). In Chrome/Edge, wake word supports `EN-IN` (default), `EN-US`, and `বাংলা`, single-breath commands (e.g. *"Hey Zoya, open Chrome"*), a Siri-style wake chime, and the **`Alt + Z`** hotkey.
- **Desktop Automation & OCR**: Pure Win32 `ctypes` mouse click/scroll/drag, keyboard typing/hotkeys, visible window switch/close, clipboard read/write, and WinRT Screen OCR.
- **Files, Browser & System Monitoring**: Confined file search/create/rename/copy/move/delete, smart browser tab/navigation, CPU/RAM/multi-drive storage/battery telemetry, brightness/volume control, and confirmation-gated Lock/Sleep/Restart/Shutdown.
- **Developer Assistant**: Detects installed SDKs (`python`, `node`, `flutter`, `php`, `git`, `code`, `studio64`) and opens projects in VS Code / Android Studio or runs strictly allowlisted commands without exposing arbitrary shell execution.

