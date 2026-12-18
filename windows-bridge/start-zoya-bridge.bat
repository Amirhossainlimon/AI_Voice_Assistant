@echo off
cd /d "%~dp0"
if not exist ".venv" (
    echo Creating Python virtual environment...
    python -m venv .venv
)
call ".venv\Scripts\activate.bat"
echo Installing dependencies...
pip install -r requirements.txt
echo.
python main.py
pause
