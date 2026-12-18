import platform
import subprocess
import threading
import time
from collections import deque
from pathlib import Path
from typing import Any, Deque, Dict, List, Optional

# Fixed, zero-interpolation PowerShell script using Windows' built-in offline
# System.Speech.Recognition engine. Works on Windows 11 with Python 3.10–3.14
# with ZERO extra pip packages!
_WIN_SPEECH_WAKE_SCRIPT = r"""
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine
$choices = New-Object System.Speech.Recognition.Choices
$choices.Add([string[]]@(
    'hey zoya',
    'hello zoya',
    'hi zoya',
    'ok zoya',
    'okay zoya',
    'wake up zoya',
    'hey joya',
    'hey soya',
    'zoya'
))
$gb = New-Object System.Speech.Recognition.GrammarBuilder
$gb.Append($choices)
$grammar = New-Object System.Speech.Recognition.Grammar($gb)
$engine.LoadGrammar($grammar)
$engine.SetInputToDefaultAudioDevice()
Write-Output 'READY'
[Console]::Out.Flush()
while ($true) {
    $res = $engine.Recognize([TimeSpan]::FromSeconds(2))
    if ($null -ne $res -and $res.Confidence -ge 0.45) {
        Write-Output ('WAKE:' + $res.Text)
        [Console]::Out.Flush()
    }
}
"""


class WakeWordManager:
    """
    Background Windows wake-word listener manager supporting:
    - Engine 1: openWakeWord (if installed on Python <3.13 with sounddevice)
    - Engine 2: Native Windows 11 Offline System.Speech (works on Python 3.10–3.14, zero pip wheels!)
    - Engine 3: speech_recognition (if installed)
    - Safe, user-consented Windows startup registration (HKCU\\...\\Run)
    """

    def __init__(self, script_dir: Path):
        self.script_dir = script_dir
        self._lock = threading.Lock()
        self._thread: Optional[threading.Thread] = None
        self._proc: Optional[subprocess.Popen[str]] = None
        self._stop_event = threading.Event()
        self.running = False
        self.mic_permitted = True
        self.engine = self._detect_engine()
        self.sensitivity = 0.55
        self.phrases = ["hey zoya", "hello zoya", "hi zoya", "ok zoya"]
        self.last_error: Optional[str] = None
        self.events: Deque[Dict[str, Any]] = deque(maxlen=30)
        self._event_counter = 0

    def _detect_engine(self) -> str:
        try:
            import openwakeword  # type: ignore # noqa: F401
            import sounddevice  # type: ignore # noqa: F401

            return "openwakeword"
        except Exception:
            pass
        if platform.system() == "Windows":
            return "windows_speech"
        try:
            import speech_recognition  # type: ignore # noqa: F401

            return "speech_recognition"
        except Exception:
            pass
        return "browser_standby"

    def is_autostart_enabled(self) -> bool:
        if platform.system() != "Windows":
            return False
        try:
            import winreg  # type: ignore

            with winreg.OpenKey(
                winreg.HKEY_CURRENT_USER,
                r"Software\Microsoft\Windows\CurrentVersion\Run",
                0,
                winreg.KEY_READ,
            ) as key:
                winreg.QueryValueEx(key, "ZoyaWindowsBridge")
                return True
        except Exception:
            return False

    def set_autostart(self, enabled: bool) -> Dict[str, Any]:
        if platform.system() != "Windows":
            return {
                "ok": False,
                "error": "Windows Startup autostart is only supported on Windows 11.",
            }
        try:
            import winreg  # type: ignore

            bat_path = (self.script_dir / "start-zoya-bridge.bat").resolve()
            with winreg.OpenKey(
                winreg.HKEY_CURRENT_USER,
                r"Software\Microsoft\Windows\CurrentVersion\Run",
                0,
                winreg.KEY_SET_VALUE,
            ) as key:
                if enabled:
                    winreg.SetValueEx(
                        key,
                        "ZoyaWindowsBridge",
                        0,
                        winreg.REG_SZ,
                        f'"{bat_path}" --minimized',
                    )
                else:
                    try:
                        winreg.DeleteValue(key, "ZoyaWindowsBridge")
                    except FileNotFoundError:
                        pass
            return {
                "ok": True,
                "autostart": enabled,
                "message": (
                    "Enabled Zoya Bridge on Windows startup."
                    if enabled
                    else "Removed Zoya Bridge from Windows startup."
                ),
            }
        except Exception as exc:
            return {"ok": False, "error": f"Failed to update startup setting: {exc}"}

    def record_detection(self, phrase: str, source: str = "wake_engine") -> Dict[str, Any]:
        with self._lock:
            self._event_counter += 1
            ev = {
                "id": self._event_counter,
                "phrase": phrase,
                "source": source,
                "timestamp": time.time(),
            }
            self.events.append(ev)
            return ev

    def start(self, sensitivity: Optional[float] = None) -> Dict[str, Any]:
        with self._lock:
            if sensitivity is not None:
                self.sensitivity = max(0.1, min(0.95, float(sensitivity)))
            if not self.mic_permitted:
                return {
                    "ok": False,
                    "error": "Microphone access is disabled in Windows bridge privacy controls.",
                }
            self.engine = self._detect_engine()
            if self.engine == "browser_standby":
                self.running = False
                self.last_error = (
                    "No desktop wake-word engine on this OS. Use 'Hey Zoya On' inside Chrome/Edge."
                )
                return {"ok": False, "error": self.last_error, **self.status()}
            if self.running:
                return {"ok": True, **self.status()}

            self.last_error = None
            self._stop_event.clear()
            self.running = True
            self._thread = threading.Thread(
                target=self._run_loop, name="zoya-wakeword", daemon=True
            )
            self._thread.start()
            return {"ok": True, **self.status()}

    def stop(self) -> Dict[str, Any]:
        with self._lock:
            self._stop_event.set()
            self.running = False
            proc = self._proc
            self._proc = None
        if proc and proc.poll() is None:
            try:
                proc.terminate()
                proc.wait(timeout=1.5)
            except Exception:
                try:
                    proc.kill()
                except Exception:
                    pass
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=1.5)
        self._thread = None
        return {"ok": True, **self.status()}

    def set_mic_permission(self, permitted: bool) -> Dict[str, Any]:
        self.mic_permitted = bool(permitted)
        if not self.mic_permitted and self.running:
            self.stop()
        return {"ok": True, **self.status()}

    def _run_loop(self) -> None:
        if self.engine == "openwakeword":
            self._run_openwakeword_loop()
            return
        if self.engine == "windows_speech":
            self._run_windows_speech_loop()
            return
        if self.engine == "speech_recognition":
            self._run_sr_loop()
            return
        self.running = False

    def _run_windows_speech_loop(self) -> None:
        creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        try:
            proc = subprocess.Popen(
                [
                    "powershell.exe",
                    "-NoProfile",
                    "-NonInteractive",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-Command",
                    _WIN_SPEECH_WAKE_SCRIPT,
                ],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                shell=False,
                creationflags=creationflags,
            )
            with self._lock:
                self._proc = proc
            cooldown_until = 0.0
            assert proc.stdout is not None
            for raw_line in proc.stdout:
                if self._stop_event.is_set() or not self.mic_permitted:
                    break
                line = raw_line.strip()
                if line.startswith("WAKE:"):
                    now = time.time()
                    if now < cooldown_until:
                        continue
                    cooldown_until = now + 2.8
                    heard = line[5:].strip() or "Hey Zoya"
                    self.record_detection(heard.title(), source="windows_speech")
            err = proc.stderr.read().strip() if proc.stderr else ""
            if not self._stop_event.is_set() and err:
                self.last_error = f"Windows Speech wake engine stopped: {err[:220]}"
                self.running = False
        except Exception as exc:
            self.last_error = f"Windows Speech wake engine unavailable: {exc}"
            self.running = False
        finally:
            with self._lock:
                if self._proc and self._proc.poll() is None:
                    try:
                        self._proc.terminate()
                    except Exception:
                        pass
                self._proc = None

    def _run_openwakeword_loop(self) -> None:
        try:
            import numpy as np  # type: ignore
            import sounddevice as sd  # type: ignore
            from openwakeword.model import Model  # type: ignore

            oww = Model()
            cooldown_until = 0.0

            def audio_callback(indata, frames, time_info, status):  # noqa: ARG001
                nonlocal cooldown_until
                if self._stop_event.is_set() or not self.mic_permitted:
                    return
                now = time.time()
                if now < cooldown_until:
                    return
                pcm = (indata[:, 0] * 32767).astype(np.int16)
                preds = oww.predict(pcm)
                for model_name, score in preds.items():
                    if float(score) >= self.sensitivity:
                        cooldown_until = now + 3.0
                        self.record_detection("Hey Zoya", source=f"openwakeword:{model_name}")
                        break

            with sd.InputStream(
                samplerate=16000,
                channels=1,
                blocksize=1280,
                dtype="float32",
                callback=audio_callback,
            ):
                while not self._stop_event.is_set():
                    self._stop_event.wait(0.4)
        except Exception as exc:
            self.last_error = f"openWakeWord listener unavailable: {exc}"
            self.running = False

    def _run_sr_loop(self) -> None:
        try:
            import speech_recognition as sr  # type: ignore

            recognizer = sr.Recognizer()
            mic = sr.Microphone()
            with mic as source:
                recognizer.adjust_for_ambient_noise(source, duration=0.6)
            while not self._stop_event.is_set() and self.mic_permitted:
                try:
                    with mic as source:
                        audio = recognizer.listen(source, timeout=2, phrase_time_limit=3)
                    text = recognizer.recognize_google(audio).lower()
                    for phrase in self.phrases:
                        if phrase in text:
                            self.record_detection(phrase.title(), source="speech_recognition")
                            time.sleep(2.5)
                            break
                except Exception:
                    continue
        except Exception as exc:
            self.last_error = f"SpeechRecognition listener unavailable: {exc}"
            self.running = False

    def status(self, since_id: int = 0) -> Dict[str, Any]:
        with self._lock:
            pending: List[Dict[str, Any]] = [
                ev for ev in self.events if ev["id"] > since_id
            ]
            latest_id = self._event_counter
        return {
            "ok": True,
            "running": self.running,
            "engine": self.engine,
            "mic_permitted": self.mic_permitted,
            "sensitivity": self.sensitivity,
            "phrases": self.phrases,
            "autostart": self.is_autostart_enabled(),
            "last_error": self.last_error,
            "latest_event_id": latest_id,
            "pending_events": pending,
        }
